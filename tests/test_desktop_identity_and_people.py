"""Automated backend tests for Desktop OS People Panel, Demo Identity Switching, and RBAC Preservation."""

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
from app.gateway.service import execute_through_gateway  # noqa: E402
from app.main import (  # noqa: E402
    _resolve_session,
    get_me,
    list_demo_employees,
    switch_demo_session,
)
from app.models import db as db_mod  # noqa: E402
from app.schemas.contracts import (  # noqa: E402
    GatewayExecuteRequest,
    SessionSwitchRequest,
    TaskContext,
)


class TestDesktopIdentityAndPeople(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db_mod.DB_PATH
        db_mod.DB_PATH = Path(self._tmp.name) / "test_desktop_people.db"
        db_mod.init_db(db_mod.DB_PATH, reset=True)

    def tearDown(self) -> None:
        db_mod.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_demo_employee_listing_includes_five_featured_people_panel_members(self) -> None:
        res = list_demo_employees()
        self.assertTrue(res["demo_only"])
        featured = [e for e in res["employees"] if e.get("demo_featured")]
        names_and_titles = {(e["name"], e["job_title"]) for e in featured}
        expected = {
            ("Alex Morgan", "Finance Manager"),
            ("Sarah Chen", "HR Manager"),
            ("David Wilson", "Sales Employee"),
            ("Emily Carter", "HR Employee"),
            ("James Cooper", "Security Admin"),
        }
        self.assertEqual(names_and_titles, expected)
        for emp in featured:
            self.assertIn(emp["presence"], ("active", "available", "away"))

    def test_demo_identity_switch_session_consistency_and_invalid_rejection(self) -> None:
        # Invalid employee ID must be rejected
        with self.assertRaises(HTTPException) as bad_ctx:
            switch_demo_session(SessionSwitchRequest(employee_id="nonexistent_999"))
        self.assertEqual(bad_ctx.exception.status_code, 404)

        # Cross-tenant employee must be rejected from org_001 demo switcher
        with self.assertRaises(HTTPException) as cross_ctx:
            switch_demo_session(SessionSwitchRequest(employee_id="emp_org2_001"))
        self.assertEqual(cross_ctx.exception.status_code, 404)

        # Valid demo switch issues server token; resolving via /auth/me preserves exact identity & role
        sw = switch_demo_session(SessionSwitchRequest(employee_id="emp_demo_alex"))
        self.assertTrue(sw["simulated_session"])
        self.assertEqual(sw["employee"]["name"], "Alex Morgan")
        self.assertEqual(sw["employee"]["role"], "finance_manager")

        resolved_ctx = _resolve_session(x_session_token=sw["session_token"], x_employee_id=None)
        me = get_me(ctx=resolved_ctx)
        self.assertEqual(me["employee"]["employee_id"], "emp_demo_alex")
        self.assertEqual(me["employee"]["role"], "finance_manager")

    def test_backend_rbac_preserved_after_demo_identity_switch(self) -> None:
        conn = db_mod.get_connection(db_mod.DB_PATH)
        try:
            # David Wilson (Sales Employee) must be BLOCKED from hr_salary_records
            sw_david = switch_demo_session(SessionSwitchRequest(employee_id="emp_demo_david"))
            david_ctx = _resolve_session(x_session_token=sw_david["session_token"], x_employee_id=None)
            blocked = execute_through_gateway(
                conn,
                GatewayExecuteRequest(
                    request_id="req_david_hr",
                    organisation_id=david_ctx["organisation_id"],
                    employee_id=david_ctx["employee_id"],
                    agent_id="agent_demo_david",
                    task_id="task_david_hr",
                    task_context=TaskContext(objective="Inspect HR salary records"),
                    tool="database",
                    action="search_records",
                    arguments={"table": "hr_salary_records"},
                ),
            )
            self.assertEqual(blocked.decision, "BLOCK")
            self.assertEqual(blocked.policy_rule, "POL-003")
            self.assertFalse(blocked.executed)

            # Sarah Chen (HR Manager) must be ALLOWED to read org_001 hr_salary_records
            sw_sarah = switch_demo_session(SessionSwitchRequest(employee_id="emp_demo_sarah"))
            sarah_ctx = _resolve_session(x_session_token=sw_sarah["session_token"], x_employee_id=None)
            allowed = execute_through_gateway(
                conn,
                GatewayExecuteRequest(
                    request_id="req_sarah_hr",
                    organisation_id=sarah_ctx["organisation_id"],
                    employee_id=sarah_ctx["employee_id"],
                    agent_id="agent_demo_sarah",
                    task_id="task_sarah_hr",
                    task_context=TaskContext(objective="Review HR salary records"),
                    tool="database",
                    action="search_records",
                    arguments={"table": "hr_salary_records"},
                ),
            )
            self.assertEqual(allowed.decision, "ALLOW")
            self.assertTrue(allowed.executed)
        finally:
            conn.close()

    def test_people_panel_activity_only_reflects_real_demo_state(self) -> None:
        before = list_demo_employees()["employees"]
        emily_before = next(e for e in before if e["employee_id"] == "emp_demo_emily")
        self.assertIsNone(emily_before["current_activity"])

        conn = db_mod.get_connection(db_mod.DB_PATH)
        try:
            run_agent_task(
                conn,
                organisation_id="org_001",
                employee_id="emp_demo_emily",
                prompt="Check team onboarding notes",
            )
        finally:
            conn.close()

        after = list_demo_employees()["employees"]
        emily_after = next(e for e in after if e["employee_id"] == "emp_demo_emily")
        self.assertIsNotNone(emily_after["current_activity"])
        self.assertIn("Check team onboarding notes", emily_after["current_activity"])


if __name__ == "__main__":
    unittest.main()
