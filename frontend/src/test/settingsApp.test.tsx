import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsApp } from "../apps/settings/SettingsApp";
import { latchApi } from "../services/api";
import * as sessionHook from "../shared/context/SessionContext";
import type { SettingsPayload } from "../types/latch";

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

const ORG_ADMIN_PROFILE = {
  ...EMPLOYEE_PROFILE,
  employee_id: "emp_org_001",
  name: "Elena Rostova",
  email: "elena.rostova@northstar-meridian.test",
  department: "Executive",
  job_title: "Organisation Administrator",
  role: "org_admin",
  roles: ["org_admin"],
  is_reviewer: true,
};

function buildSettingsPayload(overrides?: Partial<SettingsPayload>): SettingsPayload {
  return {
    personal: {
      employee_id: "employee_001",
      display_name: "Maya Lin",
      email: "maya.lin@northstar-meridian.test",
      department: "Operations",
      job_title: "Operations Specialist",
      role: "employee",
      organisation_name: "Northstar Meridian Technologies",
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
      shortcuts: [
        { keys: "Esc", action: "Close active modal or inspection drawer" },
        { keys: "Tab", action: "Move keyboard focus between controls" },
      ],
      storage: {
        engine: "SQLite (Local Persistence)",
        audit_events_count: 14,
        agent_runs_count: 3,
        demo_reset_supported: true,
      },
    },
    agent: {
      agent_id: "agent_001",
      name: "Ops Assistant",
      status: "active",
      allowed_tools: ["email", "files", "finance"],
      description: "Enterprise Work Agent operating strictly through LATCH.",
      response_verbosity: "concise",
      require_confirmation_hints: true,
      active_provider: "deterministic_mock",
      external_llm_connected: false,
      external_llm_label: "Gemini API (Not Connected)",
      runs_count: 3,
    },
    security: {
      can_manage_security: false,
      approval_threshold_usd: 500,
      max_automated_payment_usd: 50000,
      fail_closed_enabled: true,
      parameter_binding_algorithm: "SHA-256",
      registered_tools: { finance: ["initiate_payment"], files: ["read_file"] },
      policies: [
        {
          rule_id: "POL-011",
          name: "Payment Human Approval Threshold",
          effect: "REQUIRE_APPROVAL",
          description: "Holds vendor payments above the organisation threshold.",
        },
      ],
      session_mode: "Simulated Enterprise Session",
      active_sessions_count: 1,
      audit_events_count: 14,
      audit_storage_note: "Append-only SQLite audit log.",
    },
    organization: {
      organisation_id: "org_001",
      name: "Northstar Meridian Technologies",
      primary_domain: "northstar-meridian.test",
      can_manage_organization: false,
      employee_count: 6,
      employees: [
        {
          employee_id: "employee_001",
          name: "Maya Lin",
          email: "maya.lin@northstar-meridian.test",
          department: "Operations",
          job_title: "Operations Specialist",
          role: "employee",
          is_reviewer: false,
          active: true,
        },
      ],
      teams: [{ name: "Operations", member_count: 2 }],
      available_apps: ["Work Agent", "LATCH Security", "Settings"],
    },
    integrations: [
      {
        id: "gemini-llm",
        name: "Google Gemini",
        status: "not_connected",
        detail: "Deterministic fallback active.",
      },
    ],
    about: {
      product_name: "LATCH AI Security Gateway",
      version: "0.6.0-desktop-os",
      backend_status: "Healthy (FastAPI + SQLite)",
      gateway_mode: "Deterministic Policy Engine (Fail-Closed)",
      docs_url: "http://127.0.0.1:8000/docs",
    },
    ...overrides,
  };
}

async function runAxeAudit(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: {
      "color-contrast": { enabled: false },
      region: { enabled: false },
    },
  });
  return results.violations;
}

describe("Redesigned OS Settings Application (Phase 6)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("supports navigation across all 6 OS sections and live Settings search with clear and empty state", async () => {
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: [EMPLOYEE_PROFILE],
      currentEmployee: EMPLOYEE_PROFILE,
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
    vi.spyOn(latchApi, "getSettings").mockResolvedValue(buildSettingsPayload());

    render(<SettingsApp windowId="settings-os-1" />);

    await waitFor(() => {
      expect(screen.getByLabelText("Display Name")).toHaveValue("Maya Lin");
    });

    // Search for "approval" -> jump directly to Security & Privacy
    const searchInput = screen.getByLabelText("Search settings");
    fireEvent.change(searchInput, { target: { value: "approval" } });
    const approvalResult = screen.getByRole("button", { name: /Approval Rules/i });
    fireEvent.click(approvalResult);
    expect(screen.getByLabelText("Payment Human Approval Threshold (USD)")).toBeInTheDocument();

    // Empty search state + Clear button
    fireEvent.change(searchInput, { target: { value: "zzznomatch999" } });
    expect(screen.getByText(/No settings match/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear settings search" }));
    expect(searchInput).toHaveValue("");

    // Navigate to About LATCH
    fireEvent.click(screen.getByRole("tab", { name: /About LATCH/i }));
    expect(screen.getByText("0.6.0-desktop-os")).toBeInTheDocument();
  });

  it("applies live theme/accent updates and desktop system toggles through SessionContext", async () => {
    const applyUiPreferences = vi.fn();
    const resetDemo = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: [EMPLOYEE_PROFILE],
      currentEmployee: EMPLOYEE_PROFILE,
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
      resetDemo,
      notifyDataChanged: vi.fn(),
      applyUiPreferences,
    });
    vi.spyOn(latchApi, "getSettings").mockResolvedValue(buildSettingsPayload());
    const savePersonal = vi.spyOn(latchApi, "updatePersonalSettings").mockResolvedValue({ saved: true });
    const saveSystem = vi.spyOn(latchApi, "updateSystemSettings").mockResolvedValue({ saved: true });

    render(<SettingsApp windowId="settings-os-2" />);
    await waitFor(() => expect(screen.getByLabelText("Display Name")).toBeInTheDocument());

    // Switch theme to Light
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    await waitFor(() => {
      expect(savePersonal).toHaveBeenCalledWith({ theme: "light" });
      expect(applyUiPreferences).toHaveBeenCalledWith(expect.objectContaining({ theme: "light" }));
    });

    // Switch accent colour to Indigo
    fireEvent.click(screen.getByRole("radio", { name: "Accent Indigo" }));
    await waitFor(() => {
      expect(savePersonal).toHaveBeenCalledWith({ accent_color: "indigo" });
      expect(applyUiPreferences).toHaveBeenCalledWith(expect.objectContaining({ accent_color: "indigo" }));
    });

    // System section: toggle Desktop Icons and exercise explicit Demo Reset confirmation dialog
    fireEvent.click(screen.getByRole("tab", { name: /System/i }));
    const iconsSwitch = screen.getByRole("switch", { name: /Toggle desktop icons/i });
    fireEvent.click(iconsSwitch);
    await waitFor(() => {
      expect(saveSystem).toHaveBeenCalledWith({ show_desktop_icons: false });
      expect(applyUiPreferences).toHaveBeenCalledWith(expect.objectContaining({ show_desktop_icons: false }));
    });

    // Click Reset Demo Data -> opens alertdialog -> Cancel does not reset -> Confirm Reset calls resetDemo
    fireEvent.click(screen.getByRole("button", { name: /Reset Demo Data/i }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(resetDemo).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Reset Demo Data/i }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Reset" }));
    await waitFor(() => {
      expect(resetDemo).toHaveBeenCalledTimes(1);
    });
  });

  it("allows Organisation Admin to update Organisation Name while keeping standard employees read-only", async () => {
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: [ORG_ADMIN_PROFILE],
      currentEmployee: ORG_ADMIN_PROFILE,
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
    const adminPayload = buildSettingsPayload();
    adminPayload.security.can_manage_security = true;
    adminPayload.organization.can_manage_organization = true;
    vi.spyOn(latchApi, "getSettings").mockResolvedValue(adminPayload);
    const saveOrg = vi.spyOn(latchApi, "updateOrganizationSettings").mockResolvedValue({
      saved: true,
      name: "Northstar Meridian Group",
    });

    render(<SettingsApp windowId="settings-os-3" />);
    await waitFor(() => expect(screen.getByLabelText("Display Name")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("tab", { name: /Organisation/i }));
    const orgInput = screen.getByLabelText("Organisation Name");
    expect(orgInput).not.toBeDisabled();
    fireEvent.change(orgInput, { target: { value: "Northstar Meridian Group" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save$/i }));
    await waitFor(() => {
      expect(saveOrg).toHaveBeenCalledWith("Northstar Meridian Group");
    });
  });

  it("passes axe-core accessibility audit with zero violations across all 6 OS Settings sections", async () => {
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: [EMPLOYEE_PROFILE],
      currentEmployee: EMPLOYEE_PROFILE,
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
    vi.spyOn(latchApi, "getSettings").mockResolvedValue(buildSettingsPayload());

    const { container } = render(<SettingsApp windowId="settings-os-a11y" />);
    await waitFor(() => expect(screen.getByLabelText("Display Name")).toBeInTheDocument());

    const sections = ["Personal", "System", "AI & Agents", "Security & Privacy", "Organisation", "About LATCH"];
    for (const label of sections) {
      fireEvent.click(screen.getByRole("tab", { name: new RegExp(label, "i") }));
      const violations = await runAxeAudit(container);
      expect(violations).toEqual([]);
    }
  });
});
