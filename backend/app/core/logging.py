"""Structured safe logging helpers for LATCH backend (never logs secrets)."""

from __future__ import annotations

import json
import logging
from typing import Any

from app.audit.service import sanitize_audit_arguments

logger = logging.getLogger("latch.backend")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(name)s: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


def log_structured(event: str, **fields: Any) -> None:
    safe_fields = sanitize_audit_arguments(fields)
    logger.info("%s %s", event, json.dumps(safe_fields, sort_keys=True, default=str))
