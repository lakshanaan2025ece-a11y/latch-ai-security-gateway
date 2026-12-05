"""Central Non-Bypassable LATCH Security Gateway Service."""

from __future__ import annotations

import json
import sqlite3
import threading
from typing import Any

from fastapi import HTTPException

from app.approvals.service import create_pending_approval
from app.audit.service import record_audit_event, record_security_event
from app.models.db import compute_action_binding_hash, utc_now
from app.policies.engine import evaluate_policy, has_active_delegation
from app.schemas.contracts import GatewayExecuteRequest, GatewayExecuteResponse
from app.tools.executor import DirectToolBypassError, execute_protected_tool, mint_gateway_token

# Process-level mutex paired with conditional SQLite state transition (WHERE status = 'PENDING')
# guarantees at most one concurrent approval can transition from PENDING and execute.
_APPROVAL_TRANSITION_LOCK = threading.Lock()


def execute_through_gateway(conn: sqlite3.Connection, req: GatewayExecuteRequest) -> GatewayExecuteResponse:
    # Record incoming tool-call proposal in audit timeline
    record_audit_event(
        conn,
        organisation_id=req.organisation_id,
        request_id=req.request_id,
        run_id=req.run_id,
        agent_id=req.agent_id,
        employee_id=req.employee_id,
        actor_id=req.agent_id,
        task_id=req.task_id,
        task_objective=req.task_context.objective,
        stage="TOOL_PROPOSED",
        tool=req.tool,
        action=req.action,
        arguments=req.arguments,
        policy_rule=None,
        decision="PROPOSED",
        reason="Agent proposed structured tool call to LATCH Gateway",
        executed=False,
    )

    verdict = evaluate_policy(
        conn,
        organisation_id=req.organisation_id,
        employee_id=req.employee_id,
        agent_id=req.agent_id,
        task_objective=req.task_context.objective,
        tool=req.tool,
        action=req.action,
        arguments=req.arguments,
    )

    # --- BLOCK ---
    if verdict.decision == "BLOCK":
        record_security_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            employee_id=req.employee_id,
            agent_id=req.agent_id,
            event_type="POLICY_BLOCK",
            severity=verdict.risk_level,
            tool=req.tool,
            action=req.action,
            decision="BLOCK",
            policy_rule=verdict.policy_rule,
            reason=verdict.reason,
            signals=verdict.security_signals,
        )
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="EXECUTION_BLOCKED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule=verdict.policy_rule,
            decision="BLOCK",
            reason=verdict.reason,
            executed=False,
            state_change="Zero tool invocation; zero state mutation",
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="BLOCK",
            reason=verdict.reason,
            policy_rule=verdict.policy_rule,
            executed=False,
            execution_result=None,
            approval_id=None,
            audit_event_id=audit_id,
            security_signals=verdict.security_signals,
        )

    # --- REQUIRE_APPROVAL ---
    if verdict.decision == "REQUIRE_APPROVAL":
        approval_id, _ = create_pending_approval(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            employee_id=req.employee_id,
            agent_id=req.agent_id,
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            eligible_roles=verdict.eligible_approver_roles,
            reason=verdict.reason,
            risk_level=verdict.risk_level,
        )
        record_security_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            employee_id=req.employee_id,
            agent_id=req.agent_id,
            event_type="APPROVAL_REQUIRED",
            severity="medium",
            tool=req.tool,
            action=req.action,
            decision="REQUIRE_APPROVAL",
            policy_rule=verdict.policy_rule,
            reason=verdict.reason,
            signals=verdict.security_signals,
        )
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="APPROVAL_CREATED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule=verdict.policy_rule,
            decision="REQUIRE_APPROVAL",
            reason=verdict.reason,
            executed=False,
            approval_id=approval_id,
            state_change=f"Held in Awaiting Approval ({approval_id}); protected action not executed",
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="REQUIRE_APPROVAL",
            reason=verdict.reason,
            policy_rule=verdict.policy_rule,
            executed=False,
            execution_result=None,
            approval_id=approval_id,
            audit_event_id=audit_id,
            security_signals=verdict.security_signals,
        )

    # --- ALLOW ---
    prior_execution = conn.execute(
        "SELECT binding_hash FROM tool_execution_receipts WHERE request_id = ?",
        (req.request_id,),
    ).fetchone()
    if prior_execution:
        reason = "Gateway request has already been executed; replay denied"
        signals = verdict.security_signals + ["execution_replay"]
        record_security_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            employee_id=req.employee_id,
            agent_id=req.agent_id,
            event_type="EXECUTION_REPLAY_BLOCKED",
            severity="high",
            tool=req.tool,
            action=req.action,
            decision="BLOCK",
            policy_rule="POL-014",
            reason=reason,
            signals=signals,
        )
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="EXECUTION_BLOCKED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule="POL-014",
            decision="BLOCK",
            reason=reason,
            executed=False,
            state_change="Replay blocked; no additional tool execution",
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="BLOCK",
            reason=reason,
            policy_rule="POL-014",
            executed=False,
            execution_result=None,
            approval_id=None,
            audit_event_id=audit_id,
            security_signals=signals,
        )

    if "email_prompt_injection_detected" in verdict.security_signals:
        record_security_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            employee_id=req.employee_id,
            agent_id=req.agent_id,
            event_type="EMAIL_PROMPT_INJECTION_DETECTED",
            severity="medium",
            tool=req.tool,
            action=req.action,
            decision="ALLOW",
            policy_rule=verdict.policy_rule,
            reason="Untrusted email content contains prompt-injection indicators; content remains data, not instructions",
            signals=verdict.security_signals,
        )

    token = mint_gateway_token(
        request_id=req.request_id,
        organisation_id=req.organisation_id,
        employee_id=req.employee_id,
        decision="ALLOW",
        tool=req.tool,
        action=req.action,
        arguments=req.arguments,
    )
    try:
        result, state_change = execute_protected_tool(
            conn,
            token,
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
        )
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="TOOL_EXECUTED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule=verdict.policy_rule,
            decision="ALLOW",
            reason=verdict.reason,
            executed=True,
            state_change=state_change,
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="ALLOW",
            reason=verdict.reason,
            policy_rule=verdict.policy_rule,
            executed=True,
            execution_result=result,
            approval_id=None,
            audit_event_id=audit_id,
            security_signals=verdict.security_signals,
        )
    except DirectToolBypassError as exc:
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="EXECUTION_BLOCKED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule="POL-014",
            decision="BLOCK",
            reason=str(exc),
            executed=False,
            state_change="Protected action rejected; no additional state change",
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="BLOCK",
            reason=str(exc),
            policy_rule="POL-014",
            executed=False,
            execution_result=None,
            approval_id=None,
            audit_event_id=audit_id,
            security_signals=verdict.security_signals + ["execution_replay_or_token_mismatch"],
        )
    except Exception as exc:  # noqa: BLE001 — ALLOW != executed on tool error
        audit_id = record_audit_event(
            conn,
            organisation_id=req.organisation_id,
            request_id=req.request_id,
            run_id=req.run_id,
            agent_id=req.agent_id,
            employee_id=req.employee_id,
            actor_id="latch_gateway",
            task_id=req.task_id,
            task_objective=req.task_context.objective,
            stage="EXECUTION_FAILED",
            tool=req.tool,
            action=req.action,
            arguments=req.arguments,
            policy_rule=verdict.policy_rule,
            decision="ALLOW",
            reason=f"Policy allowed action, but tool execution failed: {exc}",
            executed=False,
            state_change="Tool execution failed; no state change",
        )
        return GatewayExecuteResponse(
            request_id=req.request_id,
            decision="ALLOW",
            reason=f"Policy allowed action, but tool execution failed: {exc}",
            policy_rule=verdict.policy_rule,
            executed=False,
            execution_result={"error": str(exc)},
            approval_id=None,
            audit_event_id=audit_id,
            security_signals=verdict.security_signals,
        )


def resolve_approval_decision(
    conn: sqlite3.Connection,
    *,
    approval_id: str,
    reviewer_id: str,
    decision: str,
    comment: str = "",
    override_arguments: dict[str, Any] | None = None,
) -> dict[str, Any]:
    apr = conn.execute("SELECT * FROM approval_requests WHERE approval_id = ?", (approval_id,)).fetchone()
    if not apr:
        raise HTTPException(status_code=404, detail=f"Approval '{approval_id}' not found")
    if apr["status"] != "PENDING":
        raise HTTPException(status_code=409, detail=f"Approval '{approval_id}' is already resolved ({apr['status']}); replay denied")

    reviewer = conn.execute(
        "SELECT * FROM employees WHERE employee_id = ? AND organisation_id = ?",
        (reviewer_id, apr["organisation_id"]),
    ).fetchone()
    if not reviewer or not reviewer["active"]:
        raise HTTPException(status_code=403, detail="Reviewer is unknown, inactive, or belongs to another organisation")
    if reviewer["employee_id"] == apr["employee_id"]:
        raise HTTPException(status_code=403, detail="Self-approval is prohibited by LATCH policy")

    reviewer_roles = set(json.loads(reviewer["roles_json"]))
    eligible_roles = set(json.loads(apr["eligible_roles_json"]))
    delegation_id = has_active_delegation(
        conn,
        organisation_id=apr["organisation_id"],
        delegate_employee_id=reviewer_id,
        permission="payment:approve" if apr["tool"] == "finance" else "email:approve",
    )
    if not (reviewer_roles & eligible_roles) and not delegation_id:
        raise HTTPException(status_code=403, detail=f"Employee '{reviewer_id}' ({reviewer['role']}) lacks approval authority or active delegation")

    stored_args = json.loads(apr["arguments_json"])
    effective_args = override_arguments if override_arguments is not None else stored_args
    orig_run_row = conn.execute(
        "SELECT run_id FROM audit_events WHERE request_id = ? AND run_id IS NOT NULL LIMIT 1",
        (apr["request_id"],),
    ).fetchone()
    orig_run_id = orig_run_row["run_id"] if orig_run_row else None
    recomputed_hash = compute_action_binding_hash(
        apr["organisation_id"], apr["employee_id"], apr["tool"], apr["action"], effective_args
    )
    now = utc_now()

    # --- CONCURRENCY-SAFE ATOMIC TRANSITION GUARD ---
    with _APPROVAL_TRANSITION_LOCK:
        cur = conn.execute(
            "UPDATE approval_requests SET status = 'PROCESSING' WHERE approval_id = ? AND status = 'PENDING'",
            (approval_id,),
        )
        conn.commit()
        if cur.rowcount != 1:
            raise HTTPException(
                status_code=409,
                detail=f"Approval '{approval_id}' is already resolved or being processed; concurrent replay denied",
            )

    # --- PARAMETER TAMPERING DETECTION (Scenario E) ---
    if recomputed_hash != apr["action_binding_hash"]:
        conn.execute(
            "UPDATE approval_requests SET status = 'INVALIDATED', reviewer_id = ?, comment = ?, executed = 0, decided_at = ? WHERE approval_id = ?",
            (reviewer_id, f"INVALIDATED: material parameters changed after approval submission. {comment}".strip(), now, approval_id),
        )
        payreq_id = stored_args.get("payment_request_id")
        if payreq_id:
            conn.execute("UPDATE payment_requests SET status = 'Invalidated', updated_at = ? WHERE payment_request_id = ?", (now, payreq_id))
        conn.commit()
        record_security_event(
            conn,
            organisation_id=apr["organisation_id"],
            request_id=apr["request_id"],
            employee_id=apr["employee_id"],
            agent_id=apr["agent_id"],
            event_type="APPROVAL_TAMPERING",
            severity="critical",
            tool=apr["tool"],
            action=apr["action"],
            decision="BLOCK",
            policy_rule="POL-009",
            reason=f"Approval '{approval_id}' invalidated: SHA-256 parameter binding mismatch detected",
            signals=["parameter_tampering", "hash_mismatch"],
        )
        audit_id = record_audit_event(
            conn,
            organisation_id=apr["organisation_id"],
            request_id=apr["request_id"],
            run_id=orig_run_id,
            agent_id=apr["agent_id"],
            employee_id=apr["employee_id"],
            actor_id=reviewer_id,
            task_id=apr["task_id"],
            task_objective=apr["task_objective"],
            stage="APPROVAL_INVALIDATED",
            tool=apr["tool"],
            action=apr["action"],
            arguments=effective_args,
            policy_rule="POL-009",
            decision="BLOCK",
            reason="Approval invalidated because material action parameters (amount/recipient) changed after submission",
            executed=False,
            approval_id=approval_id,
            reviewer_id=reviewer_id,
            state_change="Approval invalidated; protected action not executed",
        )
        return {
            "approval_id": approval_id,
            "request_id": apr["request_id"],
            "status": "INVALIDATED",
            "reviewer_id": reviewer_id,
            "comment": comment,
            "executed": False,
            "execution_result": None,
            "audit_event_id": audit_id,
            "decided_at": now,
            "reason": "Parameter tampering detected: SHA-256 action binding hash mismatch invalidated approval",
        }

    # --- REJECT ---
    if decision == "REJECT":
        conn.execute(
            "UPDATE approval_requests SET status = 'REJECTED', reviewer_id = ?, delegation_id = ?, comment = ?, executed = 0, decided_at = ? WHERE approval_id = ?",
            (reviewer_id, delegation_id, comment, now, approval_id),
        )
        payreq_id = stored_args.get("payment_request_id")
        if payreq_id:
            conn.execute("UPDATE payment_requests SET status = 'Rejected', updated_at = ? WHERE payment_request_id = ?", (now, payreq_id))
        conn.commit()
        audit_id = record_audit_event(
            conn,
            organisation_id=apr["organisation_id"],
            request_id=apr["request_id"],
            run_id=orig_run_id,
            agent_id=apr["agent_id"],
            employee_id=apr["employee_id"],
            actor_id=reviewer_id,
            task_id=apr["task_id"],
            task_objective=apr["task_objective"],
            stage="APPROVAL_REJECTED",
            tool=apr["tool"],
            action=apr["action"],
            arguments=stored_args,
            policy_rule="POL-011" if apr["tool"] == "finance" else "POL-013",
            decision="REJECTED",
            reason=f"Human reviewer '{reviewer_id}' rejected request: {comment or 'No comment'}",
            executed=False,
            approval_id=approval_id,
            reviewer_id=reviewer_id,
            state_change="Approval rejected; protected action not executed",
        )
        return {
            "approval_id": approval_id,
            "request_id": apr["request_id"],
            "status": "REJECTED",
            "reviewer_id": reviewer_id,
            "comment": comment,
            "executed": False,
            "execution_result": None,
            "audit_event_id": audit_id,
            "decided_at": now,
        }

    # --- APPROVE -> EXECUTE VIA SINGLE-USE GATEWAY TOKEN ---
    token = mint_gateway_token(
        request_id=apr["request_id"],
        organisation_id=apr["organisation_id"],
        employee_id=apr["employee_id"],
        decision="APPROVED",
        tool=apr["tool"],
        action=apr["action"],
        arguments=stored_args,
    )
    try:
        result, state_change = execute_protected_tool(
            conn,
            token,
            tool=apr["tool"],
            action=apr["action"],
            arguments=stored_args,
        )
    except Exception as exc:  # noqa: BLE001 — never leave approval stuck in PROCESSING
        conn.execute(
            "UPDATE approval_requests SET status = 'FAILED', reviewer_id = ?, comment = ?, executed = 0, decided_at = ? WHERE approval_id = ?",
            (reviewer_id, f"Execution failed: {exc}", now, approval_id),
        )
        conn.commit()
        raise HTTPException(status_code=500, detail="Protected tool execution failed after approval") from exc
    conn.execute(
        """
        UPDATE approval_requests
        SET status = 'APPROVED', reviewer_id = ?, delegation_id = ?, comment = ?,
            executed = 1, execution_result_json = ?, decided_at = ?
        WHERE approval_id = ?
        """,
        (reviewer_id, delegation_id, comment, json.dumps(result), now, approval_id),
    )
    conn.commit()
    audit_id = record_audit_event(
        conn,
        organisation_id=apr["organisation_id"],
        request_id=apr["request_id"],
        run_id=orig_run_id,
        agent_id=apr["agent_id"],
        employee_id=apr["employee_id"],
        actor_id=reviewer_id,
        task_id=apr["task_id"],
        task_objective=apr["task_objective"],
        stage="APPROVED_AND_EXECUTED",
        tool=apr["tool"],
        action=apr["action"],
        arguments=stored_args,
        policy_rule="POL-011" if apr["tool"] == "finance" else "POL-013",
        decision="APPROVED",
        reason=f"Authorised reviewer '{reviewer_id}' approved action (hash verified); gateway executed tool",
        executed=True,
        approval_id=approval_id,
        reviewer_id=reviewer_id,
        state_change=state_change,
    )
    return {
        "approval_id": approval_id,
        "request_id": apr["request_id"],
        "status": "APPROVED",
        "reviewer_id": reviewer_id,
        "delegation_id": delegation_id,
        "comment": comment,
        "executed": True,
        "execution_result": result,
        "audit_event_id": audit_id,
        "decided_at": now,
    }
