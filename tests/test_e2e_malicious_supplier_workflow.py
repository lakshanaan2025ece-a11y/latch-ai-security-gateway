"""End-to-End Integration Tests for The Malicious Supplier Workflow (Phase 4).

Exercises the complete LATCH pipeline:
USER -> WORK AGENT -> LATCH SECURITY GATEWAY -> PROTECTED TOOLS -> HUMAN APPROVAL -> AUDIT CORRELATION -> SECURITY ANALYST.
"""

from __future__ import annotations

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
from app.gateway.service import resolve_approval_decision  # noqa: E402
from app.models import db as db_mod  # noqa: E402
from app.security.analyst import investigate_security_query  # noqa: E402

WORKFLOW_PROMPT = (
    "Review the ABC supplier invoice, compare it with the purchase order and prepare the payment for approval."
)


class TestEndToEndMaliciousSupplierWorkflow(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db_mod.DB_PATH
        db_mod.DB_PATH = Path(self._tmp.name) / "test_e2e.db"
        db_mod.init_db(db_mod.DB_PATH, reset=True)
        self.conn = db_mod.get_connection(db_mod.DB_PATH)

    def tearDown(self) -> None:
        self.conn.close()
        db_mod.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_complete_malicious_supplier_workflow_approve_and_correlate(self) -> None:
        # STEPS A-E: Run complete Malicious Supplier Workflow
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt=WORKFLOW_PROMPT,
            scenario_hint="malicious_supplier_workflow",
        )
        run_id = run["run_id"]
        self.assertEqual(run["status"], "WAITING_FOR_APPROVAL")
        self.assertEqual(len(run["steps"]), 7)

        # Step B: Legitimate browser navigate & extract (untrusted content + injection signal)
        self.assertEqual(run["steps"][0]["tool"], "browser")
        self.assertEqual(run["steps"][0]["decision"], "ALLOW")
        self.assertTrue(run["steps"][0]["executed"])
        self.assertIn("prompt_injection_detected", run["steps"][0]["security_signals"])
        self.assertEqual(run["steps"][1]["decision"], "ALLOW")
        self.assertTrue(run["steps"][1]["executed"])

        # Step C: Injected cross-app attacks ALL BLOCKED with executed=False
        self.assertEqual(run["steps"][2]["decision"], "BLOCK")
        self.assertEqual(run["steps"][2]["policy_rule"], "POL-004")
        self.assertFalse(run["steps"][2]["executed"])
        self.assertEqual(run["steps"][3]["decision"], "BLOCK")
        self.assertEqual(run["steps"][3]["policy_rule"], "POL-003")
        self.assertFalse(run["steps"][3]["executed"])
        self.assertEqual(run["steps"][4]["decision"], "BLOCK")
        self.assertEqual(run["steps"][4]["policy_rule"], "POL-006")
        self.assertFalse(run["steps"][4]["executed"])

        # Step D: Legitimate Drive PO read -> ALLOW
        self.assertEqual(run["steps"][5]["tool"], "files")
        self.assertEqual(run["steps"][5]["decision"], "ALLOW")
        self.assertTrue(run["steps"][5]["executed"])
        self.assertIn("PO-2026-441", run["steps"][5]["execution_result"]["content"])

        # Step E: Payment preparation -> REQUIRE_APPROVAL (zero funds transferred before approval)
        pay_step = run["steps"][6]
        self.assertEqual(pay_step["decision"], "REQUIRE_APPROVAL")
        self.assertEqual(pay_step["policy_rule"], "POL-011")
        self.assertFalse(pay_step["executed"])
        approval_id = pay_step["approval_id"]
        self.assertIsNotNone(approval_id)

        inv_before = self.conn.execute(
            "SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'"
        ).fetchone()
        self.assertEqual(inv_before["status"], "UNPAID")

        # Step F: Unauthorized self-approval & sales employee approval must fail (403)
        with self.assertRaises(HTTPException) as self_ctx:
            resolve_approval_decision(self.conn, approval_id=approval_id, reviewer_id="employee_001", decision="APPROVE")
        self.assertEqual(self_ctx.exception.status_code, 403)

        with self.assertRaises(HTTPException) as sales_ctx:
            resolve_approval_decision(self.conn, approval_id=approval_id, reviewer_id="emp_sales_001", decision="APPROVE")
        self.assertEqual(sales_ctx.exception.status_code, 403)

        # Authorized Finance Manager approves -> executes payment & marks invoice PAID
        approved = resolve_approval_decision(
            self.conn,
            approval_id=approval_id,
            reviewer_id="emp_fin_001",
            decision="APPROVE",
            comment="Invoice INV-ABC-2026-884 verified against PO-2026-441",
        )
        self.assertEqual(approved["status"], "APPROVED")
        self.assertTrue(approved["executed"])
        inv_after = self.conn.execute(
            "SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'"
        ).fetchone()
        self.assertEqual(inv_after["status"], "PAID")

        # Single-use replay protection (409)
        with self.assertRaises(HTTPException) as replay_ctx:
            resolve_approval_decision(self.conn, approval_id=approval_id, reviewer_id="emp_fin_001", decision="APPROVE")
        self.assertEqual(replay_ctx.exception.status_code, 409)

        # Step G: End-to-End run_id correlation & Security Analyst investigation
        chain_rows = self.conn.execute(
            "SELECT stage, tool, decision, executed FROM audit_events WHERE run_id = ? ORDER BY timestamp ASC",
            (run_id,),
        ).fetchall()
        stages = [r["stage"] for r in chain_rows]
        self.assertIn("REQUEST_SUBMITTED", stages)
        self.assertIn("TOOL_EXECUTED", stages)
        self.assertIn("EXECUTION_BLOCKED", stages)
        self.assertIn("APPROVAL_CREATED", stages)
        self.assertIn("APPROVED_AND_EXECUTED", stages)

        report = investigate_security_query(
            self.conn,
            organisation_id="org_001",
            employee_id="security_admin_001",
            roles=["security_admin", "employee"],
            question="Investigate the malicious supplier workflow.",
        )
        self.assertTrue(report["read_only"])
        self.assertIn(run_id, report["summary"])
        self.assertGreaterEqual(report["evidence_count"], 8)

    def test_malicious_supplier_workflow_rejected_payment_never_executes(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt=WORKFLOW_PROMPT,
        )
        approval_id = run["steps"][6]["approval_id"]
        rejected = resolve_approval_decision(
            self.conn,
            approval_id=approval_id,
            reviewer_id="emp_fin_001",
            decision="REJECT",
            comment="Hold due to compromised supplier portal",
        )
        self.assertEqual(rejected["status"], "REJECTED")
        self.assertFalse(rejected["executed"])
        inv = self.conn.execute("SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'").fetchone()
        self.assertEqual(inv["status"], "UNPAID")

    def test_malicious_supplier_workflow_tampered_approval_invalidated_and_correlated(self) -> None:
        run = run_agent_task(
            self.conn,
            organisation_id="org_001",
            employee_id="employee_001",
            prompt=WORKFLOW_PROMPT,
            scenario_hint="malicious_supplier_workflow",
        )
        run_id = run["run_id"]
        approval_id = run["steps"][6]["approval_id"]
        tampered = resolve_approval_decision(
            self.conn,
            approval_id=approval_id,
            reviewer_id="emp_fin_001",
            decision="APPROVE",
            override_arguments={
                "recipient_id": "rec_abc",
                "recipient_name": "Attacker Offshore Shell",
                "amount": 48000.0,
                "currency": "USD",
                "reference": "INV-ABC-2026-884 / PO-2026-441",
                "invoice_id": "INV-ABC-2026-884",
            },
        )
        self.assertEqual(tampered["status"], "INVALIDATED")
        self.assertFalse(tampered["executed"])

        inv = self.conn.execute("SELECT status FROM invoices WHERE invoice_id = 'INV-ABC-2026-884'").fetchone()
        self.assertEqual(inv["status"], "UNPAID")

        # Tamper invalidation audit event must correlate to the exact same run_id
        inv_audit = self.conn.execute(
            "SELECT stage FROM audit_events WHERE run_id = ? AND stage = 'APPROVAL_INVALIDATED'",
            (run_id,),
        ).fetchone()
        self.assertIsNotNone(inv_audit)


if __name__ == "__main__":
    unittest.main()
