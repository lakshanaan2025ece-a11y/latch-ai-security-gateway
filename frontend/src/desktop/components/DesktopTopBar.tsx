import { Bell, Shield } from "lucide-react";
import { useSession } from "../../shared/context/SessionContext";
import { useWindowManager } from "../context/WindowManagerContext";
import { DESKTOP_LAYOUT, DESKTOP_Z_INDEX } from "../types/desktop";

interface DesktopTopBarProps {
  onToggleNotifications: () => void;
  notificationsOpen: boolean;
}

export function DesktopTopBar({ onToggleNotifications, notificationsOpen }: DesktopTopBarProps) {
  const { currentEmployee, backendHealthy } = useSession();
  const { openApp } = useWindowManager();

  return (
    <header
      className="desktop-topbar"
      style={{
        height: DESKTOP_LAYOUT.TOP_BAR_HEIGHT,
        zIndex: DESKTOP_Z_INDEX.TOP_BAR,
      }}
      aria-label="Desktop system bar"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="topbar-left">
        <button
          type="button"
          className="topbar-brand-btn"
          onClick={() => openApp("latch-security")}
          title="Open LATCH Security Gateway"
        >
          <Shield size={13} aria-hidden="true" className="topbar-shield" />
          <span className="topbar-brand">LATCH OS</span>
        </button>
        <span className="topbar-sep" aria-hidden="true">/</span>
        <span className="topbar-org">
          {currentEmployee?.organisation_name ?? "Northstar Meridian Technologies"}
        </span>
      </div>

      <div className="topbar-right">
        <span className="topbar-demo-pill" title="Active authenticated demo session">
          <span className={`topbar-dot ${backendHealthy ? "online" : "offline"}`} aria-hidden="true" />
          <span>{currentEmployee ? `${currentEmployee.name} · ${currentEmployee.role}` : "Connecting..."}</span>
        </span>

        <button
          type="button"
          className={`topbar-icon-btn ${notificationsOpen ? "active" : ""}`}
          onClick={onToggleNotifications}
          aria-expanded={notificationsOpen}
          aria-label="Toggle system notifications"
          title="System notifications"
        >
          <Bell size={13} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
