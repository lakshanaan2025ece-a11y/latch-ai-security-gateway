"""Health & non-secret runtime diagnostics router."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter

from app.core.config import get_settings_config
from app.integrations.gemini.guard import get_gemini_usage_status
from app.models.db import get_connection

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, Any]:
    cfg = get_settings_config()
    db_ok = False
    ai_status: dict[str, Any] = {}
    conn = get_connection()
    try:
        conn.execute("SELECT 1").fetchone()
        db_ok = True
        ai_status = get_gemini_usage_status(conn)
    except Exception:
        db_ok = False
    finally:
        conn.close()

    return {
        "status": "ok" if db_ok else "degraded",
        "service": "latch-backend",
        "database": "sqlite_ready" if db_ok else "unavailable",
        "supabase_configured": cfg.supabase_configured,
        "gemini_ready": bool(ai_status.get("ready", False)),
        "gemini_kill_switch": bool(ai_status.get("kill_switch_enabled", False)),
        "demo_mode": cfg.demo_mode,
    }
