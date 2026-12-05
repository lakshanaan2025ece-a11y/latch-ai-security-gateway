import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import axe from "axe-core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopShell } from "../desktop/components/DesktopShell";
import { latchApi } from "../services/api";
import * as sessionHook from "../shared/context/SessionContext";
import type { EmployeeProfile } from "../types/latch";

const DEMO_EMPLOYEES: EmployeeProfile[] = [
  {
    employee_id: "emp_demo_alex",
    organisation_id: "org_001",
    organisation_name: "Northstar Meridian Technologies",
    name: "Alex Morgan",
    email: "alex.morgan@northstar.local",
    department: "Finance",
    job_title: "Finance Manager",
    role: "finance_manager",
    roles: ["finance_manager", "employee"],
    is_reviewer: true,
    demo_featured: true,
    presence: "active",
    current_activity: "Reviewing 1 pending approval(s)",
  },
  {
    employee_id: "emp_demo_sarah",
    organisation_id: "org_001",
    organisation_name: "Northstar Meridian Technologies",
    name: "Sarah Chen",
    email: "sarah.chen@northstar.local",
    department: "Human Resources",
    job_title: "HR Manager",
    role: "hr_manager",
    roles: ["hr_manager", "employee"],
    is_reviewer: false,
    demo_featured: true,
    presence: "available",
    current_activity: null,
  },
  {
    employee_id: "emp_demo_david",
    organisation_id: "org_001",
    organisation_name: "Northstar Meridian Technologies",
    name: "David Wilson",
    email: "david.wilson@northstar.local",
    department: "Sales",
    job_title: "Sales Employee",
    role: "sales_employee",
    roles: ["sales_employee", "employee"],
    is_reviewer: false,
    demo_featured: true,
    presence: "available",
    current_activity: null,
  },
  {
    employee_id: "emp_demo_emily",
    organisation_id: "org_001",
    organisation_name: "Northstar Meridian Technologies",
    name: "Emily Carter",
    email: "emily.carter@northstar.local",
    department: "Human Resources",
    job_title: "HR Employee",
    role: "employee",
    roles: ["employee"],
    is_reviewer: false,
    demo_featured: true,
    presence: "available",
    current_activity: null,
  },
  {
    employee_id: "emp_demo_james",
    organisation_id: "org_001",
    organisation_name: "Northstar Meridian Technologies",
    name: "James Cooper",
    email: "james.cooper@northstar.local",
    department: "Security",
    job_title: "Security Admin",
    role: "security_admin",
    roles: ["security_admin", "employee"],
    is_reviewer: true,
    demo_featured: true,
    presence: "available",
    current_activity: null,
  },
];

describe("LATCH Desktop OS Environment (Wallpaper, Icons, People Panel, Dock & Windows)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    vi.spyOn(latchApi, "listAgentRuns").mockResolvedValue({ runs: [] });
  });

  it("supports single-click icon selection, double-click launching, icon context menu, and window minimize/restore/close", async () => {
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: DEMO_EMPLOYEES,
      currentEmployee: DEMO_EMPLOYEES[0],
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

    render(<DesktopShell onSwitchToClassic={vi.fn()} />);

    // Single-click selects icon without opening window
    const workAgentIcon = screen.getByRole("button", { name: "Open Work Agent" });
    fireEvent.click(workAgentIcon);
    expect(workAgentIcon).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog", { name: "Work Agent" })).not.toBeInTheDocument();

    // Right-click icon opens icon context menu
    fireEvent.contextMenu(workAgentIcon);
    expect(screen.getByRole("menu", { name: "Work Agent actions" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Reset Icon Layout" })).toBeInTheDocument();

    // Double-click launches window
    fireEvent.doubleClick(workAgentIcon);
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Work Agent" })).toBeInTheDocument();
    });

    // Minimize and restore from dock, then close
    fireEvent.click(screen.getByRole("button", { name: "Minimize Work Agent" }));
    fireEvent.click(screen.getByRole("listitem", { name: "Restore Work Agent" }));
    expect(screen.getByRole("dialog", { name: "Work Agent" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Work Agent" }));
    expect(screen.queryByRole("dialog", { name: "Work Agent" })).not.toBeInTheDocument();
  });

  it("renders the 5 featured People panel employees and executes demo-only identity switching via backend confirmation", async () => {
    const switchSpy = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: DEMO_EMPLOYEES,
      currentEmployee: DEMO_EMPLOYEES[0],
      backendHealthy: true,
      isLoadingSession: false,
      sessionError: null,
      dataVersion: 0,
      uiTheme: "dark-navy",
      uiAccent: "blue",
      uiDensity: "comfortable",
      showDesktopIcons: true,
      showTaskbarClock: true,
      switchEmployee: switchSpy,
      resetDemo: vi.fn().mockResolvedValue(undefined),
      notifyDataChanged: vi.fn(),
      applyUiPreferences: vi.fn(),
    });

    render(<DesktopShell onSwitchToClassic={vi.fn()} />);

    expect(screen.getByText("Demo Identity Switcher · Demo Only")).toBeInTheDocument();
    for (const emp of DEMO_EMPLOYEES) {
      expect(screen.getAllByText(emp.name).length).toBeGreaterThan(0);
    }

    // Click Sarah Chen -> opens Demo-Only confirmation dialog -> confirm calls switchEmployee
    fireEvent.click(screen.getByRole("button", { name: /Switch demo session to Sarah Chen/i }));
    expect(screen.getByRole("dialog", { name: /Switch session to Sarah Chen/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Switch Demo Identity" }));
    await waitFor(() => {
      expect(switchSpy).toHaveBeenCalledWith("emp_demo_sarah");
    });
  });

  it("passes axe-core accessibility audit with zero violations on the redesigned DesktopShell", async () => {
    vi.spyOn(sessionHook, "useSession").mockReturnValue({
      employees: DEMO_EMPLOYEES,
      currentEmployee: DEMO_EMPLOYEES[0],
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

    const { container } = render(<DesktopShell onSwitchToClassic={vi.fn()} />);
    const results = await axe.run(container, {
      rules: {
        "color-contrast": { enabled: false },
      },
    });
    expect(results.violations).toEqual([]);
  });
});
