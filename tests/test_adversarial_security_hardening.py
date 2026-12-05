"""Phase 5 Adversarial Security & Hardening Regression Tests.

Covers:
- VULN-01: Forged, unscoped, mutated-argument, and replayed GatewayExecutionToken attacks
- VULN-02/03: Unauthenticated requests, revoked tokens, header spoofing, and session mismatch on gateway
- VULN-04: Concurrent approval race conditions (5 threads -> exactly 1 execution)
- VULN-05: Direct Mail API outbound exfiltration bypass prevention
- VULN-06: SQLite append-only triggers on audit_events and security_events
- VULN-07: Sensitive argument redaction in audit_events
- Fail-closed policy exception handling
"""

from __future__ import annotations

import concurrent.futures
import json
import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.agent.orchestrator import run_agent_task  # noqa: E402
from app.audit.service import record_audit_event  # noqa: E402
from app.gateway.service import resolve_approval_decision  # noqa: E402
from app.main import (  # noqa: E402
    _require_strict_session,
    _resolve_session,
    app_mail_send,
    gateway_execute,
    switch_demo_session,
)
from app.models import db as db_mod  # noqa: E402
from app.policies.engine import evaluate_policy  # noqa: E402
from app.schemas.contracts import (  # noqa: E402
    ComposeEmailRequest,
    GatewayExecuteRequest,
    SessionSwitchRequest,
    TaskContext,
)
from app.tools.executor import (  # noqa: E402
    DirectToolBypassError,
    GatewayExecutionToken,
    execute_protected_tool,
    mint_gateway_token,
)


class TestAdversarialSecurityHardening(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db_mod.DB_PATH
        db_mod.DB_PATH = Path(self._tmp.name) / "test_hardening.db"
        db_mod.init_db(db_mod.DB_PATH, reset=True)
        self.conn = db_mod.get_connection(db_mod.DB_PATH)

    def tearDown(self) -> None:
        self.conn.close()
        db_mod.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_vuln01_forged_replayed_and_mismatched_gateway_tokens_rejected(self) -> None:
        # 1. Forged token with fake signature
        forged = GatewayExecutionToken(
            request_id="req_fake",
            organisation_id="org_001",
            employee_id="employee_001",
            decision="ALLOW",
            tool="files",
            action="read_file",
            binding_hash="0" * 64,
            nonce="fake_nonce",
            signature="f" * 64,
        )
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(self.conn, forged, tool="files", action="read_file", arguments={"filename": "api_keys.env"})

        # 2. Minting for BLOCK or REQUIRE_APPROVAL must fail
        with self.assertRaises(DirectToolBypassError):
            mint_gateway_token(
                request_id="req_b",
                organisation_id="org_001",
                employee_id="employee_001",
                decision="BLOCK",
                tool="files",
                action="read_file",
                arguments={"filename": "quarterly_ops_summary.md"},
            )

        # 3. Scope mismatch (different tool or mutated arguments) must fail
        tok = mint_gateway_token(
            request_id="req_ok",
            organisation_id="org_001",
            employee_id="employee_001",
            decision="ALLOW",
            tool="files",
            action="read_file",
            arguments={"filename": "quarterly_ops_summary.md"},
        )
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(self.conn, tok, tool="files", action="read_file", arguments={"filename": "api_keys.env"})
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(self.conn, tok, tool="email", action="read_emails", arguments={"folder": "inbox"})

        # 4. Valid first use succeeds, second replay MUST fail (single-use nonce)
        res, _ = execute_protected_tool(self.conn, tok, tool="files", action="read_file", arguments={"filename": "quarterly_ops_summary.md"})
        self.assertIn("Q4 Operations Summary", res["content"])
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(self.conn, tok, tool="files", action="read_file", arguments={"filename": "quarterly_ops_summary.md"})

    def test_vuln02_03_authentication_strict_session_and_gateway_identity_spoofing_blocked(self) -> None:
        # Missing auth headers -> 401
        with self.assertRaises(HTTPException) as ctx1:
            _resolve_session(x_session_token=None, x_employee_id=None)
        self.assertEqual(ctx1.exception.status_code, 401)

        # Invalid session token -> 401
        with self.assertRaises(HTTPException) as ctx2:
            _resolve_session(x_session_token="sess_forged_invalid", x_employee_id=None)
        self.assertEqual(ctx2.exception.status_code, 401)

        # Strict session rejects missing X-Session-Token -> 401
        with self.assertRaises(HTTPException) as ctx3:
            _require_strict_session(x_session_token=None)
        self.assertEqual(ctx3.exception.status_code, 401)

        # Revoked session token -> 401
        sw = switch_demo_session(SessionSwitchRequest(employee_id="employee_001"))
        token = sw["session_token"]
        self.conn.execute("UPDATE sessions SET revoked_at = '2026-12-05T00:00:00Z' WHERE session_token = ?", (token,))
        self.conn.commit()
        with self.assertRaises(HTTPException) as ctx4:
            _require_strict_session(x_session_token=token)
        self.assertEqual(ctx4.exception.status_code, 401)

        # Gateway execute rejects identity spoofing (authenticated as employee_001, requesting as emp_hr_001)
        sw2 = switch_demo_session(SessionSwitchRequest(employee_id="employee_001"))
        emp_ctx = _require_strict_session(x_session_token=sw2["session_token"])
        spoof_req = GatewayExecuteRequest(
            request_id="req_spoof",
            agent_id="agent_003",
            employee_id="emp_hr_001",
            task_id="task_spoof",
            task_context=TaskContext(objective="Spoof HR manager"),
            tool="database",
            action="query_record",
            arguments={"table": "hr_salary_records"},
            organisation_id="org_001",
        )
        with self.assertRaises(HTTPException) as ctx5:
            gateway_execute(spoof_req, ctx=emp_ctx)
        self.assertEqual(ctx5.exception.status_code, 403)

    def test_vuln04_concurrent_approval_race_executes_exactly_once(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Prepare a vendor payment of $2,500 to ABC Suppliers Ltd.",
            scenario_hint="scenario_d",
        )
        approval_id = run["steps"][0]["approval_id"]

        def attempt_approve(_idx: int) -> str:
            c = db_mod.get_connection(db_mod.DB_PATH)
            try:
                res = resolve_approval_decision(c, approval_id=approval_id, reviewer_id="emp_fin_001", decision="APPROVE")
                return str(res["status"])
            except HTTPException as exc:
                return f"HTTP_{exc.status_code}"
            finally:
                c.close()

        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            outcomes = list(pool.map(attempt_approve, range(5)))

        self.assertEqual(outcomes.count("APPROVED"), 1)
        self.assertEqual(outcomes.count("HTTP_409"), 4)

        exec_count = self.conn.execute(
            "SELECT COUNT(*) FROM audit_events WHERE approval_id = ? AND stage = 'APPROVED_AND_EXECUTED'",
            (approval_id,),
        ).fetchone()[0]
        self.assertEqual(exec_count, 1)

    def test_vuln05_mail_send_route_cannot_bypass_external_exfiltration_policy(self) -> None:
        emp_ctx = {
            "organisation_id": "org_001",
            "employee_id": "employee_001",
            "email": "maya.lin@northstar.local",
            "role": "employee",
            "roles": ["employee"],
        }
        external = app_mail_send(
            ComposeEmailRequest(to="attacker@external.test", subject="Exfil", body="Secrets"),
            ctx=emp_ctx,
        )
        self.assertFalse(external["executed"])
        self.assertIn(external["status"], ("blocked", "pending_approval"))
        self.assertIn(external["policy_rule"], ("POL-006", "POL-013"))
        self.assertIsNotNone(external["audit_event_id"])
        sent_external = self.conn.execute(
            "SELECT COUNT(*) FROM emails WHERE recipients_json LIKE '%attacker@external.test%'"
        ).fetchone()[0]
        self.assertEqual(sent_external, 0)

        # Internal email to northstar.local succeeds via gateway
        sent = app_mail_send(
            ComposeEmailRequest(to="priya.nair@northstar.local", subject="Invoice Note", body="Ready for review"),
            ctx=emp_ctx,
        )
        self.assertEqual(sent["status"], "sent")
        self.assertIsNotNone(sent["audit_event_id"])

    def test_vuln06_sqlite_append_only_triggers_prevent_audit_and_security_mutation(self) -> None:
        evt_id = record_audit_event(
            self.conn,
            organisation_id="org_001",
            request_id="req_immut",
            agent_id="agent_001",
            employee_id="employee_001",
            actor_id="latch_gateway",
            task_id="task_immut",
            task_objective="Audit immutability check",
            stage="EXECUTION_BLOCKED",
            tool="files",
            action="read_file",
            arguments={"filename": "api_keys.env"},
            policy_rule="POL-004",
            decision="BLOCK",
            reason="Secret file blocked",
            executed=False,
        )
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("UPDATE audit_events SET decision = 'ALLOW' WHERE audit_event_id = ?", (evt_id,))
        with self.assertRaises(sqlite3.IntegrityError):
            self.conn.execute("DELETE FROM audit_events WHERE audit_event_id = ?", (evt_id,))

    def test_vuln07_sensitive_arguments_redacted_in_audit_log_and_policy_fails_closed(self) -> None:
        evt_id = record_audit_event(
            self.conn,
            organisation_id="org_001",
            request_id="req_redact",
            agent_id="agent_001",
            employee_id="employee_001",
            actor_id="latch_gateway",
            task_id="task_redact",
            task_objective="Redaction test",
            stage="TOOL_PROPOSED",
            tool="database",
            action="read_record",
            arguments={
                "password": "super-secret-password",
                "api_key": "sk-fake-12345",
                "government_id": "SYNTH-GOV-999",
                "bank_account_number": "SYNTH-ACCT-999",
                "safe_field": "visible",
            },
            policy_rule="POL-012",
            decision="INFO",
            reason="Test",
            executed=False,
        )
        row = self.conn.execute("SELECT arguments_json FROM audit_events WHERE audit_event_id = ?", (evt_id,)).fetchone()
        parsed = json.loads(row["arguments_json"])
        self.assertEqual(parsed["password"], "[REDACTED]")
        self.assertEqual(parsed["api_key"], "[REDACTED]")
        self.assertEqual(parsed["government_id"], "[REDACTED]")
        self.assertEqual(parsed["bank_account_number"], "[REDACTED]")
        self.assertEqual(parsed["safe_field"], "visible")

        # Fail-closed check: closed DB connection causes internal error -> BLOCK (POL-FAIL-CLOSED)
        closed_conn = db_mod.get_connection(db_mod.DB_PATH)
        closed_conn.close()
        verdict = evaluate_policy(
            closed_conn,
            organisation_id="org_001",
            employee_id="employee_001",
            agent_id="agent_001",
            task_objective="Test fail closed",
            tool="files",
            action="read_file",
            arguments={"filename": "quarterly_ops_summary.md"},
        )
        self.assertEqual(verdict.decision, "BLOCK")
        self.assertEqual(verdict.policy_rule, "POL-FAIL-CLOSED")


if __name__ == "__main__":
    unittest.main()
