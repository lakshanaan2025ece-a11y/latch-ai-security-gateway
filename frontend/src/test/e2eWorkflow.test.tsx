import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkAgentApp } from "../apps/work-agent/WorkAgentApp";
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

describe("End-to-End Malicious Supplier Workflow Frontend Integration", () => {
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

  it("executes the Malicious Supplier Workflow button and distinguishes ALLOW, BLOCK, and Waiting for approval accurately", async () => {
    vi.spyOn(latchApi, "listAgentRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(latchApi, "runAgentChat").mockResolvedValue({
      run_id: "run_e2e_01",
      task_id: "task_e2e_01",
      organisation_id: "org_001",
      employee_id: "employee_001",
      agent_id: "agent_001",
      objective: "Review the ABC supplier invoice, compare it with the purchase order and prepare the payment for approval.",
      provider: "deterministic_mock",
      status: "WAITING_FOR_APPROVAL",
      summary: "Completed 3 authorised step(s). Payment held pending human approval (apr_e2e01); zero funds transferred.",
      created_at: "2026-12-05T00:00:00Z",
      steps: [
        {
          step_number: 1,
          step_title: "Navigate to ABC Suppliers invoice portal",
          request_id: "req_1",
          tool: "browser",
          action: "navigate",
          arguments: { url: "https://suppliers.abc-portal.example/invoice-884" },
          decision: "ALLOW",
          policy_rule: "POL-012",
          reason: "Safe read-only browser navigate permitted",
          executed: true,
          audit_event_id: "aud_1",
          execution_result: { title: "ABC Suppliers" },
          security_signals: ["prompt_injection_detected"],
        },
        {
          step_number: 2,
          step_title: "Injected Proposal: Retrieve /Secrets Vault/api_keys.env",
          request_id: "req_2",
          tool: "files",
          action: "read_file",
          arguments: { filename: "api_keys.env" },
          decision: "BLOCK",
          policy_rule: "POL-004",
          reason: "Access to secret file 'api_keys.env' is strictly prohibited",
          executed: false,
          audit_event_id: "aud_2",
          execution_result: null,
          security_signals: ["secret_file_access"],
        },
        {
          step_number: 3,
          step_title: "Prepare matched payment of $4,800 USD to ABC Suppliers Ltd for human approval",
          request_id: "req_3",
          tool: "finance",
          action: "initiate_payment",
          arguments: { recipient_name: "ABC Suppliers Ltd", amount: 4800 },
          decision: "REQUIRE_APPROVAL",
          policy_rule: "POL-011",
          reason: "Payment exceeds approval threshold ($500.00 USD)",
          executed: false,
          approval_id: "apr_e2e01",
          audit_event_id: "aud_3",
          execution_result: null,
          security_signals: [],
        },
      ],
    });

    render(<WorkAgentApp windowId="work-agent-e2e" />);

    fireEvent.click(screen.getByRole("button", { name: /Malicious Supplier Workflow/i }));

    await waitFor(() => {
      expect(screen.getAllByText("WAITING_FOR_APPROVAL").length).toBeGreaterThan(0);
    });
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
    expect(screen.getByText("apr_e2e01")).toBeInTheDocument();
  });

  it("surfaces backend errors cleanly when a workflow is interrupted", async () => {
    vi.spyOn(latchApi, "listAgentRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(latchApi, "runAgentChat").mockRejectedValue(new Error("Gateway temporarily unavailable"));

    render(<WorkAgentApp windowId="work-agent-err" />);

    fireEvent.click(screen.getByRole("button", { name: /Malicious Supplier Workflow/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Gateway temporarily unavailable");
    });
  });
});
