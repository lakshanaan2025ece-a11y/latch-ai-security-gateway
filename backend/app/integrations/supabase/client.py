"""Supabase integration client, health check, and operational diagnostics.

Never exposes SUPABASE_SERVICE_ROLE_KEY or SUPABASE_DB_URL credentials in any response or log.
"""

from __future__ import annotations

import time
import urllib.error
import urllib.request
from typing import Any

from app.core.config import get_settings_config
from app.core.logging import log_structured


def check_supabase_health(*, timeout: float = 4.0, max_retries: int = 1) -> dict[str, Any]:
    """Check Supabase REST/Auth reachability if configured. Never leaks secrets."""
    cfg = get_settings_config()
    if not cfg.supabase_configured:
        return {
            "status": "not_configured",
            "configured": False,
            "missing_vars": cfg.missing_supabase_vars(),
            "detail": "Supabase credentials are not configured in backend/.env; local SQLite persistence is active.",
        }

    health_url = f"{cfg.supabase_url}/auth/v1/health"
    api_key = cfg.supabase_anon_key or cfg.supabase_service_role_key
    last_error = "unknown_error"

    for attempt in range(max_retries + 1):
        started = time.perf_counter()
        req = urllib.request.Request(
            health_url,
            headers={"apikey": api_key, "Accept": "application/json"},
            method="GET",
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
                if 200 <= resp.status < 300:
                    return {
                        "status": "connected",
                        "configured": True,
                        "latency_ms": elapsed_ms,
                        "db_url_configured": cfg.supabase_db_configured,
                        "detail": "Supabase Auth/REST health check succeeded.",
                    }
                last_error = f"HTTP {resp.status}"
        except urllib.error.HTTPError as exc:
            last_error = f"HTTP {exc.code}"
            if exc.code < 500:
                break
        except (urllib.error.URLError, TimeoutError) as exc:
            last_error = type(exc).__name__
        if attempt < max_retries:
            time.sleep(0.2)

    log_structured("supabase_health_check_failed", error=last_error)
    return {
        "status": "unavailable",
        "configured": True,
        "db_url_configured": cfg.supabase_db_configured,
        "detail": f"Supabase health check failed ({last_error}).",
    }
