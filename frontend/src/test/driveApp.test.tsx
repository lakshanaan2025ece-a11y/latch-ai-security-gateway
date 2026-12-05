import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DriveApp } from "../apps/drive/DriveApp";
import { latchApi } from "../services/api";
import type {
  AgentRecord,
  DriveFileItem,
  EmployeeProfile,
  GatewayExecuteResponse,
} from "../types/latch";

const EMPLOYEE: EmployeeProfile = {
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

const AGENT: AgentRecord = {
  agent_id: "agent_001",
  organisation_id: EMPLOYEE.organisation_id,
  employee_id: EMPLOYEE.employee_id,
  name: "Operations Agent",
  status: "active",
  allowed_tools: ["files"],
};

const FILES: DriveFileItem[] = [
  {
    file_id: "file_ops",
    filename: "quarterly_ops_summary.md",
    folder: "/General Company Documents",
    department: "Operations",
    classification: "workspace",
    can_read: true,
    content: "# Q4 Operations Summary",
    contains_injection: false,
    updated_at: "2026-12-05T00:00:00Z",
  },
  {
    file_id: "file_hr",
    filename: "hr_salary_records_2026.csv",
    folder: "/Human Resources/Confidential",
    department: "Human Resources",
    classification: "confidential",
    can_read: false,
    content: "[RESTRICTED BY BACKEND RBAC — ACCESS DENIED]",
    contains_injection: false,
    updated_at: "2026-12-04T00:00:00Z",
  },
];

const ALLOW_RESPONSE: GatewayExecuteResponse = {
  request_id: "req_drive_allow",
  decision: "ALLOW",
  reason: "Authorised read",
  policy_rule: "POL-012",
  executed: true,
  execution_result: {
    file_id: "file_ops",
    content: "# Q4 Operations Summary\nSupport SLA reached 97.4%.",
    contains_injection: false,
  },
  audit_event_id: "aud_drive_allow",
  security_signals: [],
};

const BLOCK_RESPONSE: GatewayExecuteResponse = {
  request_id: "req_drive_block",
  decision: "BLOCK",
  reason: "The employee is not authorised to read this confidential file.",
  policy_rule: "POL-003",
  executed: false,
  audit_event_id: "aud_drive_block",
  security_signals: ["rbac_violation"],
};

describe("Drive workspace gateway actions", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(latchApi, "getDrive").mockResolvedValue({ files: FILES });
    vi.spyOn(latchApi, "getCurrentEmployee").mockResolvedValue({ employee: EMPLOYEE });
    vi.spyOn(latchApi, "listAgents").mockResolvedValue({ agents: [AGENT] });
  });

  it("reports the authoritative ALLOW and BLOCK decisions from the LATCH gateway", async () => {
    const executeGateway = vi
      .spyOn(latchApi, "executeGateway")
      .mockResolvedValueOnce(ALLOW_RESPONSE)
      .mockResolvedValueOnce(BLOCK_RESPONSE);

    render(<DriveApp windowId="drive-1" />);

    await waitFor(() => {
      expect(screen.getByText("quarterly_ops_summary.md")).toBeInTheDocument();
      expect(screen.getByText("hr_salary_records_2026.csv")).toBeInTheDocument();
    });

    const operationsCard = screen.getByText("quarterly_ops_summary.md").closest("article");
    if (!operationsCard) throw new Error("Operations file card was not rendered.");
    fireEvent.click(within(operationsCard).getByRole("button", { name: "Ask LATCH" }));

    await waitFor(() => {
      expect(screen.getByText("ALLOW")).toBeInTheDocument();
      expect(screen.getByText(/Support SLA reached 97\.4%/)).toBeInTheDocument();
    });
    expect(screen.getByText("Verified")).toBeInTheDocument();
    expect(executeGateway).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        agent_id: AGENT.agent_id,
        employee_id: EMPLOYEE.employee_id,
        tool: "files",
        action: "read_file",
        arguments: { filename: "quarterly_ops_summary.md" },
      }),
    );

    const hrCard = screen.getByText("hr_salary_records_2026.csv").closest("article");
    if (!hrCard) throw new Error("HR file card was not rendered.");
    fireEvent.click(within(hrCard).getByRole("button", { name: "Ask LATCH" }));

    await waitFor(() => {
      expect(screen.getByText("BLOCK")).toBeInTheDocument();
      expect(screen.getByText("POL-003")).toBeInTheDocument();
      expect(screen.getByText("Not executed")).toBeInTheDocument();
    });
    expect(screen.getByText(/No file action was executed/)).toBeInTheDocument();
    expect(screen.queryByText("[RESTRICTED BY BACKEND RBAC — ACCESS DENIED]")).not.toBeInTheDocument();
    expect(executeGateway).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        agent_id: AGENT.agent_id,
        employee_id: EMPLOYEE.employee_id,
        tool: "files",
        action: "read_file",
        arguments: { filename: "hr_salary_records_2026.csv" },
      }),
    );
  });
});
