"""Shared FastAPI authentication & authorization dependencies.

Supports:
  1. Server-issued LATCH session tokens (`X-Session-Token`) with TTL expiration & revocation.
  2. Supabase Auth Bearer JWT (`Authorization: Bearer <jwt>`) verified server-side via
     Supabase Auth (`/auth/v1/user`) and mapped to trusted database employee/role records.
  3. Zero client-supplied role trust: `X-Employee-Id` header fallback is disabled by default
     (rejected with 401 on all authenticated routes).
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Header, HTTPException

from app.core.config import get_settings_config
from app.integrations.supabase.auth import verify_supabase_bearer_token
from app.models.db import get_connection


def _is_session_expired(created_at_iso: str, ttl_hours: int) -> bool:
    try:
        created = datetime.fromisoformat(created_at_iso.replace("Z", "+00:00"))
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        return datetime.now(timezone.utc) > created + timedelta(hours=ttl_hours)
    except Exception:
        return True


def _build_employee_context(
    conn: sqlite3.Connection,
    emp: sqlite3.Row,
    *,
    session_token: str | None = None,
    auth_mode: str = "demo_session",
) -> dict[str, Any]:
    org = conn.execute(
        "SELECT name FROM organisations WHERE organisation_id = ?",
        (emp["organisation_id"],),
    ).fetchone()
    return {
        "organisation_id": emp["organisation_id"],
        "organisation_name": org["name"] if org else emp["organisation_id"],
        "employee_id": emp["employee_id"],
        "name": emp["name"],
        "email": emp["email"],
        "department": emp["department"],
        "job_title": emp["job_title"],
        "role": emp["role"],
        "roles": json.loads(emp["roles_json"]),
        "is_reviewer": bool(emp["is_reviewer"]),
        "session_token": session_token,
        "auth_mode": auth_mode,
    }


def _resolve_session(
    x_session_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
    x_employee_id: str | None = Header(default=None),
) -> dict[str, Any]:
    """Authenticate caller via verified X-Session-Token or Supabase Bearer JWT.

    SECURITY INVARIANT: Spoofable X-Employee-Id header alone is NEVER accepted.
    """
    cfg = get_settings_config()

    # 1. Server-verified Supabase Auth Bearer token (production path)
    if isinstance(authorization, str) and authorization.lower().startswith("bearer "):
        jwt_token = authorization.split(" ", 1)[1].strip()
        user_info = verify_supabase_bearer_token(jwt_token)
        if not user_info or not user_info.get("email"):
            raise HTTPException(status_code=401, detail="Invalid or expired Supabase access token")
        conn = get_connection()
        try:
            emp = conn.execute(
                "SELECT * FROM employees WHERE lower(email) = lower(?) AND active = 1",
                (str(user_info["email"]),),
            ).fetchone()
            if not emp:
                raise HTTPException(
                    status_code=403,
                    detail="Authenticated user does not belong to an active LATCH organisation",
                )
            return _build_employee_context(conn, emp, session_token=None, auth_mode="supabase_jwt")
        finally:
            conn.close()

    # 2. Server-issued session token (demo / local session path)
    if not isinstance(x_session_token, str) or not x_session_token:
        if isinstance(x_employee_id, str) and x_employee_id:
            raise HTTPException(
                status_code=401,
                detail="Authentication required: X-Employee-Id header is not accepted; present a server-issued X-Session-Token or Bearer JWT",
            )
        raise HTTPException(status_code=401, detail="Authentication required: missing X-Session-Token")

    conn = get_connection()
    try:
        sess = conn.execute(
            "SELECT * FROM sessions WHERE session_token = ? AND revoked_at IS NULL",
            (x_session_token,),
        ).fetchone()
        if not sess:
            raise HTTPException(status_code=401, detail="Invalid or revoked session token")
        if _is_session_expired(sess["created_at"], cfg.session_ttl_hours):
            raise HTTPException(status_code=401, detail="Session token has expired; please sign in again")
        emp = conn.execute(
            "SELECT * FROM employees WHERE employee_id = ? AND active = 1",
            (sess["employee_id"],),
        ).fetchone()
        if not emp:
            raise HTTPException(status_code=401, detail="Authenticated employee is inactive or not found")
        return _build_employee_context(conn, emp, session_token=x_session_token, auth_mode="demo_session")
    finally:
        conn.close()


def _require_strict_session(
    x_session_token: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    """Strict session dependency for sensitive operations (gateway, approvals, admin settings)."""
    has_token = isinstance(x_session_token, str) and bool(x_session_token)
    has_bearer = isinstance(authorization, str) and authorization.lower().startswith("bearer ")
    if not has_token and not has_bearer:
        raise HTTPException(
            status_code=401,
            detail="Server-issued X-Session-Token or Supabase Bearer JWT required for sensitive operations",
        )
    return _resolve_session(x_session_token=x_session_token, authorization=authorization, x_employee_id=None)
