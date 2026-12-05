"""Server-side Supabase Auth JWT verification.

Validates Bearer access tokens directly against Supabase Auth (`/auth/v1/user`).
Never trusts client-editable JWT user_metadata for roles or organisation claims:
only the verified email/sub is extracted, and roles/org membership are always
resolved from trusted backend database records.
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request
from typing import Any

from app.core.config import get_settings_config
from app.core.logging import log_structured


def verify_supabase_bearer_token(access_token: str, *, timeout: float = 5.0) -> dict[str, Any] | None:
    """Verify a Supabase Auth JWT server-side. Returns user dict or None on failure."""
    if not access_token or len(access_token) < 16:
        return None
    cfg = get_settings_config()
    if not cfg.supabase_url or not (cfg.supabase_anon_key or cfg.supabase_service_role_key):
        return None

    api_key = cfg.supabase_anon_key or cfg.supabase_service_role_key
    url = f"{cfg.supabase_url}/auth/v1/user"
    req = urllib.request.Request(
        url,
        headers={
            "apikey": api_key,
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            payload = json.loads(resp.read().decode("utf-8"))
            if not isinstance(payload, dict) or not payload.get("id"):
                return None
            return {
                "id": str(payload["id"]),
                "email": payload.get("email"),
                "aud": payload.get("aud"),
            }
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError) as exc:
        log_structured("supabase_auth_verify_failed", reason=type(exc).__name__)
        return None
