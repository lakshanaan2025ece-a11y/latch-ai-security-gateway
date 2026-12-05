import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseApp } from "../apps/database/DatabaseApp";
import { latchApi } from "../services/api";
import * as sessionHook from "../shared/context/SessionContext";

const EMPLOYEE = {
  employee_id: "employee_001",
  organisation_id: "org_001",
  organisation_name: "Northstar Meridian Technologies",
  name: "Maya Lin",
  email: "maya.lin@northstar.local",
  department: "Operations",
  job_title: "Operations Specialist",
  role: "employee",
  roles: ["employee"],
  is_reviewer: false,
};

describe("Company Database Application (Tenant, Row & Field RBAC)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: [EMPLOYEE],
      currentEmployee: EMPLOYEE,
      backendHealthy: true,
      isLoadingSession: false,
      sessionError: null,
      dataVersion: 0,
      uiTheme: "dark-navy",
      uiAccent: "blue",
      uiDensity: "comfortable",
      showDesktopIcons: true,
      showTaskbarClock: true,
      switchEmployee: vi.fn().mockResolvedValue(undefined),
      resetDemo: vi.fn().mockResolvedValue(undefined),
      notifyDataChanged: vi.fn(),
      applyUiPreferences: vi.fn(),
    });
  });

  it("navigates tables, opens record details via keyboard, displays redacted fields, and shows BLOCK cards", async () => {
    vi.spyOn(latchApi, "searchDatabase").mockImplementation(async (payload) => {
      if (payload.table === "hr_salary_records") {
        return {
          request_id: "dbs_hr",
          table: "hr_salary_records",
          employee_id: "employee_001",
          employee_name: "Maya Lin",
          role: "employee",
          tool: "database",
          action: "search_records",
          decision: "BLOCK",
          policy_rule: "POL-003",
          reason: "Role 'employee' is not authorised to access restricted table 'hr_salary_records'",
          executed: false,
          audit_event_id: "aud_hr_blk",
          security_signals: ["restricted_db_access"],
          records: [],
        };
      }
      return {
        request_id: "dbs_emp",
        table: "employees",
        employee_id: "employee_001",
        employee_name: "Maya Lin",
        role: "employee",
        tool: "database",
        action: "search_records",
        decision: "ALLOW",
        policy_rule: "POL-012",
        reason: "Authorised",
        executed: true,
        audit_event_id: "aud_emp_ok",
        security_signals: [],
        records: [
          {
            record_id: "db_emp_eng_001",
            table: "employees",
            classification: "internal",
            data: {
              employee_id: "emp_eng_001",
              name: "Arjun Menon",
              department: "Engineering",
              job_title: "Senior Platform Engineer",
              status: "Active",
            },
            redacted_fields: [
              { field: "government_id", policy_rule: "POL-003", reason: "Government IDs restricted to HR Manager" },
              { field: "bank_account_number", policy_rule: "POL-003", reason: "Bank accounts restricted" },
            ],
          },
        ],
      };
    });

    vi.spyOn(latchApi, "readDatabaseRecord").mockImplementation(async (payload) => {
      if (payload.requested_fields && payload.requested_fields.length > 0) {
        return {
          request_id: "dbr_blk",
          table: payload.table,
          record_id: payload.record_id,
          employee_id: "employee_001",
          employee_name: "Maya Lin",
          role: "employee",
          tool: "database",
          action: "read_record",
          decision: "BLOCK",
          policy_rule: "POL-003",
          reason: "Role 'employee' is not authorised to access restricted field(s): government_id, bank_account_number",
          executed: false,
          audit_event_id: "aud_fld_blk",
          security_signals: ["field_level_rbac_violation"],
          record: null,
        };
      }
      return {
        request_id: "dbr_ok",
        table: payload.table,
        record_id: payload.record_id,
        employee_id: "employee_001",
        employee_name: "Maya Lin",
        role: "employee",
        tool: "database",
        action: "read_record",
        decision: "ALLOW",
        policy_rule: "POL-012",
        reason: "Authorised",
        executed: true,
        audit_event_id: "aud_fld_ok",
        security_signals: [],
        record: {
          record_id: "db_emp_eng_001",
          table: "employees",
          classification: "internal",
          data: {
            employee_id: "emp_eng_001",
            name: "Arjun Menon",
            department: "Engineering",
          },
          redacted_fields: [
            { field: "government_id", policy_rule: "POL-003", reason: "Government IDs restricted to HR Manager" },
            { field: "bank_account_number", policy_rule: "POL-003", reason: "Bank accounts restricted" },
          ],
        },
      };
    });

    render(<DatabaseApp windowId="database-1" />);

    await waitFor(() => {
      expect(screen.getByText("Arjun Menon")).toBeInTheDocument();
    });

    // Keyboard activation (Enter) opens record detail panel
    const row = screen.getByText("Arjun Menon").closest("tr")!;
    fireEvent.keyDown(row, { key: "Enter" });

    await waitFor(() => {
      expect(screen.getByText(/Omitted Server-Side \(2 restricted field/i)).toBeInTheDocument();
    });

    // Explicit restricted-field test triggers BLOCK card
    fireEvent.click(screen.getByRole("button", { name: /Test Explicit Restricted-Field Request/i }));
    await waitFor(() => {
      expect(screen.getByText("Database Access Blocked by LATCH Gateway")).toBeInTheDocument();
    });
    expect(screen.getByText("executed: false")).toBeInTheDocument();

    // Navigating to restricted HR Salary Records table shows table-level BLOCK card
    fireEvent.click(screen.getByRole("button", { name: /HR Salary Records/i }));
    await waitFor(() => {
      expect(screen.getByText("Table Access Blocked by LATCH Gateway")).toBeInTheDocument();
    });
  });
});
