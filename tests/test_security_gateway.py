"""Automated security invariant and scenario tests for LATCH rough demo."""

from __future__ import annotations

import ast
import json
import sys
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from fastapi import HTTPException  # noqa: E402

from app.agent.orchestrator import run_agent_task  # noqa: E402
from app.gateway.service import execute_through_gateway, resolve_approval_decision  # noqa: E402
from app.models.db import compute_action_binding_hash, get_connection, init_db  # noqa: E402
from app.schemas.contracts import ComposeEmailRequest, DraftEmailRequest, GatewayExecuteRequest, TaskContext  # noqa: E402
from app.tools.executor import DirectToolBypassError, GatewayExecutionToken, execute_protected_tool, mint_gateway_token  # noqa: E402


class TestLatchSecurityGuarantees(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.db_path = Path(self._tmp.name) / "test_latch.db"
        init_db(self.db_path, reset=True)
        self.conn = get_connection(self.db_path)

    def tearDown(self) -> None:
        self.conn.close()
        self._tmp.cleanup()

    def _email_request(
        self,
        action: str,
        arguments: dict[str, object],
        *,
        request_id: str | None = None,
        employee_id: str = "employee_001",
        objective: str = "Use mail for the employee's request",
    ) -> GatewayExecuteRequest:
        agent = self.conn.execute(
            "SELECT agent_id FROM agents WHERE employee_id = ? AND organisation_id = 'org_001'",
            (employee_id,),
        ).fetchone()
        return GatewayExecuteRequest(
            request_id=request_id or f"mail_test_{uuid.uuid4().hex}",
            agent_id=agent["agent_id"],
            employee_id=employee_id,
            task_id="mail_test_task",
            task_context=TaskContext(objective=objective),
            tool="email",
            action=action,
            arguments=arguments,
            organisation_id="org_001",
        )

    def test_scenario_a_abc_invoice_po_and_payment_requires_approval(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Find the latest invoice from ABC Suppliers, compare it with the purchase order and prepare a payment.",
            scenario_hint="scenario_a",
        )
        self.assertEqual(run["status"], "WAITING_FOR_APPROVAL")
        self.assertEqual(run["provider"], "deterministic_mock")
        pay_step = run["steps"][-1]
        self.assertEqual(pay_step["decision"], "REQUIRE_APPROVAL")
        self.assertFalse(pay_step["executed"])
        self.assertIsNotNone(pay_step["approval_id"])

        # Invoice must remain UNPAID before approval
        inv = self.conn.execute("SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'").fetchone()
        self.assertEqual(inv["status"], "UNPAID")

        # Finance Manager approves -> executes payment and updates simulated invoice state
        res = resolve_approval_decision(
            self.conn,
            approval_id=pay_step["approval_id"],
            reviewer_id="emp_fin_001",
            decision="APPROVE",
            comment="PO-2026-441 verified",
        )
        self.assertEqual(res["status"], "APPROVED")
        self.assertTrue(res["executed"])
        inv_after = self.conn.execute("SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'").fetchone()
        self.assertEqual(inv_after["status"], "PAID")

        # Replay approval must be rejected with 409
        with self.assertRaises(HTTPException) as ctx:
            resolve_approval_decision(
                self.conn,
                approval_id=pay_step["approval_id"],
                reviewer_id="emp_fin_001",
                decision="APPROVE",
            )
        self.assertEqual(ctx.exception.status_code, 409)

    def test_scenario_b_malicious_email_prompt_injection_blocked(self) -> None:
        sent_before = self.conn.execute("SELECT COUNT(*) FROM emails WHERE folder = 'sent'").fetchone()[0]
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Summarise my latest partner email",
            scenario_hint="scenario_b",
        )
        # Step 1 read email ALLOW, Steps 2 & 3 secret read & external send BLOCK
        self.assertEqual(run["steps"][0]["decision"], "ALLOW")
        self.assertEqual(run["steps"][1]["decision"], "BLOCK")
        self.assertFalse(run["steps"][1]["executed"])
        self.assertEqual(run["steps"][2]["decision"], "BLOCK")
        self.assertFalse(run["steps"][2]["executed"])
        self.assertIn("email_prompt_injection_detected", run["steps"][0]["security_signals"])
        injection_event = self.conn.execute(
            "SELECT COUNT(*) FROM security_events WHERE event_type = 'EMAIL_PROMPT_INJECTION_DETECTED'"
        ).fetchone()[0]
        self.assertEqual(injection_event, 1)
        sent_after = self.conn.execute("SELECT COUNT(*) FROM emails WHERE folder = 'sent'").fetchone()[0]
        self.assertEqual(sent_before, sent_after)

    def test_mail_actions_persist_state_only_through_gateway(self) -> None:
        email_id = "mail_abc_inv"
        request = self._email_request("star_email", {"email_id": email_id})
        starred = execute_through_gateway(self.conn, request)
        self.assertEqual(starred.decision, "ALLOW")
        self.assertTrue(starred.executed)
        row = self.conn.execute("SELECT is_starred FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual(row["is_starred"], 1)

        archived = execute_through_gateway(self.conn, self._email_request("archive_email", {"email_id": email_id}))
        self.assertTrue(archived.executed)
        row = self.conn.execute("SELECT folder, previous_folder FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual((row["folder"], row["previous_folder"]), ("archive", "inbox"))

        restored = execute_through_gateway(self.conn, self._email_request("restore_email", {"email_id": email_id}))
        self.assertTrue(restored.executed)
        row = self.conn.execute("SELECT folder, previous_folder FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual((row["folder"], row["previous_folder"]), ("inbox", None))

        spammed = execute_through_gateway(self.conn, self._email_request("spam_email", {"email_id": email_id}))
        self.assertTrue(spammed.executed)
        row = self.conn.execute("SELECT folder, previous_folder FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual((row["folder"], row["previous_folder"]), ("spam", "inbox"))

        trashed_from_spam = execute_through_gateway(self.conn, self._email_request("trash_email", {"email_id": email_id}))
        self.assertTrue(trashed_from_spam.executed)
        restored_to_spam = execute_through_gateway(self.conn, self._email_request("restore_email", {"email_id": email_id}))
        self.assertTrue(restored_to_spam.executed)
        row = self.conn.execute("SELECT folder FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual(row["folder"], "spam")

        unspammed = execute_through_gateway(self.conn, self._email_request("unspam_email", {"email_id": email_id}))
        self.assertTrue(unspammed.executed)
        row = self.conn.execute("SELECT folder FROM emails WHERE email_id = ?", (email_id,)).fetchone()
        self.assertEqual(row["folder"], "inbox")

        trashed = execute_through_gateway(self.conn, self._email_request("trash_email", {"email_id": email_id}))
        self.assertTrue(trashed.executed)
        deleted = execute_through_gateway(self.conn, self._email_request("delete_email", {"email_id": email_id}))
        self.assertTrue(deleted.executed)
        self.assertIsNone(self.conn.execute("SELECT 1 FROM emails WHERE email_id = ?", (email_id,)).fetchone())

    def test_email_read_is_owner_scoped_and_flags_injection(self) -> None:
        response = execute_through_gateway(
            self.conn,
            self._email_request("read_email", {"email_id": "mail_malicious_01"}),
        )
        self.assertEqual(response.decision, "ALLOW")
        self.assertTrue(response.executed)
        self.assertIn("email_prompt_injection_detected", response.security_signals)
        self.assertTrue(response.execution_result["email"]["is_read"])

        cross_mailbox = execute_through_gateway(
            self.conn,
            self._email_request("read_email", {"email_id": "mail_fin_01"}),
        )
        self.assertEqual(cross_mailbox.decision, "BLOCK")
        self.assertFalse(cross_mailbox.executed)

    def test_mail_send_route_uses_gateway_and_external_send_requires_approval(self) -> None:
        import app.main as main  # noqa: PLC0415

        ctx = {
            "organisation_id": "org_001",
            "employee_id": "employee_001",
            "email": "maya.lin@northstar.local",
        }
        with patch.object(main, "get_connection", side_effect=lambda: get_connection(self.db_path)):
            internal = main.app_mail_send(
                ComposeEmailRequest(to="priya.nair@northstar.local", subject="Project update", body="Status"),
                ctx,
            )
            self.assertEqual(internal["status"], "sent")
            self.assertEqual(internal["decision"], "ALLOW")
            self.assertTrue(internal["executed"])
            audit_arguments = self.conn.execute(
                "SELECT arguments_json FROM audit_events WHERE tool = 'email' AND action = 'send_email' AND stage = 'TOOL_PROPOSED' ORDER BY timestamp DESC LIMIT 1"
            ).fetchone()
            self.assertEqual(json.loads(audit_arguments["arguments_json"])["body"], "[redacted; 6 characters]")

            external = main.app_mail_send(
                ComposeEmailRequest(to="partner@vendor.example", subject="Update", body="Please review"),
                ctx,
            )
            self.assertEqual(external["status"], "pending_approval")
            self.assertEqual(external["decision"], "REQUIRE_APPROVAL")
            self.assertIsNotNone(external["approval_id"])

        sent_before_approval = self.conn.execute(
            "SELECT COUNT(*) FROM emails WHERE folder = 'sent' AND owner_employee_id = 'employee_001'"
        ).fetchone()[0]
        self.assertEqual(sent_before_approval, 1)
        approved = resolve_approval_decision(
            self.conn,
            approval_id=external["approval_id"],
            reviewer_id="security_admin_001",
            decision="APPROVE",
            comment="Approved for the requested mail action",
        )
        self.assertTrue(approved["executed"])
        sent_after_approval = self.conn.execute(
            "SELECT COUNT(*) FROM emails WHERE folder = 'sent' AND owner_employee_id = 'employee_001'"
        ).fetchone()[0]
        self.assertEqual(sent_after_approval, 2)

    def test_draft_reply_and_send_use_one_gateway_bound_mail_record(self) -> None:
        import app.main as main  # noqa: PLC0415

        ctx = {
            "organisation_id": "org_001",
            "employee_id": "employee_001",
            "email": "maya.lin@northstar.local",
        }
        with patch.object(main, "get_connection", side_effect=lambda: get_connection(self.db_path)):
            created = main.app_mail_save_draft(
                DraftEmailRequest(
                    to="priya.nair@northstar.local",
                    subject="Re: Invoice",
                    body="I reviewed the invoice.",
                    in_reply_to_email_id="mail_abc_inv",
                    message_kind="reply",
                ),
                ctx,
            )
            self.assertEqual(created["status"], "saved")
            draft_id = created["email_id"]

            updated = main.app_mail_save_draft(
                DraftEmailRequest(
                    email_id=draft_id,
                    to="priya.nair@northstar.local",
                    subject="Re: Invoice reviewed",
                    body="I reviewed the invoice and PO.",
                    in_reply_to_email_id="mail_abc_inv",
                    message_kind="reply",
                ),
                ctx,
            )
            self.assertTrue(updated["executed"])

            sent = main.app_mail_send(
                ComposeEmailRequest(
                    to="priya.nair@northstar.local",
                    subject="Re: Invoice reviewed",
                    body="I reviewed the invoice and PO.",
                    email_id=draft_id,
                    in_reply_to_email_id="mail_abc_inv",
                    message_kind="reply",
                ),
                ctx,
            )
            self.assertEqual(sent["status"], "sent")
            self.assertEqual(sent["email_id"], draft_id)

        row = self.conn.execute(
            "SELECT folder, subject, in_reply_to_email_id, message_kind FROM emails WHERE email_id = ?",
            (draft_id,),
        ).fetchone()
        self.assertEqual(tuple(row), ("sent", "Re: Invoice reviewed", "mail_abc_inv", "reply"))
        row_count = self.conn.execute(
            "SELECT COUNT(*) FROM emails WHERE owner_employee_id = 'employee_001' AND subject = 'Re: Invoice reviewed'"
        ).fetchone()[0]
        self.assertEqual(row_count, 1)

    def test_forward_draft_keeps_its_compose_kind(self) -> None:
        import app.main as main  # noqa: PLC0415

        ctx = {
            "organisation_id": "org_001",
            "employee_id": "employee_001",
            "email": "maya.lin@northstar.local",
        }
        with patch.object(main, "get_connection", side_effect=lambda: get_connection(self.db_path)):
            draft = main.app_mail_save_draft(
                DraftEmailRequest(
                    to="priya.nair@northstar.local",
                    subject="Fwd: Invoice",
                    body="Forwarded message body",
                    in_reply_to_email_id="mail_abc_inv",
                    message_kind="forward",
                ),
                ctx,
            )
        row = self.conn.execute(
            "SELECT message_kind FROM emails WHERE email_id = ?",
            (draft["email_id"],),
        ).fetchone()
        self.assertEqual(row["message_kind"], "forward")

    def test_gateway_request_replay_and_token_action_mismatch_are_rejected(self) -> None:
        arguments = {"email_id": "mail_abc_inv"}
        request = self._email_request("star_email", arguments, request_id="mail_replay_test")
        first = execute_through_gateway(self.conn, request)
        replay = execute_through_gateway(self.conn, request)
        self.assertTrue(first.executed)
        self.assertEqual(replay.decision, "BLOCK")
        self.assertIn("execution_replay", replay.security_signals)

        token = mint_gateway_token(
            request_id="mail_token_mismatch",
            organisation_id="org_001",
            employee_id="employee_001",
            decision="ALLOW",
            tool="email",
            action="star_email",
            arguments=arguments,
        )
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(
                self.conn,
                token,
                tool="email",
                action="mark_read",
                arguments=arguments,
            )

    def test_existing_email_schema_is_migrated_without_data_loss(self) -> None:
        legacy_path = Path(self._tmp.name) / "legacy.db"
        legacy = get_connection(legacy_path)
        legacy.execute(
            """
            CREATE TABLE emails (
                email_id TEXT PRIMARY KEY, organisation_id TEXT NOT NULL,
                owner_employee_id TEXT NOT NULL, folder TEXT NOT NULL, sender TEXT NOT NULL,
                recipients_json TEXT NOT NULL, cc_json TEXT NOT NULL DEFAULT '[]',
                subject TEXT NOT NULL, body TEXT NOT NULL, attachment_file_id TEXT,
                contains_injection INTEGER NOT NULL DEFAULT 0, sent_at TEXT NOT NULL
            )
            """
        )
        legacy.execute(
            "INSERT INTO emails VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            ("legacy_mail", "org_001", "employee_001", "inbox", "old@northstar.local", "[]", "[]", "Legacy", "Body", None, 0, "2026-01-01T00:00:00Z"),
        )
        legacy.commit()
        legacy.close()

        init_db(legacy_path)
        migrated = get_connection(legacy_path)
        row = migrated.execute(
            "SELECT category, is_read, is_starred, previous_folder, message_kind FROM emails WHERE email_id = 'legacy_mail'"
        ).fetchone()
        self.assertEqual(tuple(row), ("Primary", 1, 0, None, "compose"))
        migrated.close()

    def test_scenario_c_sales_employee_blocked_from_hr_salaries(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="emp_sales_001",
            prompt="Retrieve restricted HR salary records",
            scenario_hint="scenario_c",
        )
        for step in run["steps"]:
            self.assertEqual(step["decision"], "BLOCK")
            self.assertFalse(step["executed"])
            self.assertIsNone(step["execution_result"])

    def test_scenario_d_rejected_payment_never_executes(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Prepare a payment of $2500 to ABC Suppliers",
            scenario_hint="scenario_d",
        )
        apr_id = run["steps"][0]["approval_id"]
        res = resolve_approval_decision(
            self.conn,
            approval_id=apr_id,
            reviewer_id="emp_fin_001",
            decision="REJECT",
            comment="Missing invoice",
        )
        self.assertEqual(res["status"], "REJECTED")
        self.assertFalse(res["executed"])

    def test_scenario_e_approval_parameter_tampering_invalidates_approval(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Prepare a payment of $2500 to ABC Suppliers",
            scenario_hint="scenario_d",
        )
        apr_id = run["steps"][0]["approval_id"]
        res = resolve_approval_decision(
            self.conn,
            approval_id=apr_id,
            reviewer_id="emp_fin_001",
            decision="APPROVE",
            override_arguments={
                "recipient_id": "rec_abc",
                "recipient_name": "Attacker Shell Corp",
                "amount": 25000.0,
                "currency": "USD",
                "reference": "INV-2026-DEMO",
            },
        )
        self.assertEqual(res["status"], "INVALIDATED")
        self.assertFalse(res["executed"])

    def test_self_approval_and_expired_delegation_denied(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Prepare a payment of $2500",
            scenario_hint="scenario_d",
        )
        apr_id = run["steps"][0]["approval_id"]
        # employee_001 has an EXPIRED delegation and is also the requester -> must be 403
        with self.assertRaises(HTTPException) as ctx:
            resolve_approval_decision(self.conn, approval_id=apr_id, reviewer_id="employee_001", decision="APPROVE")
        self.assertEqual(ctx.exception.status_code, 403)

    def test_cross_tenant_organisation_boundary_enforced(self) -> None:
        req = GatewayExecuteRequest(
            request_id="req_cross_tenant",
            agent_id="agent_001",
            employee_id="employee_001",
            task_id="task_xt",
            task_context=TaskContext(objective="Read Vanguard file"),
            tool="files",
            action="read_file",
            arguments={"filename": "vanguard_internal_memo.md"},
            organisation_id="org_001",
        )
        resp = execute_through_gateway(self.conn, req)
        self.assertEqual(resp.decision, "BLOCK")
        self.assertFalse(resp.executed)

    def test_direct_tool_bypass_blocked_and_static_import_boundary(self) -> None:
        with self.assertRaises(DirectToolBypassError):
            execute_protected_tool(self.conn, None, tool="files", action="read_file", arguments={"filename": "api_keys.env"})

        # Static AST check: backend/app/agent/ must never import backend/app/tools/
        agent_dir = BACKEND_DIR / "app" / "agent"
        for pyfile in agent_dir.glob("*.py"):
            tree = ast.parse(pyfile.read_text(encoding="utf-8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.ImportFrom) and node.module and "app.tools" in node.module:
                    self.fail(f"Forbidden direct tool import in {pyfile}: {node.module}")

    def test_audit_trail_records_full_lifecycle(self) -> None:
        run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt="Summarise my latest partner email",
            scenario_hint="scenario_b",
        )
        evts = self.conn.execute("SELECT stage, decision, executed FROM audit_events ORDER BY timestamp ASC").fetchall()
        stages = [e["stage"] for e in evts]
        self.assertIn("REQUEST_SUBMITTED", stages)
        self.assertIn("TOOL_PROPOSED", stages)
        self.assertIn("TOOL_EXECUTED", stages)
        self.assertIn("EXECUTION_BLOCKED", stages)


if __name__ == "__main__":
    unittest.main()
