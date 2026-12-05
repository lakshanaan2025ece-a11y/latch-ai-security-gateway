import "@testing-library/jest-dom/vitest";
import { render, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BrowserApp } from "../apps/browser/BrowserApp";
import { DatabaseApp } from "../apps/database/DatabaseApp";
import { DriveApp } from "../apps/drive/DriveApp";
import { LatchSecurityApp } from "../apps/latch-security/LatchSecurityApp";
import { SettingsApp } from "../apps/settings/SettingsApp";
import { WorkAgentApp } from "../apps/work-agent/WorkAgentApp";
import { DesktopShell } from "../desktop/components/DesktopShell";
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

async function runAxeAudit(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: {
      // jsdom does not compute visual CSS color contrast; tested via real token palette
      "color-contrast": { enabled: false },
      // Isolated app windows mount inside DesktopShell <main> in production
      region: { enabled: false },
    },
  });
  return results.violations;
}

describe("Automated axe-core Accessibility Audit across Desktop OS & Core Apps", () => {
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
    vi.spyOn(latchApi, "listAgentRuns").mockResolvedValue({ runs: [] });
    vi.spyOn(latchApi, "getDashboardSummary").mockResolvedValue({
      organisation_id: "org_001",
      scope: "self",
      total_requests: 0,
      allowed_count: 0,
      blocked_count: 0,
      pending_approvals_count: 0,
      approved_count: 0,
      rejected_count: 0,
      active_agents_count: 6,
      security_events_count: 0,
      high_risk_events_count: 0,
      recent_blocked_reasons: [],
    });
    vi.spyOn(latchApi, "listAuditEvents").mockResolvedValue({ total: 0, events: [] });
    vi.spyOn(latchApi, "listSecurityEvents").mockResolvedValue({ events: [] });
    vi.spyOn(latchApi, "listApprovals").mockResolvedValue({ approvals: [] });
    vi.spyOn(latchApi, "getDrive").mockResolvedValue({ files: [] });
    vi.spyOn(latchApi, "searchDatabase").mockResolvedValue({
      request_id: "dbs_a11y",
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
      audit_event_id: "aud_a11y",
      security_signals: [],
      records: [],
    });
    vi.spyOn(latchApi, "getBrowserCatalog").mockResolvedValue({ demo_browser: true, pages: [] });
    vi.spyOn(latchApi, "getSettings").mockResolvedValue({
      personal: {
        employee_id: "employee_001",
        display_name: "Maya Lin",
        email: "maya.lin@northstar.local",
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
        allowed_tools: ["email", "files"],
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
        registered_tools: {},
        policies: [],
        session_mode: "Simulated",
      },
      organization: {
        organisation_id: "org_001",
        name: "Northstar Meridian Technologies",
        primary_domain: "northstar.local",
        can_manage_organization: false,
        employee_count: 6,
        employees: [],
        teams: [],
        available_apps: [],
      },
      integrations: [],
      about: {
        product_name: "LATCH AI Security Gateway",
        version: "0.6.0-desktop-os",
        backend_status: "Healthy",
        gateway_mode: "Deterministic Policy Engine",
        docs_url: "http://127.0.0.1:8000/docs",
      },
    });
  });

  it("DesktopShell passes axe-core with zero violations", async () => {
    const { container } = render(<DesktopShell onSwitchToClassic={vi.fn()} />);
    const violations = await runAxeAudit(container);
    expect(violations).toEqual([]);
  });

  it("WorkAgentApp passes axe-core with zero violations", async () => {
    const { container } = render(<WorkAgentApp windowId="wa-a11y" />);
    await waitFor(() => expect(latchApi.listAgentRuns).toHaveBeenCalled());
    const violations = await runAxeAudit(container);
    expect(violations).toEqual([]);
  });

  it("LatchSecurityApp passes axe-core with zero violations", async () => {
    const { container } = render(<LatchSecurityApp windowId="ls-a11y" />);
    await waitFor(() => expect(latchApi.getDashboardSummary).toHaveBeenCalled());
    const violations = await runAxeAudit(container);
    expect(violations).toEqual([]);
  });

  it("DriveApp, DatabaseApp, BrowserApp, and SettingsApp pass axe-core with zero violations", async () => {
    for (const ui of [
      <DriveApp key="drv" windowId="drv-a11y" />,
      <DatabaseApp key="db" windowId="db-a11y" />,
      <BrowserApp key="brw" windowId="brw-a11y" />,
      <SettingsApp key="st" windowId="st-a11y" />,
    ]) {
      const { container, unmount } = render(ui);
      const violations = await runAxeAudit(container);
      expect(violations).toEqual([]);
      unmount();
    }
  });
});
