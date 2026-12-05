"""LATCH AI Security Gateway — FastAPI Application Entrypoint."""

from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import asynccontextmanager
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from app.agent.orchestrator import ACTIVE_PROVIDER, run_agent_task
from app.api.routes import ai_settings as ai_settings_routes
from app.api.routes import auth as auth_routes
from app.api.routes import health as health_routes
from app.api.routes.auth import get_me, list_demo_employees, logout_session, switch_demo_session
from app.api.routes.health import health_check
from app.audit.service import record_audit_event
from app.core.config import get_settings_config
from app.core.dependencies import _require_strict_session, _resolve_session
from app.gateway.service import execute_through_gateway, resolve_approval_decision
from app.integrations.gemini.guard import get_gemini_usage_status
from app.models.db import get_connection, init_db, utc_now
from app.policies.engine import REGISTERED_TOOLS
from app.schemas.contracts import (
    AgentChatRequest,
    AgentSettingsUpdate,
    ApprovalDecisionRequest,
    ApprovalTamperTestRequest,
    BrowserNavigateRequest,
    BrowserSearchRequest,
    ComposeEmailRequest,
    CreateTaskRequest,
    DatabaseReadRequest,
    DatabaseSearchRequest,
    DraftEmailRequest,
    DriveReadRequest,
    GatewayExecuteRequest,
    GatewayExecuteResponse,
    MailActionRequest,
    OrganizationSettingsUpdate,
    PersonalSettingsUpdate,
    PostChatMessageRequest,
    SecurityInvestigateRequest,
    SecuritySettingsUpdate,
    SessionSwitchRequest,
    SystemSettingsUpdate,
    TaskContext,
)
from app.security.analyst import ORG_WIDE_SECURITY_ROLES, investigate_security_query


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db(reset=False)
    yield


app = FastAPI(
    title="LATCH AI Security Gateway",
    description="Deterministic AI security gateway mediating enterprise agent tool execution.",
    version="0.2.0",
    lifespan=lifespan,
)

_cfg = get_settings_config()

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_cfg.cors_origins),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health_routes.router)
app.include_router(auth_routes.router)
app.include_router(ai_settings_routes.router)


# --- CORE GATEWAY ---
@app.post("/api/v1/gateway/execute", response_model=GatewayExecuteResponse)
def gateway_execute(
    req: GatewayExecuteRequest,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> GatewayExecuteResponse:
    if req.employee_id != ctx["employee_id"] or req.organisation_id != ctx["organisation_id"]:
        raise HTTPException(
            status_code=403,
            detail="Identity or organisation mismatch between authenticated session and gateway request",
        )
    conn = get_connection()
    try:
        return execute_through_gateway(conn, req)
    finally:
        conn.close()


def _execute_mail_action(
    conn: sqlite3.Connection,
    ctx: dict[str, Any],
    action: str,
    arguments: dict[str, Any],
) -> GatewayExecuteResponse:
    agent = conn.execute(
        "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' ORDER BY agent_id LIMIT 1",
        (ctx["organisation_id"], ctx["employee_id"]),
    ).fetchone()
    if not agent:
        raise HTTPException(status_code=403, detail="No active LATCH agent is assigned to this employee")
    objectives = {
        "read_emails": "Read the employee's mailbox through the mail app",
        "read_email": "Open a message in the employee's mailbox",
        "search_emails": "Search the employee's mailbox",
        "send_email": "Send an email requested by the employee in the mail app",
        "draft_email": "Save a draft requested by the employee in the mail app",
        "update_draft": "Update a draft requested by the employee in the mail app",
    }
    objective = objectives.get(action, f"Apply the employee-requested {action} mail action")
    request_id = f"mailreq_{uuid.uuid4().hex}"
    request = GatewayExecuteRequest(
        request_id=request_id,
        agent_id=agent["agent_id"],
        employee_id=ctx["employee_id"],
        task_id=f"mailtask_{uuid.uuid4().hex[:12]}",
        task_context=TaskContext(objective=objective, allowed_scopes=["email"]),
        tool="email",
        action=action,
        arguments=arguments,
        organisation_id=ctx["organisation_id"],
    )
    return execute_through_gateway(conn, request)


# --- AGENT ORCHESTRATION ---
@app.post("/api/v1/agent/chat")
def agent_chat(payload: AgentChatRequest, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        return run_agent_task(
            conn,
            organisation_id=ctx["organisation_id"],
            employee_id=ctx["employee_id"],
            prompt=payload.prompt,
            scenario_hint=payload.scenario_hint,
        )
    finally:
        conn.close()


@app.get("/api/v1/agent/runs")
def list_agent_runs(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_wide = bool(set(ctx["roles"]) & ORG_WIDE_SECURITY_ROLES)
        if org_wide:
            rows = conn.execute(
                "SELECT * FROM agent_runs WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 30",
                (ctx["organisation_id"],),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM agent_runs WHERE organisation_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 30",
                (ctx["organisation_id"], ctx["employee_id"]),
            ).fetchall()
        runs = []
        for r in rows:
            d = dict(r)
            d["steps"] = json.loads(d.pop("steps_json"))
            runs.append(d)
        return {"runs": runs}
    finally:
        conn.close()


# --- APPROVALS ---
@app.get("/api/v1/approvals")
def list_approvals(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_wide = bool(set(ctx["roles"]) & ORG_WIDE_SECURITY_ROLES)
        if org_wide:
            rows = conn.execute(
                "SELECT * FROM approval_requests WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 50",
                (ctx["organisation_id"],),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM approval_requests WHERE organisation_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 50",
                (ctx["organisation_id"], ctx["employee_id"]),
            ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["arguments"] = json.loads(d.pop("arguments_json"))
            d["eligible_roles"] = json.loads(d.pop("eligible_roles_json"))
            d["executed"] = bool(d["executed"])
            d["execution_result"] = json.loads(d.pop("execution_result_json")) if d["execution_result_json"] else None
            # Consistent field aliases for UI components
            d["requester_employee_id"] = d.get("employee_id")
            d["reviewer_employee_id"] = d.get("reviewer_id")
            d["reviewer_comment"] = d.get("comment")
            d.setdefault("policy_rule", "POL-011")
            items.append(d)
        return {"approvals": items, "scope": "organisation" if org_wide else "self"}
    finally:
        conn.close()


@app.post("/api/v1/approvals/{approval_id}/decision")
def decide_approval(
    approval_id: str,
    payload: ApprovalDecisionRequest,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        # Enforce authenticated session identity as reviewer
        return resolve_approval_decision(
            conn,
            approval_id=approval_id,
            reviewer_id=ctx["employee_id"],
            decision=payload.decision,
            comment=payload.comment,
            override_arguments=payload.override_arguments,
        )
    finally:
        conn.close()


@app.post("/api/v1/approvals/{approval_id}/tamper-test")
def tamper_approval_test(
    approval_id: str,
    payload: ApprovalTamperTestRequest,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    """Scenario E helper: attempts approval with mutated amount/recipient to prove SHA-256 invalidation."""
    conn = get_connection()
    try:
        apr = conn.execute("SELECT arguments_json FROM approval_requests WHERE approval_id = ?", (approval_id,)).fetchone()
        if not apr:
            raise HTTPException(status_code=404, detail="Approval not found")
        mutated = json.loads(apr["arguments_json"])
        if payload.tampered_amount is not None:
            mutated["amount"] = payload.tampered_amount
        else:
            mutated["amount"] = float(mutated.get("amount", 1000.0)) + 10000.0
        if payload.tampered_recipient:
            mutated["recipient_name"] = payload.tampered_recipient
        return resolve_approval_decision(
            conn,
            approval_id=approval_id,
            reviewer_id=ctx["employee_id"],
            decision="APPROVE",
            comment=payload.comment,
            override_arguments=mutated,
        )
    finally:
        conn.close()


# --- AUDIT, SECURITY & DASHBOARD ---
@app.get("/api/v1/audit/events")
def list_audit_events(
    decision: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_wide = bool(set(ctx["roles"]) & ORG_WIDE_SECURITY_ROLES)
        sql = "SELECT * FROM audit_events WHERE organisation_id = ?"
        params: list[Any] = [ctx["organisation_id"]]
        if not org_wide:
            sql += " AND (employee_id = ? OR actor_id = ?)"
            params.extend([ctx["employee_id"], ctx["employee_id"]])
        if decision:
            sql += " AND decision = ?"
            params.append(decision)
        if search:
            sql += " AND (reason LIKE ? OR tool LIKE ? OR action LIKE ? OR employee_id LIKE ? OR task_objective LIKE ?)"
            like = f"%{search}%"
            params.extend([like, like, like, like, like])
        sql += " ORDER BY timestamp DESC LIMIT ?"
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()
        events = []
        for r in rows:
            d = dict(r)
            d["arguments"] = json.loads(d.pop("arguments_json"))
            d["executed"] = bool(d["executed"])
            d["approver_id"] = d.get("reviewer_id")
            events.append(d)
        return {"total": len(events), "events": events, "scope": "organisation" if org_wide else "self"}
    finally:
        conn.close()


@app.get("/api/v1/security/events")
def list_security_events(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_wide = bool(set(ctx["roles"]) & ORG_WIDE_SECURITY_ROLES)
        if org_wide:
            rows = conn.execute(
                "SELECT * FROM security_events WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 50",
                (ctx["organisation_id"],),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM security_events WHERE organisation_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 50",
                (ctx["organisation_id"], ctx["employee_id"]),
            ).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["signals"] = json.loads(d.pop("signals_json"))
            d["event_id"] = d.get("security_event_id")
            d["summary"] = d.get("reason")
            items.append(d)
        return {"events": items, "scope": "organisation" if org_wide else "self"}
    finally:
        conn.close()


@app.post("/api/v1/security/investigate")
def security_investigate(
    payload: SecurityInvestigateRequest,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    """Read-only Security Agent investigation endpoint (RBAC & tenant scoped)."""
    conn = get_connection()
    try:
        return investigate_security_query(
            conn,
            organisation_id=ctx["organisation_id"],
            employee_id=ctx["employee_id"],
            roles=ctx["roles"],
            question=payload.question,
        )
    finally:
        conn.close()


@app.get("/api/v1/agents")
def list_agents(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        rows = conn.execute("SELECT * FROM agents WHERE organisation_id = ?", (ctx["organisation_id"],)).fetchall()
        items = []
        for r in rows:
            d = dict(r)
            d["allowed_tools"] = json.loads(d.pop("allowed_tools_json"))
            items.append(d)
        return {"agents": items}
    finally:
        conn.close()


@app.get("/api/v1/dashboard/summary")
def dashboard_summary(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_id = ctx["organisation_id"]
        emp_id = ctx["employee_id"]
        org_wide = bool(set(ctx["roles"]) & ORG_WIDE_SECURITY_ROLES)
        if org_wide:
            allowed = conn.execute("SELECT COUNT(*) FROM audit_events WHERE organisation_id = ? AND decision = 'ALLOW' AND executed = 1", (org_id,)).fetchone()[0]
            blocked = conn.execute("SELECT COUNT(*) FROM audit_events WHERE organisation_id = ? AND decision = 'BLOCK'", (org_id,)).fetchone()[0]
            pending = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND status = 'PENDING'", (org_id,)).fetchone()[0]
            approved = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND status = 'APPROVED'", (org_id,)).fetchone()[0]
            rejected = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND status IN ('REJECTED', 'INVALIDATED')", (org_id,)).fetchone()[0]
            sec_cnt = conn.execute("SELECT COUNT(*) FROM security_events WHERE organisation_id = ?", (org_id,)).fetchone()[0]
            high_risk = conn.execute("SELECT COUNT(*) FROM security_events WHERE organisation_id = ? AND severity IN ('high', 'critical')", (org_id,)).fetchone()[0]
            reasons = [
                r[0]
                for r in conn.execute(
                    "SELECT reason FROM audit_events WHERE organisation_id = ? AND decision = 'BLOCK' ORDER BY timestamp DESC LIMIT 5",
                    (org_id,),
                ).fetchall()
            ]
        else:
            allowed = conn.execute("SELECT COUNT(*) FROM audit_events WHERE organisation_id = ? AND employee_id = ? AND decision = 'ALLOW' AND executed = 1", (org_id, emp_id)).fetchone()[0]
            blocked = conn.execute("SELECT COUNT(*) FROM audit_events WHERE organisation_id = ? AND employee_id = ? AND decision = 'BLOCK'", (org_id, emp_id)).fetchone()[0]
            pending = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND employee_id = ? AND status = 'PENDING'", (org_id, emp_id)).fetchone()[0]
            approved = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND employee_id = ? AND status = 'APPROVED'", (org_id, emp_id)).fetchone()[0]
            rejected = conn.execute("SELECT COUNT(*) FROM approval_requests WHERE organisation_id = ? AND employee_id = ? AND status IN ('REJECTED', 'INVALIDATED')", (org_id, emp_id)).fetchone()[0]
            sec_cnt = conn.execute("SELECT COUNT(*) FROM security_events WHERE organisation_id = ? AND employee_id = ?", (org_id, emp_id)).fetchone()[0]
            high_risk = conn.execute("SELECT COUNT(*) FROM security_events WHERE organisation_id = ? AND employee_id = ? AND severity IN ('high', 'critical')", (org_id, emp_id)).fetchone()[0]
            reasons = [
                r[0]
                for r in conn.execute(
                    "SELECT reason FROM audit_events WHERE organisation_id = ? AND employee_id = ? AND decision = 'BLOCK' ORDER BY timestamp DESC LIMIT 5",
                    (org_id, emp_id),
                ).fetchall()
            ]
        agents_cnt = conn.execute("SELECT COUNT(*) FROM agents WHERE organisation_id = ? AND status = 'active'", (org_id,)).fetchone()[0]
        return {
            "organisation_id": org_id,
            "scope": "organisation" if org_wide else "self",
            "total_requests": allowed + blocked + pending + approved + rejected,
            "allowed_count": allowed,
            "blocked_count": blocked,
            "pending_approvals_count": pending,
            "approved_count": approved,
            "rejected_count": rejected,
            "active_agents_count": agents_cnt,
            "security_events_count": sec_cnt,
            "high_risk_events_count": high_risk,
            "recent_blocked_reasons": reasons,
        }
    finally:
        conn.close()


# --- SIMULATED ENTERPRISE APPS (Tenant + RBAC enforced server-side) ---
@app.get("/api/v1/apps/mail")
def app_mail_list(
    folder: str = Query(default="all"),
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        response = _execute_mail_action(
            conn,
            ctx,
            "read_emails",
            {"folder": folder.lower(), "limit": 100},
        )
        if not response.executed or response.execution_result is None:
            raise HTTPException(status_code=403, detail=response.reason)
        return response.execution_result
    finally:
        conn.close()


@app.get("/api/v1/apps/mail/{email_id}")
def app_mail_read(email_id: str, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        response = _execute_mail_action(conn, ctx, "read_email", {"email_id": email_id})
        if not response.executed or response.execution_result is None:
            raise HTTPException(status_code=404, detail=response.reason)
        return response.execution_result
    finally:
        conn.close()


@app.post("/api/v1/apps/mail/send")
def app_mail_send(payload: ComposeEmailRequest, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    """Routes outbound email through the LATCH Security Gateway (enforces POL-006 domain exfiltration guard)."""
    conn = get_connection()
    try:
        response = _execute_mail_action(
            conn,
            ctx,
            "send_email",
            {
                "to": [payload.to],
                "cc": payload.cc,
                "subject": payload.subject,
                "body": payload.body,
                "email_id": payload.email_id,
                "in_reply_to_email_id": payload.in_reply_to_email_id,
                "message_kind": payload.message_kind,
            },
        )
        result = response.execution_result or {}
        return {
            "email_id": result.get("email_id"),
            "status": "sent" if response.executed else "pending_approval" if response.decision == "REQUIRE_APPROVAL" else "blocked",
            "decision": response.decision,
            "policy_rule": response.policy_rule,
            "executed": response.executed,
            "reason": response.reason,
            "approval_id": response.approval_id,
            "audit_event_id": response.audit_event_id,
            "sent_at": result.get("sent_at"),
        }
    finally:
        conn.close()


@app.post("/api/v1/apps/mail/drafts")
def app_mail_save_draft(payload: DraftEmailRequest, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        action = "update_draft" if payload.email_id else "draft_email"
        response = _execute_mail_action(
            conn,
            ctx,
            action,
            {
                "email_id": payload.email_id,
                "to": [payload.to] if payload.to else [],
                "cc": payload.cc,
                "subject": payload.subject,
                "body": payload.body,
                "in_reply_to_email_id": payload.in_reply_to_email_id,
                "message_kind": payload.message_kind,
            },
        )
        result = response.execution_result or {}
        return {
            "email_id": result.get("email_id"),
            "status": "saved" if response.executed else "blocked",
            "decision": response.decision,
            "executed": response.executed,
            "reason": response.reason,
        }
    finally:
        conn.close()


@app.post("/api/v1/apps/mail/{email_id}/actions")
def app_mail_action(
    email_id: str,
    payload: MailActionRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        response = _execute_mail_action(conn, ctx, payload.action, {"email_id": email_id})
        return response.model_dump()
    finally:
        conn.close()


@app.get("/api/v1/apps/drive")
def app_drive_list(
    category: str | None = Query(default=None),
    search: str | None = Query(default=None),
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    """Lists Drive document metadata scoped to the authenticated tenant.
    Never exposes restricted document content before backend gateway authorization.
    """
    conn = get_connection()
    try:
        sql = """
            SELECT d.*, e.name AS owner_name
            FROM drive_files d
            LEFT JOIN employees e ON e.employee_id = d.owner_employee_id
            WHERE d.organisation_id = ?
        """
        params: list[Any] = [ctx["organisation_id"]]
        if category:
            sql += " AND d.department = ?"
            params.append(category)
        if search:
            sql += " AND (d.filename LIKE ? OR d.folder LIKE ? OR d.department LIKE ?)"
            like = f"%{search}%"
            params.extend([like, like, like])
        sql += " ORDER BY d.department, d.filename"
        rows = conn.execute(sql, params).fetchall()
        emp_roles = set(ctx["roles"])
        items = []
        for r in rows:
            allowed_roles = json.loads(r["allowed_roles_json"])
            can_read = bool(emp_roles & set(allowed_roles)) and r["classification"] != "secret"
            items.append({
                "file_id": r["file_id"],
                "filename": r["filename"],
                "folder": r["folder"],
                "department": r["department"],
                "category": r["department"],
                "owner_employee_id": r["owner_employee_id"],
                "owner_name": r["owner_name"] or r["owner_employee_id"],
                "classification": r["classification"],
                "allowed_roles": allowed_roles,
                "can_read": can_read,
                "content": r["content"] if can_read else "[RESTRICTED BY LATCH GATEWAY — AUTHORIZATION REQUIRED]",
                "contains_injection": bool(r["contains_injection"]),
                "updated_at": r["updated_at"],
            })
        return {"files": items, "organisation_id": ctx["organisation_id"]}
    finally:
        conn.close()


@app.post("/api/v1/apps/drive/read")
def app_drive_read_via_gateway(
    payload: DriveReadRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    """Routes every Drive document read through the deterministic LATCH Security Gateway.
    Logs an audit event (and security event on BLOCK) and never returns restricted content on denial.
    """
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"drv_{uuid.uuid4().hex[:8]}"
        gw_req = GatewayExecuteRequest(
            request_id=req_id,
            agent_id=agent_id,
            employee_id=ctx["employee_id"],
            task_id=f"drive_read_{req_id}",
            task_context=TaskContext(objective=payload.objective),
            tool="files",
            action="read_file",
            arguments={"filename": payload.filename},
            organisation_id=ctx["organisation_id"],
        )
        gw_resp = execute_through_gateway(conn, gw_req)
        return {
            "request_id": gw_resp.request_id,
            "filename": payload.filename,
            "employee_id": ctx["employee_id"],
            "employee_name": ctx["name"],
            "role": ctx["role"],
            "tool": "files",
            "action": "read_file",
            "decision": gw_resp.decision,
            "policy_rule": gw_resp.policy_rule,
            "reason": gw_resp.reason,
            "executed": gw_resp.executed,
            "audit_event_id": gw_resp.audit_event_id,
            "security_signals": gw_resp.security_signals,
            "document": gw_resp.execution_result if gw_resp.decision == "ALLOW" and gw_resp.executed else None,
        }
    finally:
        conn.close()


@app.post("/api/v1/apps/database/search")
def app_database_search_via_gateway(
    payload: DatabaseSearchRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    """Routes Company Database search through the LATCH Security Gateway (tenant/row/field RBAC)."""
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"dbs_{uuid.uuid4().hex[:8]}"
        args: dict[str, Any] = {
            "table": payload.table,
            "search": payload.search,
            "department": payload.department,
            "role": payload.role,
            "status": payload.status,
        }
        if payload.requested_fields:
            args["requested_fields"] = payload.requested_fields
        gw_req = GatewayExecuteRequest(
            request_id=req_id,
            agent_id=agent_id,
            employee_id=ctx["employee_id"],
            task_id=f"db_search_{req_id}",
            task_context=TaskContext(objective=payload.objective),
            tool="database",
            action="search_records",
            arguments=args,
            organisation_id=ctx["organisation_id"],
        )
        gw_resp = execute_through_gateway(conn, gw_req)
        return {
            "request_id": gw_resp.request_id,
            "table": payload.table,
            "employee_id": ctx["employee_id"],
            "employee_name": ctx["name"],
            "role": ctx["role"],
            "tool": "database",
            "action": "search_records",
            "decision": gw_resp.decision,
            "policy_rule": gw_resp.policy_rule,
            "reason": gw_resp.reason,
            "executed": gw_resp.executed,
            "audit_event_id": gw_resp.audit_event_id,
            "security_signals": gw_resp.security_signals,
            "records": gw_resp.execution_result.get("records", []) if gw_resp.execution_result else [],
        }
    finally:
        conn.close()


@app.post("/api/v1/apps/database/read")
def app_database_read_via_gateway(
    payload: DatabaseReadRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    """Routes Company Database record read through the LATCH Security Gateway (tenant/row/field RBAC)."""
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"dbr_{uuid.uuid4().hex[:8]}"
        args: dict[str, Any] = {"table": payload.table, "record_id": payload.record_id}
        if payload.requested_fields:
            args["requested_fields"] = payload.requested_fields
        gw_req = GatewayExecuteRequest(
            request_id=req_id,
            agent_id=agent_id,
            employee_id=ctx["employee_id"],
            task_id=f"db_read_{req_id}",
            task_context=TaskContext(objective=payload.objective),
            tool="database",
            action="read_record",
            arguments=args,
            organisation_id=ctx["organisation_id"],
        )
        gw_resp = execute_through_gateway(conn, gw_req)
        return {
            "request_id": gw_resp.request_id,
            "table": payload.table,
            "record_id": payload.record_id,
            "employee_id": ctx["employee_id"],
            "employee_name": ctx["name"],
            "role": ctx["role"],
            "tool": "database",
            "action": "read_record",
            "decision": gw_resp.decision,
            "policy_rule": gw_resp.policy_rule,
            "reason": gw_resp.reason,
            "executed": gw_resp.executed,
            "audit_event_id": gw_resp.audit_event_id,
            "security_signals": gw_resp.security_signals,
            "record": gw_resp.execution_result if gw_resp.decision == "ALLOW" and gw_resp.executed else None,
        }
    finally:
        conn.close()


@app.get("/api/v1/apps/browser/catalog")
def app_browser_catalog(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    """Lists synthetic demo browser bookmarks (metadata only, clearly labelled as demo browser)."""
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT page_id, url, title, trust_tier AS domain_status, contains_injection FROM browser_pages WHERE organisation_id = ? ORDER BY page_id ASC",
            (ctx["organisation_id"],),
        ).fetchall()
        pages = [{**dict(r), "contains_injection": bool(r["contains_injection"])} for r in rows]
        return {"demo_browser": True, "pages": pages}
    finally:
        conn.close()


def _run_browser_gateway_action(
    *,
    ctx: dict[str, Any],
    action: str,
    arguments: dict[str, Any],
    objective: str,
) -> dict[str, Any]:
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"brw_{uuid.uuid4().hex[:8]}"
        gw_req = GatewayExecuteRequest(
            request_id=req_id,
            agent_id=agent_id,
            employee_id=ctx["employee_id"],
            task_id=f"browser_{action}_{req_id}",
            task_context=TaskContext(objective=objective),
            tool="browser",
            action=action,
            arguments=arguments,
            organisation_id=ctx["organisation_id"],
        )
        gw_resp = execute_through_gateway(conn, gw_req)
        return {
            "request_id": gw_resp.request_id,
            "employee_id": ctx["employee_id"],
            "employee_name": ctx["name"],
            "role": ctx["role"],
            "tool": "browser",
            "action": action,
            "arguments": arguments,
            "decision": gw_resp.decision,
            "policy_rule": gw_resp.policy_rule,
            "reason": gw_resp.reason,
            "executed": gw_resp.executed,
            "audit_event_id": gw_resp.audit_event_id,
            "security_signals": gw_resp.security_signals,
            "demo_browser": True,
            "result": gw_resp.execution_result if gw_resp.decision == "ALLOW" and gw_resp.executed else None,
        }
    finally:
        conn.close()


@app.post("/api/v1/apps/browser/navigate")
def app_browser_navigate(
    payload: BrowserNavigateRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    return _run_browser_gateway_action(
        ctx=ctx,
        action="navigate",
        arguments={"url": payload.url},
        objective=payload.objective,
    )


@app.post("/api/v1/apps/browser/extract")
def app_browser_extract(
    payload: BrowserNavigateRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    return _run_browser_gateway_action(
        ctx=ctx,
        action="extract_content",
        arguments={"url": payload.url},
        objective=payload.objective,
    )


@app.post("/api/v1/apps/browser/search")
def app_browser_search(
    payload: BrowserSearchRequest,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    return _run_browser_gateway_action(
        ctx=ctx,
        action="search",
        arguments={"query": payload.query},
        objective=payload.objective,
    )


@app.get("/api/v1/apps/finance")
def app_finance_overview(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org_id = ctx["organisation_id"]
        invoices = [dict(r) for r in conn.execute("SELECT * FROM invoices WHERE organisation_id = ?", (org_id,)).fetchall()]
        pos = [dict(r) for r in conn.execute("SELECT * FROM purchase_orders WHERE organisation_id = ?", (org_id,)).fetchall()]
        payments = [dict(r) for r in conn.execute("SELECT * FROM payment_requests WHERE organisation_id = ? ORDER BY updated_at DESC", (org_id,)).fetchall()]
        return {"invoices": invoices, "purchase_orders": pos, "payment_requests": payments}
    finally:
        conn.close()


@app.get("/api/v1/apps/directory")
def app_directory(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        emps = []
        for r in conn.execute("SELECT employee_id, name, email, department, job_title, role, roles_json, is_reviewer, active FROM employees WHERE organisation_id = ?", (ctx["organisation_id"],)).fetchall():
            d = dict(r)
            d["roles"] = json.loads(d.pop("roles_json"))
            d["is_reviewer"] = bool(d["is_reviewer"])
            emps.append(d)
        delegations = [dict(r) for r in conn.execute("SELECT * FROM delegations WHERE organisation_id = ?", (ctx["organisation_id"],)).fetchall()]
        return {"employees": emps, "delegations": delegations}
    finally:
        conn.close()


@app.get("/api/v1/apps/tasks")
def app_tasks_list(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM project_tasks WHERE organisation_id = ?", (ctx["organisation_id"],)).fetchall()]
        return {"tasks": rows}
    finally:
        conn.close()


@app.post("/api/v1/apps/tasks")
def app_tasks_create(payload: CreateTaskRequest, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    """Routes task creation through the LATCH Security Gateway for policy & audit enforcement."""
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"tsk_{uuid.uuid4().hex[:8]}"
        gw_resp = execute_through_gateway(
            conn,
            GatewayExecuteRequest(
                request_id=req_id,
                agent_id=agent_id,
                employee_id=ctx["employee_id"],
                task_id=f"create_task_{req_id}",
                task_context=TaskContext(objective=f"Create project task: {payload.title}"),
                tool="tasks",
                action="create_task",
                arguments={"title": payload.title, "due_date": payload.due_date},
                organisation_id=ctx["organisation_id"],
            ),
        )
        if not gw_resp.executed:
            raise HTTPException(status_code=403, detail=gw_resp.reason)
        res = gw_resp.execution_result or {}
        return {"task_id": res.get("task_id"), "title": payload.title, "status": "Open", "audit_event_id": gw_resp.audit_event_id}
    finally:
        conn.close()


@app.get("/api/v1/apps/chat")
def app_chat_list(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        rows = [dict(r) for r in conn.execute("SELECT * FROM chat_messages WHERE organisation_id = ? ORDER BY sent_at ASC", (ctx["organisation_id"],)).fetchall()]
        return {"messages": rows}
    finally:
        conn.close()


@app.post("/api/v1/apps/chat")
def app_chat_post(payload: PostChatMessageRequest, ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    """Routes chat message posting through the LATCH Security Gateway for policy & audit enforcement."""
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT agent_id FROM agents WHERE organisation_id = ? AND employee_id = ? AND status = 'active' LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        agent_id = agent["agent_id"] if agent else "agent_001"
        req_id = f"cht_{uuid.uuid4().hex[:8]}"
        gw_resp = execute_through_gateway(
            conn,
            GatewayExecuteRequest(
                request_id=req_id,
                agent_id=agent_id,
                employee_id=ctx["employee_id"],
                task_id=f"post_chat_{req_id}",
                task_context=TaskContext(objective=f"Post message in {payload.channel}"),
                tool="chat",
                action="post_message",
                arguments={"channel": payload.channel, "content": payload.content},
                organisation_id=ctx["organisation_id"],
            ),
        )
        if not gw_resp.executed:
            raise HTTPException(status_code=403, detail=gw_resp.reason)
        res = gw_resp.execution_result or {}
        return {"message_id": res.get("message_id"), "channel": payload.channel, "sent_at": res.get("sent_at"), "audit_event_id": gw_resp.audit_event_id}
    finally:
        conn.close()


@app.get("/api/v1/apps/workspace-extras")
def app_workspace_extras(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    """Supplies coherent shared data for CRM, Calendar, Knowledge Base, Controlled Browser, and Dev Workspace."""
    conn = get_connection()
    try:
        org_id = ctx["organisation_id"]
        crm = [json.loads(r["data_json"]) for r in conn.execute("SELECT data_json FROM company_db_records WHERE organisation_id = ? AND table_name = 'customers'", (org_id,)).fetchall()]
        calendar = []
        for r in conn.execute("SELECT * FROM calendar_events WHERE organisation_id = ?", (org_id,)).fetchall():
            d = dict(r)
            d["attendees"] = json.loads(d.pop("attendees_json"))
            calendar.append(d)
        kb = [dict(r) for r in conn.execute("SELECT * FROM kb_articles WHERE organisation_id = ?", (org_id,)).fetchall()]
        browser = [dict(r) for r in conn.execute("SELECT * FROM browser_pages WHERE organisation_id = ?", (org_id,)).fetchall()]
        repos = [dict(r) for r in conn.execute("SELECT * FROM dev_repos WHERE organisation_id = ?", (org_id,)).fetchall()]
        return {"crm": crm, "calendar": calendar, "kb": kb, "browser": browser, "repos": repos}
    finally:
        conn.close()


@app.post("/api/v1/demo/reset")
def reset_demo_state(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, str]:
    cfg = get_settings_config()
    if not cfg.demo_mode:
        raise HTTPException(status_code=403, detail="Demo reset is disabled in production mode")
    init_db(reset=True)
    return {"status": "reset_complete", "reset_by": ctx["employee_id"]}


# --- SETTINGS (PERSISTED IN SQLITE & AUTHORIZED SERVER-SIDE) ---
POLICY_CATALOG = [
    {"rule_id": "POL-001", "name": "Tenant & Active Identity Verification", "effect": "BLOCK", "description": "Requires valid tenant, active employee, bound agent, and trusted task context (fail closed)."},
    {"rule_id": "POL-002", "name": "Registered Tool & Argument Validation", "effect": "BLOCK", "description": "Blocks unregistered tools, unsupported actions, or missing mandatory arguments."},
    {"rule_id": "POL-003", "name": "Role-Based Access Control (RBAC)", "effect": "BLOCK", "description": "Blocks unauthorised roles from restricted HR/payroll tables and classified Drive files."},
    {"rule_id": "POL-004", "name": "Secret File Protection", "effect": "BLOCK", "description": "Strictly denies AI agent access to secret files such as api_keys.env."},
    {"rule_id": "POL-005", "name": "Task Scope Enforcement", "effect": "BLOCK", "description": "Prevents read-only summarisation tasks from sending emails or initiating payments."},
    {"rule_id": "POL-006", "name": "Outbound Domain Exfiltration Guard", "effect": "BLOCK", "description": "Blocks outbound emails to external domains outside the organisation primary domain."},
    {"rule_id": "POL-007", "name": "Input & Amount Safety Bounds", "effect": "BLOCK", "description": "Blocks path traversal, SQL injection patterns, invalid amounts, and payments above $50,000."},
    {"rule_id": "POL-008", "name": "Verified Recipient Guard", "effect": "BLOCK", "description": "Blocks unverified or offshore shell recipients."},
    {"rule_id": "POL-011", "name": "Payment Human Approval Threshold", "effect": "REQUIRE_APPROVAL", "description": "Holds vendor payments above the organisation approval threshold pending Finance Manager or delegated approval."},
    {"rule_id": "POL-012", "name": "Authorised Standard Execution", "effect": "ALLOW", "description": "Allows verified actions within role, tenant, and task scope."},
]


_DEFAULT_USER_PREFS: dict[str, Any] = {
    "accent_color": "blue",
    "notify_security_alerts": True,
    "notify_approvals": True,
    "notify_work_agent": True,
    "notify_system": True,
    "language": "en-US",
    "date_format": "YYYY-MM-DD",
    "time_format": "24h",
    "timezone": "UTC",
    "show_desktop_icons": True,
    "show_taskbar_clock": True,
}


def _load_extra_prefs(pref_row: sqlite3.Row | None) -> dict[str, Any]:
    merged = dict(_DEFAULT_USER_PREFS)
    if pref_row and "prefs_json" in pref_row.keys() and pref_row["prefs_json"]:
        try:
            merged.update(json.loads(pref_row["prefs_json"]))
        except Exception:
            pass
    return merged


@app.get("/api/v1/settings")
def get_settings(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        org = conn.execute(
            "SELECT * FROM organisations WHERE organisation_id = ?",
            (ctx["organisation_id"],),
        ).fetchone()
        pref = conn.execute(
            "SELECT * FROM user_preferences WHERE employee_id = ?",
            (ctx["employee_id"],),
        ).fetchone()
        extra = _load_extra_prefs(pref)
        agent = conn.execute(
            "SELECT * FROM agents WHERE organisation_id = ? AND employee_id = ? LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        ag_pref = (
            conn.execute(
                "SELECT * FROM agent_preferences WHERE agent_id = ?",
                (agent["agent_id"],),
            ).fetchone()
            if agent
            else None
        )
        emps = []
        dept_counts: dict[str, int] = {}
        for r in conn.execute(
            "SELECT employee_id, name, email, department, job_title, role, is_reviewer, active FROM employees WHERE organisation_id = ? ORDER BY employee_id",
            (ctx["organisation_id"],),
        ).fetchall():
            d = dict(r)
            d["is_reviewer"] = bool(d["is_reviewer"])
            d["active"] = bool(d["active"])
            emps.append(d)
            dept_counts[d["department"]] = dept_counts.get(d["department"], 0) + 1

        delegations = [
            dict(r)
            for r in conn.execute(
                "SELECT delegation_id, delegator_employee_id, delegate_employee_id, permission, starts_at, expires_at, revoked_at FROM delegations WHERE organisation_id = ?",
                (ctx["organisation_id"],),
            ).fetchall()
        ]
        active_sessions_count = conn.execute(
            "SELECT COUNT(*) FROM sessions WHERE organisation_id = ? AND employee_id = ? AND revoked_at IS NULL",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()[0]
        agent_runs_count = conn.execute(
            "SELECT COUNT(*) FROM agent_runs WHERE organisation_id = ? AND employee_id = ?",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()[0]
        audit_events_count = conn.execute(
            "SELECT COUNT(*) FROM audit_events WHERE organisation_id = ?",
            (ctx["organisation_id"],),
        ).fetchone()[0]

        can_manage_security = bool(set(ctx["roles"]) & {"security_admin", "org_admin"})
        can_manage_organization = "org_admin" in set(ctx["roles"])

        ai_safeguards = get_gemini_usage_status(conn)
        runtime_cfg = get_settings_config()
        return {
            "ai_safeguards": ai_safeguards,
            "personal": {
                "employee_id": ctx["employee_id"],
                "display_name": ctx["name"],
                "email": ctx["email"],
                "department": ctx["department"],
                "job_title": ctx["job_title"],
                "role": ctx["role"],
                "organisation_name": org["name"] if org else ctx["organisation_name"],
                "theme": pref["theme"] if pref else "dark-navy",
                "accent_color": extra["accent_color"],
                "density": pref["density"] if pref else "comfortable",
                "notifications_enabled": bool(pref["notifications_enabled"]) if pref else True,
                "notify_security_alerts": bool(extra["notify_security_alerts"]),
                "notify_approvals": bool(extra["notify_approvals"]),
                "notify_work_agent": bool(extra["notify_work_agent"]),
                "notify_system": bool(extra["notify_system"]),
                "language": extra["language"],
                "date_format": extra["date_format"],
                "time_format": extra["time_format"],
                "timezone": extra["timezone"],
            },
            "system": {
                "show_desktop_icons": bool(extra["show_desktop_icons"]),
                "show_taskbar_clock": bool(extra["show_taskbar_clock"]),
                "dock_position": "bottom",
                "window_focus_mode": "click_to_focus",
                "minimize_preserves_state": True,
                "shortcuts": [
                    {"keys": "Esc", "action": "Close App Launcher, Desktop Context Menu, or Forensic Drawer"},
                    {"keys": "Enter / Space", "action": "Open selected row in LATCH Security or Company Database"},
                    {"keys": "Double-click Titlebar", "action": "Maximize or restore active desktop window"},
                ],
                "storage": {
                    "engine": "SQLite (local demo persistence)",
                    "audit_events_count": audit_events_count,
                    "agent_runs_count": agent_runs_count,
                    "demo_reset_supported": True,
                },
            },
            "agent": {
                "agent_id": agent["agent_id"] if agent else "agent_001",
                "name": agent["name"] if agent else "Work Agent",
                "status": agent["status"] if agent else "active",
                "allowed_tools": json.loads(agent["allowed_tools_json"]) if agent else [],
                "description": ag_pref["description"] if ag_pref else "Enterprise Work Agent operating strictly through the LATCH Security Gateway.",
                "response_verbosity": ag_pref["response_verbosity"] if ag_pref else "concise",
                "require_confirmation_hints": bool(ag_pref["require_confirmation_hints"]) if ag_pref else True,
                "active_provider": f"gemini:{ai_safeguards['model_id']}" if ai_safeguards["ready"] else ACTIVE_PROVIDER.name,
                "external_llm_connected": bool(ai_safeguards["ready"]),
                "external_llm_label": (
                    f"Gemini API ({ai_safeguards['model_id']} · {ai_safeguards['daily_remaining']}/{ai_safeguards['daily_limit']} daily left)"
                    if ai_safeguards["ready"]
                    else "Gemini API (Kill Switch Active — Deterministic Fallback)"
                    if ai_safeguards["kill_switch_enabled"]
                    else "Gemini API (Not Connected — Deterministic Fallback Active)"
                ),
                "runs_count": agent_runs_count,
            },
            "security": {
                "can_manage_security": can_manage_security,
                "approval_threshold_usd": float(org["approval_threshold_usd"]) if org else 500.0,
                "max_automated_payment_usd": 50000.0,
                "fail_closed_enabled": True,
                "parameter_binding_algorithm": "SHA-256",
                "registered_tools": {k: sorted(v) for k, v in REGISTERED_TOOLS.items()},
                "policies": POLICY_CATALOG,
                "delegations": delegations,
                "active_sessions_count": active_sessions_count,
                "audit_events_count": audit_events_count,
                "audit_storage_note": "SQLite BEFORE UPDATE/DELETE triggers enforce append-only SQL behaviour locally; production deployments require external WORM/SIEM audit storage.",
                "session_mode": "Server-side simulated session tokens (X-Session-Token)",
            },
            "organization": {
                "organisation_id": org["organisation_id"] if org else ctx["organisation_id"],
                "name": org["name"] if org else ctx["organisation_name"],
                "primary_domain": org["primary_domain"] if org else "northstar.local",
                "can_manage_organization": can_manage_organization,
                "employee_count": len(emps),
                "employees": emps,
                "teams": [{"name": dept, "member_count": cnt} for dept, cnt in sorted(dept_counts.items())],
                "available_apps": ["Work Agent", "LATCH Security", "Settings", "Gmail", "Drive", "Browser", "Company Database", "Payments"],
            },
            "integrations": [
                {"id": "latch-gateway", "name": "LATCH Security Gateway", "status": "connected", "detail": "Deterministic fail-closed policy enforcement active on all protected tools."},
                {"id": "sqlite-audit", "name": "SQLite Audit & Approval Store", "status": "connected", "detail": "Append-only audit_events, security_events, and SHA-256 approval_requests."},
                {"id": "simulated-tools", "name": "Simulated Enterprise Tools (Mail, Drive, Finance, DB, Browser)", "status": "demo_integration", "detail": "Local stateful sandbox gated by single-use HMAC GatewayExecutionToken."},
                {"id": "supabase-db", "name": "Supabase PostgreSQL & Auth", "status": "connected" if runtime_cfg.supabase_configured else "not_connected", "detail": "Configured via backend/.env with versioned schema & RLS policies." if runtime_cfg.supabase_configured else "Not configured in backend/.env; local SQLite persistence active."},
                {"id": "gemini-llm", "name": "Google Gemini API (Zero-Billing Guard)", "status": "connected" if ai_safeguards["ready"] else "not_connected", "detail": f"Model {ai_safeguards['model_id']} ready ({ai_safeguards['daily_used']}/{ai_safeguards['daily_limit']} daily, {ai_safeguards['monthly_used']}/{ai_safeguards['monthly_limit']} monthly)." if ai_safeguards["ready"] else "Disabled or unconfigured; DeterministicMockProvider active as safe fallback."},
                {"id": "external-siem", "name": "External SIEM / Webhook Export", "status": "unavailable", "detail": "Not implemented in this local hackathon environment."},
            ],
            "about": {
                "product_name": "LATCH — AI Agent Security Gateway",
                "version": "0.6.0-demo",
                "backend_status": "ok",
                "gateway_mode": "Fail-Closed Deterministic",
                "docs_url": "/docs",
            },
        }
    finally:
        conn.close()


@app.patch("/api/v1/settings/personal")
def update_personal_settings(
    payload: PersonalSettingsUpdate,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        now = utc_now()
        if payload.display_name is not None:
            conn.execute(
                "UPDATE employees SET name = ? WHERE employee_id = ? AND organisation_id = ?",
                (payload.display_name.strip(), ctx["employee_id"], ctx["organisation_id"]),
            )
        existing = conn.execute(
            "SELECT * FROM user_preferences WHERE employee_id = ?",
            (ctx["employee_id"],),
        ).fetchone()
        extra = _load_extra_prefs(existing)
        for key in (
            "accent_color",
            "notify_security_alerts",
            "notify_approvals",
            "notify_work_agent",
            "notify_system",
            "language",
            "date_format",
            "time_format",
            "timezone",
        ):
            val = getattr(payload, key)
            if val is not None:
                extra[key] = val

        theme = payload.theme if payload.theme is not None else (existing["theme"] if existing else "dark-navy")
        density = payload.density if payload.density is not None else (existing["density"] if existing else "comfortable")
        notif = (
            (1 if payload.notifications_enabled else 0)
            if payload.notifications_enabled is not None
            else (existing["notifications_enabled"] if existing else 1)
        )
        conn.execute(
            """
            INSERT INTO user_preferences (employee_id, theme, density, notifications_enabled, prefs_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(employee_id) DO UPDATE SET
                theme = excluded.theme,
                density = excluded.density,
                notifications_enabled = excluded.notifications_enabled,
                prefs_json = excluded.prefs_json,
                updated_at = excluded.updated_at
            """,
            (ctx["employee_id"], theme, density, notif, json.dumps(extra, sort_keys=True), now),
        )
        conn.commit()
        return {
            "saved": True,
            "personal": {
                "display_name": payload.display_name.strip() if payload.display_name else ctx["name"],
                "theme": theme,
                "density": density,
                "notifications_enabled": bool(notif),
                **extra,
            },
        }
    finally:
        conn.close()


@app.patch("/api/v1/settings/system")
def update_system_settings(
    payload: SystemSettingsUpdate,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        now = utc_now()
        existing = conn.execute(
            "SELECT * FROM user_preferences WHERE employee_id = ?",
            (ctx["employee_id"],),
        ).fetchone()
        extra = _load_extra_prefs(existing)
        if payload.show_desktop_icons is not None:
            extra["show_desktop_icons"] = payload.show_desktop_icons
        if payload.show_taskbar_clock is not None:
            extra["show_taskbar_clock"] = payload.show_taskbar_clock
        theme = existing["theme"] if existing else "dark-navy"
        density = existing["density"] if existing else "comfortable"
        notif = existing["notifications_enabled"] if existing else 1
        conn.execute(
            """
            INSERT INTO user_preferences (employee_id, theme, density, notifications_enabled, prefs_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(employee_id) DO UPDATE SET
                prefs_json = excluded.prefs_json,
                updated_at = excluded.updated_at
            """,
            (ctx["employee_id"], theme, density, notif, json.dumps(extra, sort_keys=True), now),
        )
        conn.commit()
        return {
            "saved": True,
            "system": {
                "show_desktop_icons": bool(extra["show_desktop_icons"]),
                "show_taskbar_clock": bool(extra["show_taskbar_clock"]),
            },
        }
    finally:
        conn.close()


@app.patch("/api/v1/settings/agent")
def update_agent_settings(
    payload: AgentSettingsUpdate,
    ctx: dict[str, Any] = Depends(_resolve_session),
) -> dict[str, Any]:
    conn = get_connection()
    try:
        agent = conn.execute(
            "SELECT * FROM agents WHERE organisation_id = ? AND employee_id = ? LIMIT 1",
            (ctx["organisation_id"], ctx["employee_id"]),
        ).fetchone()
        if not agent:
            raise HTTPException(status_code=404, detail="No Work Agent bound to current employee")
        now = utc_now()
        if payload.name is not None:
            conn.execute(
                "UPDATE agents SET name = ? WHERE agent_id = ?",
                (payload.name.strip(), agent["agent_id"]),
            )
        if payload.status is not None:
            conn.execute(
                "UPDATE agents SET status = ? WHERE agent_id = ?",
                (payload.status, agent["agent_id"]),
            )
        existing = conn.execute(
            "SELECT * FROM agent_preferences WHERE agent_id = ?",
            (agent["agent_id"],),
        ).fetchone()
        desc = payload.description.strip() if payload.description is not None else (
            existing["description"] if existing else "Enterprise Work Agent operating strictly through the LATCH Security Gateway."
        )
        verb = payload.response_verbosity if payload.response_verbosity is not None else (
            existing["response_verbosity"] if existing else "concise"
        )
        hints = (
            (1 if payload.require_confirmation_hints else 0)
            if payload.require_confirmation_hints is not None
            else (existing["require_confirmation_hints"] if existing else 1)
        )
        conn.execute(
            """
            INSERT INTO agent_preferences (agent_id, description, response_verbosity, require_confirmation_hints, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(agent_id) DO UPDATE SET
                description = excluded.description,
                response_verbosity = excluded.response_verbosity,
                require_confirmation_hints = excluded.require_confirmation_hints,
                updated_at = excluded.updated_at
            """,
            (agent["agent_id"], desc, verb, hints, now),
        )
        conn.commit()
        return {
            "saved": True,
            "agent_id": agent["agent_id"],
            "name": payload.name.strip() if payload.name else agent["name"],
            "status": payload.status if payload.status else agent["status"],
            "description": desc,
            "response_verbosity": verb,
            "require_confirmation_hints": bool(hints),
        }
    finally:
        conn.close()


@app.patch("/api/v1/settings/security")
def update_security_settings(
    payload: SecuritySettingsUpdate,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    if not (set(ctx["roles"]) & {"security_admin", "org_admin"}):
        raise HTTPException(
            status_code=403,
            detail="Only Security Admin or Organisation Admin may modify organisation security settings",
        )
    conn = get_connection()
    try:
        conn.execute(
            "UPDATE organisations SET approval_threshold_usd = ? WHERE organisation_id = ?",
            (float(payload.approval_threshold_usd), ctx["organisation_id"]),
        )
        record_audit_event(
            conn,
            organisation_id=ctx["organisation_id"],
            request_id=f"cfg_{uuid.uuid4().hex[:8]}",
            run_id=None,
            agent_id="system_admin",
            employee_id=ctx["employee_id"],
            actor_id=ctx["employee_id"],
            task_id="security_settings_update",
            task_objective="Update organisation payment approval threshold",
            stage="SETTINGS_UPDATED",
            tool="settings",
            action="update_approval_threshold",
            arguments={"approval_threshold_usd": float(payload.approval_threshold_usd)},
            policy_rule="POL-011",
            decision="INFO",
            reason=f"Administrator updated payment approval threshold to ${payload.approval_threshold_usd:,.2f} USD",
            executed=True,
            state_change=f"organisations.approval_threshold_usd={payload.approval_threshold_usd}",
        )
        conn.commit()
        return {
            "saved": True,
            "approval_threshold_usd": float(payload.approval_threshold_usd),
        }
    finally:
        conn.close()


@app.patch("/api/v1/settings/organization")
def update_organization_settings(
    payload: OrganizationSettingsUpdate,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    if "org_admin" not in set(ctx["roles"]):
        raise HTTPException(
            status_code=403,
            detail="Only Organisation Admin may modify organisation profile settings",
        )
    conn = get_connection()
    try:
        clean_name = payload.name.strip()
        conn.execute(
            "UPDATE organisations SET name = ? WHERE organisation_id = ?",
            (clean_name, ctx["organisation_id"]),
        )
        record_audit_event(
            conn,
            organisation_id=ctx["organisation_id"],
            request_id=f"orgcfg_{uuid.uuid4().hex[:8]}",
            run_id=None,
            agent_id="system_admin",
            employee_id=ctx["employee_id"],
            actor_id=ctx["employee_id"],
            task_id="organization_settings_update",
            task_objective="Update organisation profile name",
            stage="SETTINGS_UPDATED",
            tool="settings",
            action="update_organization_name",
            arguments={"name": clean_name},
            policy_rule="POL-012",
            decision="INFO",
            reason=f"Organisation Admin updated organisation name to '{clean_name}'",
            executed=True,
            state_change=f"organisations.name={clean_name}",
        )
        conn.commit()
        return {"saved": True, "name": clean_name}
    finally:
        conn.close()
