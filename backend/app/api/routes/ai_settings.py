"""Admin-only AI Zero-Billing Safeguards & Global Kill Switch routes."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from app.audit.service import record_audit_event
from app.core.dependencies import _require_strict_session, _resolve_session
from app.integrations.gemini.guard import get_gemini_usage_status, update_ai_runtime_settings
from app.models.db import get_connection
from app.schemas.contracts import AiRuntimeSettingsUpdate

router = APIRouter(prefix="/api/v1/settings/ai", tags=["ai-settings"])


@router.get("")
def get_ai_settings(ctx: dict[str, Any] = Depends(_resolve_session)) -> dict[str, Any]:
    conn = get_connection()
    try:
        status = get_gemini_usage_status(conn)
        can_manage = bool(set(ctx["roles"]) & {"security_admin", "org_admin"})
        return {"can_manage_ai": can_manage, "ai": status}
    finally:
        conn.close()


@router.patch("")
def patch_ai_settings(
    payload: AiRuntimeSettingsUpdate,
    ctx: dict[str, Any] = Depends(_require_strict_session),
) -> dict[str, Any]:
    if not (set(ctx["roles"]) & {"security_admin", "org_admin"}):
        raise HTTPException(
            status_code=403,
            detail="Only Security Admin or Organisation Admin may modify AI kill switch or quota limits",
        )
    conn = get_connection()
    try:
        updated = update_ai_runtime_settings(
            conn,
            actor_id=ctx["employee_id"],
            kill_switch_enabled=payload.kill_switch_enabled,
            daily_request_limit=payload.daily_request_limit,
            monthly_request_limit=payload.monthly_request_limit,
            max_input_tokens=payload.max_input_tokens,
            max_output_tokens=payload.max_output_tokens,
        )
        record_audit_event(
            conn,
            organisation_id=ctx["organisation_id"],
            request_id=f"aicfg_{uuid.uuid4().hex[:8]}",
            run_id=None,
            agent_id="system_admin",
            employee_id=ctx["employee_id"],
            actor_id=ctx["employee_id"],
            task_id="ai_safeguards_update",
            task_objective="Update Gemini zero-billing safeguards / global kill switch",
            stage="SETTINGS_UPDATED",
            tool="settings",
            action="update_ai_safeguards",
            arguments=payload.model_dump(exclude_none=True),
            policy_rule="POL-012",
            decision="INFO",
            reason=f"Administrator updated AI safeguards (kill_switch={updated['kill_switch_enabled']}, daily_limit={updated['daily_limit']})",
            executed=True,
            state_change=f"ai_runtime_settings.kill_switch={updated['kill_switch_enabled']}",
        )
        return {"saved": True, "ai": updated}
    finally:
        conn.close()
