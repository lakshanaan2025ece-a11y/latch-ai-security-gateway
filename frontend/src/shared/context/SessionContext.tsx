import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { latchApi, setSessionCredentials } from "../../services/api";
import type { EmployeeProfile } from "../../types/latch";

export type UiTheme = "dark-navy" | "light" | "high-contrast";
export type UiAccent = "blue" | "indigo" | "emerald" | "slate";
export type UiDensity = "comfortable" | "compact";

export interface SessionContextValue {
  employees: EmployeeProfile[];
  currentEmployee: EmployeeProfile | null;
  backendHealthy: boolean;
  isLoadingSession: boolean;
  sessionError: string | null;
  dataVersion: number;
  uiTheme: UiTheme;
  uiAccent: UiAccent;
  uiDensity: UiDensity;
  showDesktopIcons: boolean;
  showTaskbarClock: boolean;
  switchEmployee: (employeeId: string) => Promise<void>;
  resetDemo: () => Promise<void>;
  notifyDataChanged: () => void;
  applyUiPreferences: (prefs: {
    theme?: UiTheme;
    accent_color?: UiAccent;
    density?: UiDensity;
    show_desktop_icons?: boolean;
    show_taskbar_clock?: boolean;
  }) => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

const SESSION_STORAGE_KEY = "latch_demo_session_token";

function readStoredSessionToken(): string | null {
  try {
    return window.sessionStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredSessionToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [currentEmployee, setCurrentEmployee] = useState<EmployeeProfile | null>(null);
  const [backendHealthy, setBackendHealthy] = useState(false);
  const [isLoadingSession, setIsLoadingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [uiTheme, setUiTheme] = useState<UiTheme>("dark-navy");
  const [uiAccent, setUiAccent] = useState<UiAccent>("blue");
  const [uiDensity, setUiDensity] = useState<UiDensity>("comfortable");
  const [showDesktopIcons, setShowDesktopIcons] = useState(true);
  const [showTaskbarClock, setShowTaskbarClock] = useState(true);

  const notifyDataChanged = useCallback(() => {
    setDataVersion((v) => v + 1);
  }, []);

  const applyUiPreferences = useCallback(
    (prefs: {
      theme?: UiTheme;
      accent_color?: UiAccent;
      density?: UiDensity;
      show_desktop_icons?: boolean;
      show_taskbar_clock?: boolean;
    }) => {
      if (prefs.theme) {
        setUiTheme(prefs.theme);
        document.documentElement.dataset.theme = prefs.theme;
      }
      if (prefs.accent_color) {
        setUiAccent(prefs.accent_color);
        document.documentElement.dataset.accent = prefs.accent_color;
      }
      if (prefs.density) {
        setUiDensity(prefs.density);
        document.documentElement.dataset.density = prefs.density;
      }
      if (typeof prefs.show_desktop_icons === "boolean") {
        setShowDesktopIcons(prefs.show_desktop_icons);
      }
      if (typeof prefs.show_taskbar_clock === "boolean") {
        setShowTaskbarClock(prefs.show_taskbar_clock);
      }
    },
    []
  );

  const loadPreferencesForSession = useCallback(async () => {
    try {
      const settings = await latchApi.getSettings();
      applyUiPreferences({
        theme: settings.personal.theme,
        accent_color: settings.personal.accent_color ?? "blue",
        density: settings.personal.density,
        show_desktop_icons: settings.system?.show_desktop_icons ?? true,
        show_taskbar_clock: settings.system?.show_taskbar_clock ?? true,
      });
    } catch {
      // non-fatal preference load
    }
  }, [applyUiPreferences]);

  const switchEmployee = useCallback(
    async (employeeId: string) => {
      try {
        const sw = await latchApi.switchSession(employeeId);
        writeStoredSessionToken(sw.session_token);
        setSessionCredentials(sw.session_token, sw.employee.employee_id);
        setCurrentEmployee(sw.employee);
        setBackendHealthy(true);
        setSessionError(null);
        await loadPreferencesForSession();
        try {
          const refreshed = await latchApi.listEmployees();
          setEmployees(refreshed.employees);
        } catch {
          // non-fatal directory refresh
        }
        setDataVersion((v) => v + 1);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to switch demo session";
        setSessionError(msg);
        throw err;
      }
    },
    [loadPreferencesForSession]
  );

  const resetDemo = useCallback(async () => {
    await latchApi.resetDemo();
    writeStoredSessionToken(null);
    const targetId = currentEmployee?.employee_id ?? "employee_001";
    const listRes = await latchApi.listEmployees();
    setEmployees(listRes.employees);
    await switchEmployee(targetId);
  }, [currentEmployee, switchEmployee]);

  useEffect(() => {
    let active = true;
    void (async () => {
      setIsLoadingSession(true);
      try {
        const [healthRes, listRes] = await Promise.all([latchApi.health(), latchApi.listEmployees()]);
        if (!active) return;
        setBackendHealthy(healthRes.status === "ok");
        setEmployees(listRes.employees);

        // Preserve existing server-validated session across refresh; never silently elevate roles
        const savedToken = readStoredSessionToken();
        if (savedToken) {
          setSessionCredentials(savedToken, "");
          try {
            const me = await latchApi.getCurrentEmployee();
            if (!active) return;
            setSessionCredentials(savedToken, me.employee.employee_id);
            setCurrentEmployee(me.employee);
            setSessionError(null);
            await loadPreferencesForSession();
            setDataVersion((v) => v + 1);
            return;
          } catch {
            writeStoredSessionToken(null);
          }
        }
        await switchEmployee("employee_001");
      } catch (err) {
        if (!active) return;
        setBackendHealthy(false);
        setSessionError(err instanceof Error ? err.message : "Unable to connect to LATCH backend");
      } finally {
        if (active) setIsLoadingSession(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadPreferencesForSession, switchEmployee]);

  const value = useMemo<SessionContextValue>(
    () => ({
      employees,
      currentEmployee,
      backendHealthy,
      isLoadingSession,
      sessionError,
      dataVersion,
      uiTheme,
      uiAccent,
      uiDensity,
      showDesktopIcons,
      showTaskbarClock,
      switchEmployee,
      resetDemo,
      notifyDataChanged,
      applyUiPreferences,
    }),
    [
      employees,
      currentEmployee,
      backendHealthy,
      isLoadingSession,
      sessionError,
      dataVersion,
      uiTheme,
      uiAccent,
      uiDensity,
      showDesktopIcons,
      showTaskbarClock,
      switchEmployee,
      resetDemo,
      notifyDataChanged,
      applyUiPreferences,
    ]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) {
    throw new Error("useSession must be used within SessionProvider");
  }
  return ctx;
}
