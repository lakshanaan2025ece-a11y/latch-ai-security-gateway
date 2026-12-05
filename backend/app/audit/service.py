"""Append-only Audit Trail and Security Event service for LATCH."""

from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

from app.models.db import utc_now

_SENSITIVE_AUDIT_KEYS = {
    "password",
    "secret",
    "api_key",
    "token",
    "authorization",
    "session_token",
    "bank_account_number",
    "government_id",
    "billing_account_iban",
    "settlement_bank_account",
}


def sanitize_audit_arguments(obj: Any) -> Any:
    """Recursively redact sensitive keys before persisting to append-only audit_events."""
    if isinstance(obj, dict):
        return {
            k: ("[REDACTED]" if str(k).lower() in _SENSITIVE_AUDIT_KEYS else sanitize_audit_arguments(v))
            for k, v in obj.items()
        }
    if isinstance(obj, list):
        return [sanitize_audit_arguments(item) for item in obj]
    return obj


def record_audit_event(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    request_id: str,
    run_id: str | None = None,
    agent_id: str,
    employee_id: str,
    actor_id: str,
    task_id: str,
    task_objective: str,
    stage: str,
    tool: str,
    action: str,
    arguments: dict[str, Any],
    policy_rule: str | None,
    decision: str,
    reason: str,
    executed: bool,
    approval_id: str | None = None,
    reviewer_id: str | None = None,
    state_change: str | None = None,
) -> str:
    evt_id = f"evt_{uuid.uuid4().hex[:8]}"
    audit_arguments = dict(arguments)
    if tool == "email" and isinstance(audit_arguments.get("body"), str):
        audit_arguments["body"] = f"[redacted; {len(audit_arguments['body'])} characters]"
    conn.execute(
        """
        INSERT INTO audit_events (
            audit_event_id, organisation_id, request_id, run_id, agent_id, employee_id,
            actor_id, task_id, task_objective, stage, tool, action, arguments_json,
            policy_rule, decision, reason, executed, approval_id, reviewer_id,
            state_change, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            evt_id,
            organisation_id,
            request_id,
            run_id,
            agent_id,
            employee_id,
            actor_id,
            task_id,
            task_objective,
            stage,
            tool,
            action,
            json.dumps(sanitize_audit_arguments(audit_arguments), sort_keys=True),
            policy_rule,
            decision,
            reason,
            1 if executed else 0,
            approval_id,
            reviewer_id,
            state_change,
            utc_now(),
        ),
    )
    conn.commit()
    return evt_id


def record_security_event(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    request_id: str,
    employee_id: str,
    agent_id: str,
    event_type: str,
    severity: str,
    tool: str,
    action: str,
    decision: str,
    policy_rule: str,
    reason: str,
    signals: list[str],
) -> str:
    sevt_id = f"sec_{uuid.uuid4().hex[:8]}"
    conn.execute(
        """
        INSERT INTO security_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            sevt_id,
            organisation_id,
            request_id,
            employee_id,
            agent_id,
            event_type,
            severity,
            tool,
            action,
            decision,
            policy_rule,
            reason,
            json.dumps(signals),
            utc_now(),
        ),
    )
    conn.commit()
    return sevt_id
