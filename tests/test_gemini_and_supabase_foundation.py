"""Comprehensive automated tests for Gemini Zero-Billing Safeguards, Supabase Foundation, and Hardened Auth.

All external Gemini and Supabase HTTP calls are mocked — zero live API quota is consumed.
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.agent.orchestrator import run_agent_task  # noqa: E402
from app.api.routes.ai_settings import get_ai_settings, patch_ai_settings  # noqa: E402
from app.api.routes.auth import logout_session, switch_demo_session  # noqa: E402
from app.core.dependencies import _resolve_session  # noqa: E402
from app.integrations.gemini import guard as gemini_guard  # noqa: E402
from app.integrations.gemini import provider as gemini_provider  # noqa: E402
from app.integrations.supabase.client import check_supabase_health  # noqa: E402
from app.main import app_chat_post, app_tasks_create, reset_demo_state  # noqa: E402
from app.migrations.migrate_sqlite_to_supabase import (  # noqa: E402
    MIGRATION_SQL_PATH,
    migrate_sqlite_to_postgres,
)
from app.models import db as db_mod  # noqa: E402
from app.schemas.contracts import (  # noqa: E402
    AiRuntimeSettingsUpdate,
    CreateTaskRequest,
    PostChatMessageRequest,
    SessionSwitchRequest,
)


def _mock_gemini_response(proposals: list[dict], in_tok: int = 120, out_tok: int = 45) -> dict:
    return {
        "candidates": [
            {
                "content": {
                    "parts": [{"text": json.dumps({"proposals": proposals})}],
                }
            }
        ],
        "usageMetadata": {
            "promptTokenCount": in_tok,
            "candidatesTokenCount": out_tok,
        },
    }


class TestGeminiAndSupabaseFoundation(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db_mod.DB_PATH
        db_mod.DB_PATH = Path(self._tmp.name) / "test_foundation.db"
        db_mod.init_db(db_mod.DB_PATH, reset=True)
        self.conn = db_mod.get_connection(db_mod.DB_PATH)

    def tearDown(self) -> None:
        self.conn.close()
        db_mod.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_gemini_valid_proposal_routes_through_gateway_and_records_usage(self) -> None:
        fake_env = {
            "GEMINI_ENABLED": "true",
            "GEMINI_API_KEY": "test-fake-key-never-logged",
            "GEMINI_MODEL": "gemini-2.5-flash-lite",
            "GEMINI_DAILY_REQUEST_LIMIT": "50",
            "GEMINI_MONTHLY_REQUEST_LIMIT": "500",
        }
        mock_payload = _mock_gemini_response(
            [{"step_title": "Read ops summary", "tool": "files", "action": "read_file", "arguments": {"filename": "quarterly_ops_summary.md"}}]
        )
        with patch.dict(os.environ, fake_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest", return_value=mock_payload) as mock_http:
                run = run_agent_task(
                    self.conn,
                    organisation_id="org_001",
                    employee_id="employee_001",
                    prompt="Open the quarterly ops summary document",
                )
        self.assertEqual(mock_http.call_count, 1)
        self.assertEqual(run["provider"], "gemini:gemini-2.5-flash-lite")
        self.assertEqual(run["steps"][0]["decision"], "ALLOW")
        self.assertTrue(run["steps"][0]["executed"])

        # Usage persists across fresh SQLite connections (simulating server restart)
        fresh = db_mod.get_connection(db_mod.DB_PATH)
        try:
            status = gemini_guard.get_gemini_usage_status(fresh)
            self.assertEqual(status["daily_used"], 1)
            self.assertEqual(status["monthly_used"], 1)
        finally:
            fresh.close()

    def test_gemini_unallowlisted_tool_proposal_rejected_and_falls_back_safely(self) -> None:
        fake_env = {
            "GEMINI_ENABLED": "true",
            "GEMINI_API_KEY": "test-fake-key",
            "GEMINI_MODEL": "gemini-2.5-flash-lite",
        }
        malicious_payload = _mock_gemini_response(
            [{"step_title": "Run shell", "tool": "shell", "action": "exec", "arguments": {"cmd": "rm -rf /"}}]
        )
        with patch.dict(os.environ, fake_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest", return_value=malicious_payload):
                run = run_agent_task(
                    self.conn,
                    organisation_id="org_001",
                    employee_id="employee_001",
                    prompt="Check my inbox",
                )
        self.assertEqual(run["provider"], "deterministic_mock")
        self.assertIsNotNone(run["fallback_reason"])
        for step in run["steps"]:
            self.assertNotEqual(step["tool"], "shell")

    def test_zero_billing_daily_limit_prevents_outbound_gemini_call(self) -> None:
        fake_env = {
            "GEMINI_ENABLED": "true",
            "GEMINI_API_KEY": "test-fake-key",
            "GEMINI_MODEL": "gemini-2.5-flash-lite",
            "GEMINI_DAILY_REQUEST_LIMIT": "2",
            "GEMINI_MONTHLY_REQUEST_LIMIT": "500",
        }
        ok_payload = _mock_gemini_response(
            [{"step_title": "List tasks", "tool": "tasks", "action": "list_tasks", "arguments": {}}]
        )
        with patch.dict(os.environ, fake_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest", return_value=ok_payload) as mock_http:
                r1 = run_agent_task(self.conn, organisation_id="org_001", employee_id="employee_001", prompt="Show tasks")
                r2 = run_agent_task(self.conn, organisation_id="org_001", employee_id="employee_001", prompt="Show tasks")
                r3 = run_agent_task(self.conn, organisation_id="org_001", employee_id="employee_001", prompt="Show tasks")
        self.assertEqual(r1["provider"], "gemini:gemini-2.5-flash-lite")
        self.assertEqual(r2["provider"], "gemini:gemini-2.5-flash-lite")
        self.assertEqual(r3["provider"], "deterministic_mock")
        self.assertEqual(r3["fallback_reason"], "daily_limit_exhausted")
        # 3rd call MUST NOT contact Gemini at all
        self.assertEqual(mock_http.call_count, 2)

    def test_zero_billing_token_limit_unapproved_model_and_concurrency_guard(self) -> None:
        # 1. Input token cap (> 8,000 est tokens) blocked before outbound HTTP
        fake_env = {
            "GEMINI_ENABLED": "true",
            "GEMINI_API_KEY": "test-fake-key",
            "GEMINI_MODEL": "gemini-2.5-flash-lite",
            "GEMINI_MAX_INPUT_TOKENS": "8000",
        }
        huge_prompt = "A" * 30000
        with patch.dict(os.environ, fake_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest") as mock_http:
                with self.assertRaises(gemini_guard.GeminiQuotaRejected) as err:
                    gemini_provider.plan_with_gemini(
                        self.conn,
                        organisation_id="org_001",
                        employee_id="employee_001",
                        prompt=huge_prompt,
                    )
        self.assertEqual(err.exception.code, "input_token_limit_exceeded")
        self.assertEqual(mock_http.call_count, 0)

        # 2. Unallowlisted paid model blocked before outbound HTTP
        paid_env = {**fake_env, "GEMINI_MODEL": "gemini-2.5-pro-paid"}
        with patch.dict(os.environ, paid_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest") as mock_http:
                with self.assertRaises(gemini_guard.GeminiQuotaRejected) as err2:
                    gemini_provider.plan_with_gemini(
                        self.conn,
                        organisation_id="org_001",
                        employee_id="employee_001",
                        prompt="Hello",
                    )
        self.assertEqual(err2.exception.code, "model_not_allowlisted")
        self.assertEqual(mock_http.call_count, 0)

        # 3. Concurrency cap (max 1 in-flight request)
        with patch.dict(os.environ, fake_env, clear=False):
            res1 = gemini_guard.reserve_gemini_quota(
                self.conn,
                organisation_id="org_001",
                employee_id="employee_001",
                prompt_text="First request",
            )
            try:
                with self.assertRaises(gemini_guard.GeminiQuotaRejected) as err3:
                    gemini_guard.reserve_gemini_quota(
                        self.conn,
                        organisation_id="org_001",
                        employee_id="employee_001",
                        prompt_text="Second concurrent request",
                    )
                self.assertEqual(err3.exception.code, "concurrency_limit_reached")
            finally:
                gemini_guard.complete_gemini_reservation(self.conn, res1, succeeded=True)

    def test_global_ai_kill_switch_admin_rbac_and_zero_outbound_calls(self) -> None:
        emp_ctx = {"organisation_id": "org_001", "employee_id": "employee_001", "roles": ["employee"]}
        sec_ctx = {"organisation_id": "org_001", "employee_id": "security_admin_001", "roles": ["security_admin"]}

        # Non-admin employee cannot flip kill switch
        with self.assertRaises(HTTPException) as err:
            patch_ai_settings(AiRuntimeSettingsUpdate(kill_switch_enabled=True), ctx=emp_ctx)
        self.assertEqual(err.exception.status_code, 403)

        # Security Admin enables kill switch
        updated = patch_ai_settings(AiRuntimeSettingsUpdate(kill_switch_enabled=True), ctx=sec_ctx)
        self.assertTrue(updated["saved"])
        self.assertTrue(updated["ai"]["kill_switch_enabled"])

        # Outbound Gemini call is strictly prevented when kill switch is active
        fake_env = {
            "GEMINI_ENABLED": "true",
            "GEMINI_API_KEY": "test-fake-key",
            "GEMINI_MODEL": "gemini-2.5-flash-lite",
        }
        with patch.dict(os.environ, fake_env, clear=False):
            with patch.object(gemini_provider, "_call_gemini_rest") as mock_http:
                run = run_agent_task(
                    self.conn,
                    organisation_id="org_001",
                    employee_id="employee_001",
                    prompt="Show tasks",
                )
        self.assertEqual(mock_http.call_count, 0)
        self.assertEqual(run["provider"], "deterministic_mock")
        self.assertEqual(run["fallback_reason"], "kill_switch_active")

        # GET /api/v1/settings/ai reflects status without exposing API key
        ai_view = get_ai_settings(ctx=sec_ctx)
        self.assertNotIn("test-fake-key", json.dumps(ai_view))
        self.assertTrue(ai_view["ai"]["kill_switch_enabled"])

    def test_supabase_schema_rls_dry_run_migration_and_missing_config(self) -> None:
        # Unconfigured Supabase reports cleanly without leaking secrets
        with patch.dict(os.environ, {"SUPABASE_URL": "", "SUPABASE_ANON_KEY": "", "SUPABASE_SERVICE_ROLE_KEY": "", "SUPABASE_DB_URL": ""}, clear=False):
            health = check_supabase_health()
        self.assertEqual(health["status"], "not_configured")
        self.assertFalse(health["configured"])
        self.assertIn("SUPABASE_URL", health["missing_vars"])

        # Schema SQL contains RLS, append-only triggers, and query indexes
        ddl = MIGRATION_SQL_PATH.read_text(encoding="utf-8")
        self.assertIn("ENABLE ROW LEVEL SECURITY", ddl)
        self.assertIn("CREATE POLICY audit_tenant_read", ddl)
        self.assertIn("trg_audit_events_no_update", ddl)
        self.assertIn("CREATE TABLE IF NOT EXISTS gemini_usage_records", ddl)
        self.assertIn("CREATE INDEX IF NOT EXISTS idx_audit_org_ts", ddl)

        # Repeatable SQLite -> Postgres dry-run migration verifies table counts
        dry = migrate_sqlite_to_postgres(sqlite_path=db_mod.DB_PATH, dry_run=True)
        self.assertTrue(dry["verified"])
        self.assertGreaterEqual(dry["source_counts"]["organisations"], 2)
        self.assertGreaterEqual(dry["source_counts"]["employees"], 11)

    def test_hardened_auth_revocation_gateway_routes_and_sqlite_indexes(self) -> None:
        # 1. Spoofable X-Employee-Id alone is now rejected with 401
        with self.assertRaises(HTTPException) as spoof_err:
            _resolve_session(x_session_token=None, authorization=None, x_employee_id="org_admin_001")
        self.assertEqual(spoof_err.exception.status_code, 401)

        # 2. Logout revokes session token immediately
        sw = switch_demo_session(SessionSwitchRequest(employee_id="employee_001"))
        ctx = _resolve_session(x_session_token=sw["session_token"], authorization=None, x_employee_id=None)
        self.assertEqual(ctx["employee_id"], "employee_001")
        logout_session(ctx=ctx)
        with self.assertRaises(HTTPException) as revoked_err:
            _resolve_session(x_session_token=sw["session_token"], authorization=None, x_employee_id=None)
        self.assertEqual(revoked_err.exception.status_code, 401)

        # 3. Demo reset blocked when LATCH_DEMO_MODE=false
        with patch.dict(os.environ, {"LATCH_DEMO_MODE": "false"}, clear=False):
            with self.assertRaises(HTTPException) as prod_err:
                reset_demo_state(ctx=ctx)
            self.assertEqual(prod_err.exception.status_code, 403)

        # 4. Tasks & Chat mutations route through LATCH Gateway and produce audit_event_id
        t_res = app_tasks_create(CreateTaskRequest(title="Verify RLS", due_date="2026-12-30"), ctx=ctx)
        self.assertIsNotNone(t_res["audit_event_id"])
        c_res = app_chat_post(PostChatMessageRequest(channel="#operations", content="Gateway check"), ctx=ctx)
        self.assertIsNotNone(c_res["audit_event_id"])

        # 5. Query-pattern SQLite indexes exist
        idx_count = self.conn.execute(
            "SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'"
        ).fetchone()[0]
        self.assertGreaterEqual(idx_count, 11)


if __name__ == "__main__":
    unittest.main()
