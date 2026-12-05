"""Strict Zero-Billing Protection Guard for Google Gemini API.

Non-negotiable safeguards:
1. Allowlisted free-tier models only (no automatic paid-model or paid-provider fallback).
2. Persistent daily (default 50/UTC day) and monthly (default 500/UTC month) request limits.
3. Conservative preflight input-token (default 8,000) and output-token (default 1,000) limits.
4. Atomic concurrency reservation (max 1 in-flight Gemini request).
5. Server-side global AI kill switch (admin-only, persisted in DB).
6. Fail-closed: any exceeded cap, missing key, unapproved model, or active kill switch
   rejects the request BEFORE any outbound HTTP call is made.
"""

from __future__ import annotations

import sqlite3
import threading
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

from app.core.config import (
    MAX_BOUNDED_DAILY_REQUESTS,
    MAX_BOUNDED_INPUT_TOKENS,
    MAX_BOUNDED_MONTHLY_REQUESTS,
    MAX_BOUNDED_OUTPUT_TOKENS,
    get_settings_config,
)
from app.models.db import utc_now

_RESERVATION_LOCK = threading.Lock()
_IN_FLIGHT_COUNT = 0


class GeminiQuotaRejected(RuntimeError):
    """Raised before any outbound Gemini HTTP call when a zero-billing safeguard blocks execution."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class QuotaReservation:
    usage_id: str
    model_id: str
    estimated_input_tokens: int
    max_output_tokens: int


def estimate_tokens_conservative(text: str) -> int:
    """Conservative preflight token estimate (~3 chars/token + 64 token system overhead)."""
    if not text:
        return 64
    return max(64, (len(text) // 3) + 64)


def ensure_runtime_settings_row(conn: sqlite3.Connection) -> sqlite3.Row:
    cfg = get_settings_config()
    row = conn.execute(
        "SELECT * FROM ai_runtime_settings WHERE setting_key = 'global'"
    ).fetchone()
    if row:
        return row
    conn.execute(
        """
        INSERT OR IGNORE INTO ai_runtime_settings (
            setting_key, kill_switch_enabled, daily_request_limit, monthly_request_limit,
            max_input_tokens, max_output_tokens, updated_by, updated_at
        ) VALUES ('global', 0, ?, ?, ?, ?, 'system', ?)
        """,
        (
            cfg.gemini_daily_request_limit,
            cfg.gemini_monthly_request_limit,
            cfg.gemini_max_input_tokens,
            cfg.gemini_max_output_tokens,
            utc_now(),
        ),
    )
    conn.commit()
    return conn.execute("SELECT * FROM ai_runtime_settings WHERE setting_key = 'global'").fetchone()


def update_ai_runtime_settings(
    conn: sqlite3.Connection,
    *,
    actor_id: str,
    kill_switch_enabled: bool | None = None,
    daily_request_limit: int | None = None,
    monthly_request_limit: int | None = None,
    max_input_tokens: int | None = None,
    max_output_tokens: int | None = None,
) -> dict[str, Any]:
    """Admin-only bounded update of zero-billing AI runtime settings."""
    current = ensure_runtime_settings_row(conn)
    ks = (1 if kill_switch_enabled else 0) if kill_switch_enabled is not None else int(current["kill_switch_enabled"])
    daily = int(daily_request_limit) if daily_request_limit is not None else int(current["daily_request_limit"])
    monthly = int(monthly_request_limit) if monthly_request_limit is not None else int(current["monthly_request_limit"])
    max_in = int(max_input_tokens) if max_input_tokens is not None else int(current["max_input_tokens"])
    max_out = int(max_output_tokens) if max_output_tokens is not None else int(current["max_output_tokens"])

    # Enforce strict server-side upper bounds so even an admin cannot disable zero-billing caps
    daily = max(1, min(daily, MAX_BOUNDED_DAILY_REQUESTS))
    monthly = max(daily, min(monthly, MAX_BOUNDED_MONTHLY_REQUESTS))
    max_in = max(256, min(max_in, MAX_BOUNDED_INPUT_TOKENS))
    max_out = max(64, min(max_out, MAX_BOUNDED_OUTPUT_TOKENS))

    now = utc_now()
    conn.execute(
        """
        UPDATE ai_runtime_settings
        SET kill_switch_enabled = ?, daily_request_limit = ?, monthly_request_limit = ?,
            max_input_tokens = ?, max_output_tokens = ?, updated_by = ?, updated_at = ?
        WHERE setting_key = 'global'
        """,
        (ks, daily, monthly, max_in, max_out, actor_id, now),
    )
    conn.commit()
    return get_gemini_usage_status(conn)


def _utc_buckets() -> tuple[str, str]:
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%d"), now.strftime("%Y-%m")


def _record_rejection(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    employee_id: str,
    model_id: str,
    estimated_input_tokens: int,
    reason: str,
) -> None:
    utc_date, utc_month = _utc_buckets()
    now = utc_now()
    conn.execute(
        """
        INSERT INTO gemini_usage_records (
            usage_id, organisation_id, employee_id, model_id, utc_date, utc_month,
            status, estimated_input_tokens, actual_input_tokens, actual_output_tokens,
            failure_reason, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'REJECTED', ?, NULL, NULL, ?, ?, ?)
        """,
        (
            f"gem_{uuid.uuid4().hex[:10]}",
            organisation_id,
            employee_id,
            model_id,
            utc_date,
            utc_month,
            estimated_input_tokens,
            reason[:300],
            now,
            now,
        ),
    )
    conn.commit()


def reserve_gemini_quota(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    employee_id: str,
    prompt_text: str,
    requested_output_tokens: int | None = None,
) -> QuotaReservation:
    """Atomically validate all zero-billing limits and reserve 1 request slot BEFORE contacting Gemini."""
    global _IN_FLIGHT_COUNT

    cfg = get_settings_config()
    runtime = ensure_runtime_settings_row(conn)
    est_input = estimate_tokens_conservative(prompt_text)

    if not cfg.gemini_enabled:
        raise GeminiQuotaRejected("gemini_disabled", "Gemini integration is disabled (GEMINI_ENABLED=false)")
    if not cfg.gemini_api_key:
        raise GeminiQuotaRejected("missing_api_key", "GEMINI_API_KEY is not configured in backend/.env")
    if cfg.gemini_model not in cfg.gemini_allowed_models:
        _record_rejection(
            conn,
            organisation_id=organisation_id,
            employee_id=employee_id,
            model_id=cfg.gemini_model,
            estimated_input_tokens=est_input,
            reason="unapproved_model",
        )
        raise GeminiQuotaRejected(
            "model_not_allowlisted",
            f"Model '{cfg.gemini_model}' is not in the free-tier allowlist",
        )

    if bool(runtime["kill_switch_enabled"]):
        _record_rejection(
            conn,
            organisation_id=organisation_id,
            employee_id=employee_id,
            model_id=cfg.gemini_model,
            estimated_input_tokens=est_input,
            reason="global_kill_switch_enabled",
        )
        raise GeminiQuotaRejected("kill_switch_active", "Global AI kill switch is enabled")

    max_in = min(int(runtime["max_input_tokens"]), cfg.gemini_max_input_tokens)
    max_out = min(int(runtime["max_output_tokens"]), cfg.gemini_max_output_tokens)
    daily_limit = min(int(runtime["daily_request_limit"]), cfg.gemini_daily_request_limit)
    monthly_limit = min(int(runtime["monthly_request_limit"]), cfg.gemini_monthly_request_limit)

    if est_input > max_in:
        _record_rejection(
            conn,
            organisation_id=organisation_id,
            employee_id=employee_id,
            model_id=cfg.gemini_model,
            estimated_input_tokens=est_input,
            reason=f"input_tokens_exceeded:{est_input}>{max_in}",
        )
        raise GeminiQuotaRejected(
            "input_token_limit_exceeded",
            f"Estimated input tokens ({est_input}) exceed limit ({max_in})",
        )

    eff_out = requested_output_tokens if requested_output_tokens is not None else max_out
    if eff_out > max_out:
        _record_rejection(
            conn,
            organisation_id=organisation_id,
            employee_id=employee_id,
            model_id=cfg.gemini_model,
            estimated_input_tokens=est_input,
            reason=f"output_tokens_exceeded:{eff_out}>{max_out}",
        )
        raise GeminiQuotaRejected(
            "output_token_limit_exceeded",
            f"Requested output tokens ({eff_out}) exceed limit ({max_out})",
        )

    utc_date, utc_month = _utc_buckets()
    with _RESERVATION_LOCK:
        if _IN_FLIGHT_COUNT >= cfg.gemini_max_concurrency:
            _record_rejection(
                conn,
                organisation_id=organisation_id,
                employee_id=employee_id,
                model_id=cfg.gemini_model,
                estimated_input_tokens=est_input,
                reason="concurrency_limit_reached",
            )
            raise GeminiQuotaRejected(
                "concurrency_limit_reached",
                f"Maximum concurrent Gemini requests ({cfg.gemini_max_concurrency}) already in flight",
            )

        # Count RESERVED + SUCCEEDED + FAILED (never allow infinite retries to bypass quota)
        daily_used = int(
            conn.execute(
                "SELECT COUNT(*) FROM gemini_usage_records WHERE utc_date = ? AND status IN ('RESERVED', 'SUCCEEDED', 'FAILED')",
                (utc_date,),
            ).fetchone()[0]
        )
        if daily_used >= daily_limit:
            _record_rejection(
                conn,
                organisation_id=organisation_id,
                employee_id=employee_id,
                model_id=cfg.gemini_model,
                estimated_input_tokens=est_input,
                reason=f"daily_limit_exhausted:{daily_used}/{daily_limit}",
            )
            raise GeminiQuotaRejected(
                "daily_limit_exhausted",
                f"Daily Gemini request limit reached ({daily_used}/{daily_limit} UTC day)",
            )

        monthly_used = int(
            conn.execute(
                "SELECT COUNT(*) FROM gemini_usage_records WHERE utc_month = ? AND status IN ('RESERVED', 'SUCCEEDED', 'FAILED')",
                (utc_month,),
            ).fetchone()[0]
        )
        if monthly_used >= monthly_limit:
            _record_rejection(
                conn,
                organisation_id=organisation_id,
                employee_id=employee_id,
                model_id=cfg.gemini_model,
                estimated_input_tokens=est_input,
                reason=f"monthly_limit_exhausted:{monthly_used}/{monthly_limit}",
            )
            raise GeminiQuotaRejected(
                "monthly_limit_exhausted",
                f"Monthly Gemini request limit reached ({monthly_used}/{monthly_limit} UTC month)",
            )

        usage_id = f"gem_{uuid.uuid4().hex[:10]}"
        conn.execute(
            """
            INSERT INTO gemini_usage_records (
                usage_id, organisation_id, employee_id, model_id, utc_date, utc_month,
                status, estimated_input_tokens, actual_input_tokens, actual_output_tokens,
                failure_reason, created_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, 'RESERVED', ?, NULL, NULL, NULL, ?, NULL)
            """,
            (usage_id, organisation_id, employee_id, cfg.gemini_model, utc_date, utc_month, est_input, utc_now()),
        )
        conn.commit()
        _IN_FLIGHT_COUNT += 1
        return QuotaReservation(
            usage_id=usage_id,
            model_id=cfg.gemini_model,
            estimated_input_tokens=est_input,
            max_output_tokens=eff_out,
        )


def complete_gemini_reservation(
    conn: sqlite3.Connection,
    reservation: QuotaReservation,
    *,
    succeeded: bool,
    actual_input_tokens: int | None = None,
    actual_output_tokens: int | None = None,
    failure_reason: str | None = None,
) -> None:
    """Reconcile a completed/failed Gemini request and release the in-flight concurrency slot."""
    global _IN_FLIGHT_COUNT
    try:
        conn.execute(
            """
            UPDATE gemini_usage_records
            SET status = ?, actual_input_tokens = ?, actual_output_tokens = ?,
                failure_reason = ?, completed_at = ?
            WHERE usage_id = ?
            """,
            (
                "SUCCEEDED" if succeeded else "FAILED",
                actual_input_tokens,
                actual_output_tokens,
                (failure_reason[:300] if failure_reason else None),
                utc_now(),
                reservation.usage_id,
            ),
        )
        conn.commit()
    finally:
        with _RESERVATION_LOCK:
            _IN_FLIGHT_COUNT = max(0, _IN_FLIGHT_COUNT - 1)


def get_gemini_usage_status(conn: sqlite3.Connection) -> dict[str, Any]:
    """Return non-secret Gemini provider status, limits, and persistent usage counters."""
    cfg = get_settings_config()
    runtime = ensure_runtime_settings_row(conn)
    utc_date, utc_month = _utc_buckets()

    daily_used = int(
        conn.execute(
            "SELECT COUNT(*) FROM gemini_usage_records WHERE utc_date = ? AND status IN ('RESERVED', 'SUCCEEDED', 'FAILED')",
            (utc_date,),
        ).fetchone()[0]
    )
    monthly_used = int(
        conn.execute(
            "SELECT COUNT(*) FROM gemini_usage_records WHERE utc_month = ? AND status IN ('RESERVED', 'SUCCEEDED', 'FAILED')",
            (utc_month,),
        ).fetchone()[0]
    )
    rejected_today = int(
        conn.execute(
            "SELECT COUNT(*) FROM gemini_usage_records WHERE utc_date = ? AND status = 'REJECTED'",
            (utc_date,),
        ).fetchone()[0]
    )

    daily_limit = min(int(runtime["daily_request_limit"]), cfg.gemini_daily_request_limit)
    monthly_limit = min(int(runtime["monthly_request_limit"]), cfg.gemini_monthly_request_limit)
    max_in = min(int(runtime["max_input_tokens"]), cfg.gemini_max_input_tokens)
    max_out = min(int(runtime["max_output_tokens"]), cfg.gemini_max_output_tokens)
    kill_switch = bool(runtime["kill_switch_enabled"])

    ready = cfg.gemini_configured and not kill_switch and daily_used < daily_limit and monthly_used < monthly_limit

    return {
        "enabled": cfg.gemini_enabled,
        "api_key_configured": bool(cfg.gemini_api_key),
        "ready": ready,
        "kill_switch_enabled": kill_switch,
        "model_id": cfg.gemini_model,
        "allowed_models": list(cfg.gemini_allowed_models),
        "billing_status": cfg.gemini_billing_status,
        "utc_date": utc_date,
        "utc_month": utc_month,
        "daily_used": daily_used,
        "daily_limit": daily_limit,
        "daily_remaining": max(0, daily_limit - daily_used),
        "monthly_used": monthly_used,
        "monthly_limit": monthly_limit,
        "monthly_remaining": max(0, monthly_limit - monthly_used),
        "rejected_today": rejected_today,
        "max_input_tokens": max_in,
        "max_output_tokens": max_out,
        "max_concurrency": cfg.gemini_max_concurrency,
        "in_flight": _IN_FLIGHT_COUNT,
        "fallback_provider": "deterministic_mock",
    }
