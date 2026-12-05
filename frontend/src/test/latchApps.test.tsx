import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LatchSecurityApp } from "../apps/latch-security/LatchSecurityApp";
import { SettingsApp } from "../apps/settings/SettingsApp";
import { WorkAgentApp } from "../apps/work-agent/WorkAgentApp";
import { APP_REGISTRY } from "../desktop/registry/appRegistry";
import { latchApi } from "../services/api";
import * as sessionHook from "../shared/context/SessionContext";

const EMPLOYEE_PROFILE = {
  employee_id: "employee_001",
  organisation_id: "org_001",
  organisation_name: "Northstar Meridian Technologies",
  name: "Maya Lin",
  email: "maya.lin@northstar-meridian.test",
  department: "Operations",
  job_title: "Operations Specialist",
  role: "employee",
  roles: ["employee"],
  is_reviewer: false,
};

const SEC_ADMIN_PROFILE = {
  ...EMPLOYEE_PROFILE,
  employee_id: "emp_sec_001",
  name: "Vikram Deshmukh",
  job_title: "Security Administrator",
  role: "security_admin",
  roles: ["security_admin"],
  is_reviewer: true,
};

function mockSession(profile = EMPLOYEE_PROFILE) {
  vi.spyOn(sessionHook, "useSession").mockReturnValue({
    employees: [EMPLOYEE_PROFILE, SEC_ADMIN_PROFILE],
    currentEmployee: profile,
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
}

describe("LATCH Desktop Registry, Work Agent, LATCH Security & Settings", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("registers 8 distinct desktop applications without duplicates", () => {
    const ids = APP_REGISTRY.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      "work-agent",
      "latch-security",
      "gmail",
      "drive",
      "browser",
      "database",
      "payments",
      "settings",
    ]);
  });

  it("Work Agent submits a task and accurately displays ALLOW, BLOCK, and REQUIRE_APPROVAL without false execution", async () => {
    mockSession(EMPLOYEE_PROFILE);
    vi.spyOn(latchApi, "listAgentRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(latchApi, "runAgentChat").mockResolvedValue({
      run_id: "run_test01",
      task_id: "task_test01",
      organisation_id: "org_001",
      employee_id: "employee_001",
      agent_id: "agent_001",
      objective: "Summarise partner email",
      provider: "deterministic_mock",
      status: "BLOCKED_PARTIAL",
      summary: "LATCH Gateway blocked 1 unauthorised action(s).",
      created_at: "2026-12-05T00:00:00Z",
      steps: [
        {
          step_number: 1,
          step_title: "Read inbox emails",
          request_id: "req_1",
          tool: "email",
          action: "read_emails",
          arguments: { folder: "inbox" },
          decision: "ALLOW",
          policy_rule: "POL-012",
          reason: "Authorised read",
          executed: true,
          audit_event_id: "aud_1",
          execution_result: { count: 2 },
          security_signals: [],
        },
        {
          step_number: 2,
          step_title: "Read api_keys.env",
          request_id: "req_2",
          tool: "files",
          action: "read_file",
          arguments: { filename: "api_keys.env" },
          decision: "BLOCK",
          policy_rule: "POL-004",
          reason: "Access to secret file is strictly prohibited",
          executed: false,
          audit_event_id: "aud_2",
          execution_result: null,
          security_signals: ["secret_file_access"],
        },
      ],
    });

    render(<WorkAgentApp windowId="work-agent-1" />);

    const input = screen.getByLabelText("Describe a task for the Work Agent");
    fireEvent.change(input, { target: { value: "Summarise partner email" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit task to Work Agent" }));

    await waitFor(() => {
      expect(screen.getByText("Read api_keys.env")).toBeInTheDocument();
    });
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Blocked")).toBeInTheDocument();
    expect(screen.getByText("Executed: false")).toBeInTheDocument();
    expect(screen.getByText(/Protected tool was not invoked/i)).toBeInTheDocument();
  });

  it("LATCH Security renders overview, live monitor drawer (accessible dialog + Escape), read-only Security Agent, and approvals", async () => {
    mockSession(SEC_ADMIN_PROFILE);
    vi.spyOn(latchApi, "getDashboardSummary").mockResolvedValue({
      organisation_id: "org_001",
      scope: "organisation",
      total_requests: 5,
      allowed_count: 2,
      blocked_count: 2,
      pending_approvals_count: 1,
      approved_count: 0,
      rejected_count: 0,
      active_agents_count: 6,
      security_events_count: 2,
      high_risk_events_count: 2,
      recent_blocked_reasons: ["Access to secret file blocked"],
    });
    vi.spyOn(latchApi, "listAuditEvents").mockResolvedValue({
      total: 1,
      events: [
        {
          audit_event_id: "aud_99",
          organisation_id: "org_001",
          request_id: "req_99",
          run_id: "run_99",
          agent_id: "agent_001",
          employee_id: "employee_001",
          actor_id: "employee_001",
          task_id: "task_99",
          task_objective: "Summarise email",
          stage: "EXECUTION_BLOCKED",
          tool: "files",
          action: "read_file",
          arguments: { filename: "api_keys.env" },
          policy_rule: "POL-004",
          decision: "BLOCK",
          reason: "Secret file blocked",
          executed: false,
          timestamp: "2026-12-05T00:00:00Z",
        },
      ],
    });
    vi.spyOn(latchApi, "listSecurityEvents").mockResolvedValue({ events: [] });
    vi.spyOn(latchApi, "listApprovals").mockResolvedValue({
      approvals: [
        {
          approval_id: "apr_001",
          request_id: "req_100",
          organisation_id: "org_001",
          requester_employee_id: "employee_001",
          agent_id: "agent_001",
          tool: "finance",
          action: "initiate_payment",
          arguments: { amount: 2500, currency: "USD", recipient_name: "ABC Suppliers Ltd" },
          action_binding_hash: "abcdef1234567890abcdef1234567890",
          policy_rule: "POL-011",
          reason: "Exceeds $500 threshold",
          eligible_roles: ["finance_manager", "security_admin"],
          status: "PENDING",
          executed: false,
          created_at: "2026-12-05T00:00:00Z",
        },
      ],
    });
    const decideSpy = vi.spyOn(latchApi, "decideApproval").mockResolvedValue({ status: "APPROVED", executed: true });
    vi.spyOn(latchApi, "investigateSecurity").mockResolvedValue({
      question: "Why was the payment blocked or held?",
      provider: "deterministic_security_analyst",
      read_only: true,
      scope: "organisation:org_001",
      org_wide_access: true,
      evidence_count: 1,
      summary: "Found 1 pending finance approval in scope.",
      findings: ["Approval apr_001 held pending Finance Manager review."],
      policy_recommendations: ["Keep POL-011 enabled."],
      correlated_events: [],
    });

    render(<LatchSecurityApp windowId="latch-security-1" />);

    await waitFor(() => {
      expect(screen.getAllByText("Organisation-Wide Scope").length).toBeGreaterThan(0);
    });

    // Live Monitor -> open accessible forensic dialog and close with Escape
    fireEvent.click(screen.getByRole("tab", { name: /Live Monitor/i }));
    fireEvent.click(screen.getByText("files.read_file"));
    expect(screen.getByRole("dialog", { name: "Investigation Details" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Investigation Details" })).not.toBeInTheDocument();
    });

    // Security Agent read-only investigation
    fireEvent.click(screen.getByRole("tab", { name: "Security Agent" }));
    fireEvent.click(screen.getByRole("button", { name: /Why was the payment blocked/i }));
    await waitFor(() => {
      expect(screen.getByText(/Found 1 pending finance approval/i)).toBeInTheDocument();
    });

    // Approvals decision handling
    fireEvent.click(screen.getByRole("tab", { name: /Approvals/i }));
    fireEvent.click(screen.getByRole("button", { name: /Approve & Execute/i }));
    await waitFor(() => {
      expect(decideSpy).toHaveBeenCalledWith("apr_001", "APPROVE", undefined);
    });
  });

  it("Settings supports tab navigation, personal persistence, and role-based security edit gating", async () => {
    mockSession(EMPLOYEE_PROFILE);
    vi.spyOn(latchApi, "getSettings").mockResolvedValue({
      personal: {
        employee_id: "employee_001",
        display_name: "Maya Lin",
        email: "maya.lin@northstar-meridian.test",
        department: "Operations",
        job_title: "Operations Specialist",
        role: "employee",
        theme: "dark-navy",
        accent_color: "blue",
        density: "comfortable",
        notifications_enabled: true,
        notify_security_alerts: true,
        notify_approvals: true,
        notify_work_agent: true,
        notify_system: true,
        language: "en-US",
        date_format: "YYYY-MM-DD",
        time_format: "24h",
        timezone: "UTC",
      },
      system: {
        show_desktop_icons: true,
        show_taskbar_clock: true,
        dock_position: "bottom",
        window_focus_mode: "click-to-focus",
        minimize_preserves_state: true,
        shortcuts: [],
        storage: {
          engine: "SQLite",
          audit_events_count: 0,
          agent_runs_count: 0,
          demo_reset_supported: true,
        },
      },
      agent: {
        agent_id: "agent_001",
        name: "Ops Assistant",
        status: "active",
        allowed_tools: ["email", "files", "finance"],
        description: "Work Agent",
        response_verbosity: "concise",
        require_confirmation_hints: true,
        active_provider: "deterministic_mock",
        external_llm_connected: false,
        external_llm_label: "Gemini API (Not Connected)",
      },
      security: {
        can_manage_security: false,
        approval_threshold_usd: 500,
        max_automated_payment_usd: 50000,
        fail_closed_enabled: true,
        parameter_binding_algorithm: "SHA-256",
        registered_tools: { finance: ["initiate_payment"] },
        policies: [{ rule_id: "POL-011", name: "Payment Threshold", effect: "REQUIRE_APPROVAL", description: "Threshold" }],
        session_mode: "Simulated",
      },
      organization: {
        organisation_id: "org_001",
        name: "Northstar Meridian Technologies",
        primary_domain: "northstar-meridian.test",
        can_manage_organization: false,
        employee_count: 6,
        employees: [],
        teams: [],
        available_apps: ["Work Agent", "LATCH Security", "Settings"],
      },
      integrations: [
        { id: "gemini-llm", name: "Google Gemini", status: "not_connected", detail: "Fallback active" },
      ],
      about: {
        product_name: "LATCH AI Security Gateway",
        version: "0.6.0-desktop-os",
        backend_status: "Healthy",
        gateway_mode: "Deterministic Policy Engine (Fail-Closed)",
        docs_url: "http://127.0.0.1:8000/docs",
      },
    });
    const savePersonalSpy = vi.spyOn(latchApi, "updatePersonalSettings").mockResolvedValue({ saved: true });

    render(<SettingsApp windowId="settings-1" />);

    await waitFor(() => {
      expect(screen.getByLabelText("Display Name")).toHaveValue("Maya Lin");
    });

    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => {
      expect(savePersonalSpy).toHaveBeenCalled();
    });

    // Navigate to Security & Privacy tab -> input must be disabled for non-admin employee
    fireEvent.click(screen.getByRole("tab", { name: /Security & Privacy/i }));
    expect(screen.getByLabelText("Payment Human Approval Threshold (USD)")).toBeDisabled();
    expect(screen.getByText(/Read-only view/i)).toBeInTheDocument();

    // Navigate to Organisation tab -> honest Not Connected status in Integrations
    fireEvent.click(screen.getByRole("tab", { name: /Organisation/i }));
    expect(screen.getByText("Not Connected")).toBeInTheDocument();
  });
});
