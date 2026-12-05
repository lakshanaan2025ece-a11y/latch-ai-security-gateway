"""Centralised LATCH backend configuration loader.

Loads environment variables from:
  1. Process environment (highest priority)
  2. backend/.env (primary backend environment file)
  3. <repo_root>/.env (fallback for convenience)

SECURITY INVARIANT: Secret values (API keys, service-role keys, DB passwords)
are NEVER logged, printed, or returned in API responses.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent

# Explicitly allowlisted free-tier Gemini model identifiers.
# Never automatically fall back to paid models or alternate paid providers.
DEFAULT_ALLOWED_GEMINI_MODELS: tuple[str, ...] = (
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
)

# Hard upper bounds for administrator-configurable zero-billing caps.
MAX_BOUNDED_DAILY_REQUESTS = 100
MAX_BOUNDED_MONTHLY_REQUESTS = 1000
MAX_BOUNDED_INPUT_TOKENS = 16000
MAX_BOUNDED_OUTPUT_TOKENS = 2000


def _parse_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key:
            values[key] = val
    return values


def _load_env_defaults() -> None:
    for candidate in (BACKEND_DIR / ".env", REPO_ROOT / ".env"):
        for k, v in _parse_env_file(candidate).items():
            os.environ.setdefault(k, v)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _env_int(name: str, default: int, *, minimum: int = 1, maximum: int | None = None) -> int:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        parsed = int(raw.strip())
    except ValueError:
        return default
    parsed = max(minimum, parsed)
    if maximum is not None:
        parsed = min(maximum, parsed)
    return parsed


@dataclass(frozen=True)
class LatchSettings:
    app_env: str
    demo_mode: bool
    session_ttl_hours: int
    cors_origins: tuple[str, ...]

    # Supabase configuration (backend-only secrets)
    supabase_url: str
    supabase_anon_key: str
    supabase_service_role_key: str
    supabase_db_url: str

    # Gemini zero-billing configuration (disabled by default until explicitly enabled)
    gemini_enabled: bool
    gemini_api_key: str
    gemini_model: str
    gemini_allowed_models: tuple[str, ...]
    gemini_daily_request_limit: int
    gemini_monthly_request_limit: int
    gemini_max_input_tokens: int
    gemini_max_output_tokens: int
    gemini_max_concurrency: int
    gemini_timeout_seconds: int
    gemini_billing_status: str

    @property
    def supabase_configured(self) -> bool:
        return bool(self.supabase_url and (self.supabase_service_role_key or self.supabase_anon_key))

    @property
    def supabase_db_configured(self) -> bool:
        return bool(self.supabase_db_url)

    @property
    def gemini_configured(self) -> bool:
        return bool(
            self.gemini_enabled
            and self.gemini_api_key
            and self.gemini_model in self.gemini_allowed_models
        )

    def missing_supabase_vars(self) -> list[str]:
        missing: list[str] = []
        if not self.supabase_url:
            missing.append("SUPABASE_URL")
        if not self.supabase_anon_key:
            missing.append("SUPABASE_ANON_KEY")
        if not self.supabase_service_role_key:
            missing.append("SUPABASE_SERVICE_ROLE_KEY")
        if not self.supabase_db_url:
            missing.append("SUPABASE_DB_URL")
        return missing

    def safe_summary(self) -> dict[str, object]:
        """Return non-secret configuration diagnostics for health/settings endpoints."""
        return {
            "app_env": self.app_env,
            "demo_mode": self.demo_mode,
            "session_ttl_hours": self.session_ttl_hours,
            "supabase_configured": self.supabase_configured,
            "supabase_db_configured": self.supabase_db_configured,
            "supabase_missing_vars": self.missing_supabase_vars(),
            "gemini_enabled": self.gemini_enabled,
            "gemini_api_key_present": bool(self.gemini_api_key),
            "gemini_model": self.gemini_model,
            "gemini_model_allowlisted": self.gemini_model in self.gemini_allowed_models,
            "gemini_billing_status": self.gemini_billing_status,
            "env_file_expected": str(BACKEND_DIR / ".env"),
            "env_file_present": (BACKEND_DIR / ".env").is_file() or (REPO_ROOT / ".env").is_file(),
        }


def get_settings_config() -> LatchSettings:
    _load_env_defaults()
    raw_origins = os.getenv(
        "LATCH_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000",
    )
    origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())

    raw_allowed = os.getenv("GEMINI_ALLOWED_MODELS", ",".join(DEFAULT_ALLOWED_GEMINI_MODELS))
    allowed_models = tuple(m.strip() for m in raw_allowed.split(",") if m.strip()) or DEFAULT_ALLOWED_GEMINI_MODELS
    model_id = os.getenv("GEMINI_MODEL", "gemini-2.5-flash-lite").strip()

    return LatchSettings(
        app_env=os.getenv("LATCH_ENV", "development").strip().lower(),
        demo_mode=_env_bool("LATCH_DEMO_MODE", True),
        session_ttl_hours=_env_int("LATCH_SESSION_TTL_HOURS", 24, minimum=1, maximum=168),
        cors_origins=origins,
        supabase_url=os.getenv("SUPABASE_URL", "").strip().rstrip("/"),
        supabase_anon_key=os.getenv("SUPABASE_ANON_KEY", "").strip(),
        supabase_service_role_key=os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip(),
        supabase_db_url=os.getenv("SUPABASE_DB_URL", "").strip(),
        gemini_enabled=_env_bool("GEMINI_ENABLED", False),
        gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
        gemini_model=model_id,
        gemini_allowed_models=allowed_models,
        gemini_daily_request_limit=_env_int("GEMINI_DAILY_REQUEST_LIMIT", 50, minimum=1, maximum=MAX_BOUNDED_DAILY_REQUESTS),
        gemini_monthly_request_limit=_env_int("GEMINI_MONTHLY_REQUEST_LIMIT", 500, minimum=1, maximum=MAX_BOUNDED_MONTHLY_REQUESTS),
        gemini_max_input_tokens=_env_int("GEMINI_MAX_INPUT_TOKENS", 8000, minimum=256, maximum=MAX_BOUNDED_INPUT_TOKENS),
        gemini_max_output_tokens=_env_int("GEMINI_MAX_OUTPUT_TOKENS", 1000, minimum=64, maximum=MAX_BOUNDED_OUTPUT_TOKENS),
        gemini_max_concurrency=_env_int("GEMINI_MAX_CONCURRENCY", 1, minimum=1, maximum=1),
        gemini_timeout_seconds=_env_int("GEMINI_TIMEOUT_SECONDS", 20, minimum=5, maximum=60),
        gemini_billing_status=os.getenv("GEMINI_BILLING_STATUS", "billing_disabled_free_tier_only").strip(),
    )
