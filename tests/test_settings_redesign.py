"""Phase 6 backend tests for the redesigned OS Settings application.

Covers:
- Personal, System, and Agent settings persistence across fresh SQLite connections.
- Cross-user preference isolation (employee_001 vs emp_fin_001).
- Cross-tenant isolation (org_001 vs org_002).
- Strict schema validation (extra="forbid" blocks mass-assignment of role / organisation_id).
- Server-side RBAC enforcement on Security (security_admin/org_admin) and Organisation (org_admin only).
- Audit trail logging on privileged Settings mutations (SETTINGS_UPDATED).
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

from fastapi import HTTPException
from pydantic import ValidationError

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import (  # noqa: E402
    get_settings,
    update_agent_settings,
    update_organization_settings,
    update_personal_settings,
    update_security_settings,
    update_system_settings,
)
from app.models import db as db_mod  # noqa: E402
from app.schemas.contracts import (  # noqa: E402
    AgentSettingsUpdate,
    OrganizationSettingsUpdate,
    PersonalSettingsUpdate,
    SecuritySettingsUpdate,
    SystemSettingsUpdate,
)


def _ctx(
    employee_id: str,
    organisation_id: str = "org_001",
    role: str = "employee",
    name: str = "Maya Lin",
    email: str = "maya.lin@northstar-meridian.test",
    department: str = "Operations",
    job_title: str = "Operations Specialist",
) -> dict:
    return {
        "organisation_id": organisation_id,
        "organisation_name": "Northstar Meridian Technologies",
        "employee_id": employee_id,
        "name": name,
        "email": email,
        "department": department,
        "job_title": job_title,
        "role": role,
        "roles": [role],
        "is_reviewer": role in {"finance_manager", "security_admin", "org_admin"},
    }


class TestSettingsRedesign(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self._orig_db = db_mod.DB_PATH
        db_mod.DB_PATH = Path(self._tmp.name) / "test_settings_redesign.db"
        db_mod.init_db(db_mod.DB_PATH, reset=True)

    def tearDown(self) -> None:
        db_mod.DB_PATH = self._orig_db
        self._tmp.cleanup()

    def test_personal_system_and_agent_settings_persist_across_connections(self) -> None:
        emp_ctx = _ctx("employee_001")

        res_personal = update_personal_settings(
            PersonalSettingsUpdate(
                display_name="Maya L.",
                theme="light",
                accent_color="indigo",
                density="compact",
                notifications_enabled=True,
                notify_security_alerts=True,
                notify_approvals=False,
                notify_work_agent=True,
                notify_system=False,
                language="en-GB",
                date_format="DD/MM/YYYY",
                time_format="12h",
                timezone="Asia/Kolkata",
            ),
            ctx=emp_ctx,
        )
        self.assertTrue(res_personal["saved"])

        res_system = update_system_settings(
            SystemSettingsUpdate(
                show_desktop_icons=False,
                show_taskbar_clock=False,
            ),
            ctx=emp_ctx,
        )
        self.assertTrue(res_system["saved"])
        self.assertFalse(res_system["system"]["show_desktop_icons"])
        self.assertFalse(res_system["system"]["show_taskbar_clock"])

        res_agent = update_agent_settings(
            AgentSettingsUpdate(
                name="Northstar Ops Copilot",
                status="paused",
                description="Focused operations assistant.",
                response_verbosity="detailed",
                require_confirmation_hints=False,
            ),
            ctx=emp_ctx,
        )
        self.assertTrue(res_agent["saved"])
        self.assertEqual(res_agent["status"], "paused")

        # Reload via fresh SQLite connection inside get_settings
        loaded = get_settings(ctx=emp_ctx)
        self.assertEqual(loaded["personal"]["theme"], "light")
        self.assertEqual(loaded["personal"]["accent_color"], "indigo")
        self.assertEqual(loaded["personal"]["density"], "compact")
        self.assertFalse(loaded["personal"]["notify_approvals"])
        self.assertEqual(loaded["personal"]["language"], "en-GB")
        self.assertEqual(loaded["personal"]["timezone"], "Asia/Kolkata")

        self.assertFalse(loaded["system"]["show_desktop_icons"])
        self.assertFalse(loaded["system"]["show_taskbar_clock"])

        self.assertEqual(loaded["agent"]["name"], "Northstar Ops Copilot")
        self.assertEqual(loaded["agent"]["status"], "paused")
        self.assertEqual(loaded["agent"]["response_verbosity"], "detailed")
        self.assertFalse(loaded["agent"]["require_confirmation_hints"])
        self.assertIn("about", loaded)
        self.assertIn("version", loaded["about"])

    def test_cross_user_preference_isolation(self) -> None:
        maya_ctx = _ctx("employee_001")
        fin_ctx = _ctx(
            "emp_fin_001",
            role="finance_manager",
            name="Priya Nair",
            email="priya.nair@northstar-meridian.test",
            department="Finance",
        )

        update_personal_settings(
            PersonalSettingsUpdate(theme="light", accent_color="emerald", density="compact"),
            ctx=maya_ctx,
        )
        update_system_settings(
            SystemSettingsUpdate(show_desktop_icons=False, show_taskbar_clock=False),
            ctx=maya_ctx,
        )

        # Priya Nair must keep her own independent defaults
        fin_settings = get_settings(ctx=fin_ctx)
        self.assertEqual(fin_settings["personal"]["theme"], "dark-navy")
        self.assertEqual(fin_settings["personal"]["accent_color"], "blue")
        self.assertEqual(fin_settings["personal"]["density"], "comfortable")
        self.assertTrue(fin_settings["system"]["show_desktop_icons"])
        self.assertTrue(fin_settings["system"]["show_taskbar_clock"])

    def test_cross_tenant_isolation_for_organisation_and_security_settings(self) -> None:
        org1_admin = _ctx("emp_org_001", organisation_id="org_001", role="org_admin", name="Elena Rostova")
        org2_emp = _ctx("emp_beta_001", organisation_id="org_002", role="employee", name="Beta User")

        update_security_settings(SecuritySettingsUpdate(approval_threshold_usd=1850.0), ctx=org1_admin)
        update_organization_settings(OrganizationSettingsUpdate(name="Northstar Meridian Holdings"), ctx=org1_admin)

        org1_view = get_settings(ctx=org1_admin)
        self.assertEqual(org1_view["organization"]["name"], "Northstar Meridian Holdings")
        self.assertEqual(org1_view["security"]["approval_threshold_usd"], 1850.0)
        self.assertTrue(org1_view["organization"]["can_manage_organization"])

        # Tenant org_002 must remain completely unaffected
        org2_view = get_settings(ctx=org2_emp)
        self.assertEqual(org2_view["organization"]["organisation_id"], "org_002")
        self.assertNotEqual(org2_view["organization"]["name"], "Northstar Meridian Holdings")
        self.assertNotEqual(org2_view["security"]["approval_threshold_usd"], 1850.0)
        self.assertFalse(org2_view["organization"]["can_manage_organization"])

    def test_strict_schema_rejects_mass_assignment_and_unexpected_fields(self) -> None:
        with self.assertRaises(ValidationError):
            PersonalSettingsUpdate(theme="light", role="org_admin")  # type: ignore[call-arg]

        with self.assertRaises(ValidationError):
            PersonalSettingsUpdate(organisation_id="org_002")  # type: ignore[call-arg]

        with self.assertRaises(ValidationError):
            SystemSettingsUpdate(show_desktop_icons=False, is_admin=True)  # type: ignore[call-arg]

        with self.assertRaises(ValidationError):
            AgentSettingsUpdate(allowed_tools=["finance", "database"])  # type: ignore[call-arg]

        with self.assertRaises(ValidationError):
            SecuritySettingsUpdate(approval_threshold_usd=500.0, fail_closed_enabled=False)  # type: ignore[call-arg]

        with self.assertRaises(ValidationError):
            OrganizationSettingsUpdate(name="Safe Corp", primary_domain="evil.test")  # type: ignore[call-arg]

    def test_rbac_blocks_unauthorized_security_and_organization_updates(self) -> None:
        emp_ctx = _ctx("employee_001", role="employee")
        sec_ctx = _ctx("emp_sec_001", role="security_admin", name="Vikram Deshmukh")
        org_ctx = _ctx("emp_org_001", role="org_admin", name="Elena Rostova")

        # Standard employee cannot modify security or organization
        with self.assertRaises(HTTPException) as err1:
            update_security_settings(SecuritySettingsUpdate(approval_threshold_usd=900.0), ctx=emp_ctx)
        self.assertEqual(err1.exception.status_code, 403)

        with self.assertRaises(HTTPException) as err2:
            update_organization_settings(OrganizationSettingsUpdate(name="Hijacked Corp"), ctx=emp_ctx)
        self.assertEqual(err2.exception.status_code, 403)

        # Security Admin can update security threshold, but NOT organisation profile name (org_admin only)
        sec_ok = update_security_settings(SecuritySettingsUpdate(approval_threshold_usd=950.0), ctx=sec_ctx)
        self.assertTrue(sec_ok["saved"])

        with self.assertRaises(HTTPException) as err3:
            update_organization_settings(OrganizationSettingsUpdate(name="Sec Renamed Corp"), ctx=sec_ctx)
        self.assertEqual(err3.exception.status_code, 403)

        # Organisation Admin can update organisation name and writes SETTINGS_UPDATED audit event
        org_ok = update_organization_settings(OrganizationSettingsUpdate(name="Northstar Meridian Enterprise"), ctx=org_ctx)
        self.assertTrue(org_ok["saved"])
        self.assertEqual(org_ok["name"], "Northstar Meridian Enterprise")

        conn = db_mod.get_connection(db_mod.DB_PATH)
        try:
            rows = conn.execute(
                "SELECT action, actor_id FROM audit_events WHERE stage = 'SETTINGS_UPDATED' ORDER BY timestamp ASC"
            ).fetchall()
            actions = [r["action"] for r in rows]
            self.assertIn("update_approval_threshold", actions)
            self.assertIn("update_organization_name", actions)
        finally:
            conn.close()


if __name__ == "__main__":
    unittest.main()
