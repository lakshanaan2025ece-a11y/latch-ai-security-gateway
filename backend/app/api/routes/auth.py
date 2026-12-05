"""Authentication, Demo Identity Switching (demo-mode only), and Session Revocation routes."""

from __future__ import annotations

import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.core.config import get_settings_config
from app.core.dependencies import _resolve_session
from app.models.db import get_connection, utc_now
from app.schemas.contracts import SessionSwitchRequest

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

_FEATURED_PEOPLE_IDS = {
    "emp_demo_alex",
    "emp_demo_sarah",
    "emp_demo_david",
    "emp_demo_emily",
    "emp_demo_james",
}


@router.get("/employees")
def list_demo_employees() -> dict[str, Any]:
    cfg = get_settings_config()
    if not cfg.demo_mode:
        raise HTTPException(status_code=403, detail="Demo employee directory is disabled in production mode")
    conn = get_connection()
    try:
        rows = conn.execute(
            "SELECT employee_id, organisation_id, name, email, department, job_title, role, roles_json, is_reviewer, active FROM employees WHERE organisation_id = 'org_001' AND active = 1 ORDER BY employee_id"
        ).fetchall()
        active_sessions = {
            r["employee_id"]
            for r in conn.execute(
                "SELECT DISTINCT employee_id FROM sessions WHERE organisation_id = 'org_001' AND revoked_at IS NULL"
            ).fetchall()
        }
        pending_approvals_count = conn.execute(
            "SELECT COUNT(*) FROM approval_requests WHERE organisation_id = 'org_001' AND status = 'PENDING'"
        ).fetchone()[0]
        latest_runs: dict[str, str] = {}
        for r in conn.execute(
            "SELECT employee_id, objective FROM agent_runs WHERE organisation_id = 'org_001' ORDER BY created_at DESC"
        ).fetchall():
            if r["employee_id"] not in latest_runs:
                latest_runs[r["employee_id"]] = r["objective"]

        emps = []
        for r in rows:
            d = dict(r)
            eid = d["employee_id"]
            d["roles"] = json.loads(d.pop("roles_json"))
            d["is_reviewer"] = bool(d["is_reviewer"])
            d["active"] = bool(d["active"])
            d["demo_featured"] = eid in _FEATURED_PEOPLE_IDS
            d["presence"] = "active" if eid in active_sessions else "available"
            activity: str | None = None
            if eid in latest_runs:
                obj = latest_runs[eid]
                activity = f"Work Agent: {obj[:44]}..." if len(obj) > 47 else f"Work Agent: {obj}"
            elif d["is_reviewer"] and pending_approvals_count > 0:
                activity = f"Reviewing {pending_approvals_count} pending approval(s)"
            d["current_activity"] = activity
            emps.append(d)
        return {"employees": emps, "demo_only": True}
    finally:
        conn.close()


@router.post("/switch")
def switch_demo_session(payload: SessionSwitchRequest) -> dict[str, Any]:
    cfg = get_settings_config()
    if not cfg.demo_mode:
        raise HTTPException(status_code=403, detail="Demo identity switching is disabled in production mode")
    conn = get_connection()
    try:
        emp = conn.execute(
            "SELECT * FROM employees WHERE employee_id = ? AND organisation_id = 'org_001' AND active = 1",
            (payload.employee_id,),
        ).fetchone()
        if not emp:
            raise HTTPException(status_code=404, detail=f"Active demo employee '{payload.employee_id}' not found")
        token = f"sess_{uuid.uuid4().hex[:16]}"
        conn.execute(
            "INSERT INTO sessions VALUES (?, ?, ?, ?, NULL)",
            (token, emp["organisation_id"], emp["employee_id"], utc_now()),
        )
        conn.commit()
        org = conn.execute("SELECT name FROM organisations WHERE organisation_id = ?", (emp["organisation_id"],)).fetchone()
        return {
            "session_token": token,
            "simulated_session": True,
            "employee": {
                "employee_id": emp["employee_id"],
                "organisation_id": emp["organisation_id"],
                "organisation_name": org["name"] if org else emp["organisation_id"],
                "name": emp["name"],
                "email": emp["email"],
                "department": emp["department"],
                "job_title": emp["job_title"],
                "role": emp["role"],
                "roles": json.loads(emp["roles_json"]),
                "is_reviewer": bool(emp["is_reviewer"]),
            },
        }
    finally:
        conn.close()


@router.get("/me")
def get_me(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    safe_ctx = {k: v for k, v in ctx.items() if k != "session_token"}
    return {"employee": safe_ctx}


@router.post("/logout")
def logout_session(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    token = ctx.get("session_token")
    if token:
        conn = get_connection()
        try:
            conn.execute("UPDATE sessions SET revoked_at = ? WHERE session_token = ?", (utc_now(), token))
            conn.commit()
        finally:
            conn.close()
    return {"logged_out": True}
