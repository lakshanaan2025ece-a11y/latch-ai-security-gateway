import { useEffect, useState } from "react";
import { Bell, LayoutGrid, Layers, RotateCcw, Settings, ShieldCheck, Users } from "lucide-react";
import { useSession } from "../../shared/context/SessionContext";
import { useWindowManager } from "../context/WindowManagerContext";
import { getAppManifest } from "../registry/appRegistry";
import { DESKTOP_LAYOUT, DESKTOP_Z_INDEX } from "../types/desktop";

interface TaskbarProps {
  onSwitchToClassic: () => void;
  peoplePanelOpen: boolean;
  onTogglePeoplePanel: () => void;
  notificationsOpen: boolean;
  onToggleNotifications: () => void;
}

export function Taskbar({
  onSwitchToClassic,
  peoplePanelOpen,
  onTogglePeoplePanel,
  notificationsOpen,
  onToggleNotifications,
}: TaskbarProps) {
  const {
    windows,
    focusedWindowId,
    isLauncherOpen,
    toggleLauncher,
    openApp,
    focusWindow,
    minimizeWindow,
  } = useWindowManager();

  const { currentEmployee, backendHealthy, showTaskbarClock, resetDemo } = useSession();

  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const clock = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const dateLabel = now.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });

  return (
    <footer
      className="desktop-taskbar"
      style={{ height: DESKTOP_LAYOUT.TASKBAR_HEIGHT, zIndex: DESKTOP_Z_INDEX.TASKBAR }}
      aria-label="Desktop dock"
    >
      <div className="desktop-dock-pill" onClick={(e) => e.stopPropagation()}>
        <div className="taskbar-left">
          <button
            type="button"
            className={`taskbar-launcher-btn ${isLauncherOpen ? "active" : ""}`}
            onClick={() => toggleLauncher()}
            aria-expanded={isLauncherOpen}
            aria-label="Open application launcher"
          >
            <LayoutGrid size={15} aria-hidden="true" />
            <span>Apps</span>
          </button>
        </div>

        <div className="dock-divider" aria-hidden="true" />

        <div
          className="taskbar-windows"
          role={windows.length > 0 ? "list" : "group"}
          aria-label="Open application windows"
        >
          {windows.length === 0 ? (
            <span className="dock-empty-hint">No open windows</span>
          ) : (
            windows.map((win) => {
              const manifest = getAppManifest(win.appId);
              const Icon = manifest.icon;
              const isFocused = focusedWindowId === win.windowId && !win.isMinimized;

              return (
                <button
                  key={win.windowId}
                  type="button"
                  role="listitem"
                  className={`taskbar-window-btn ${isFocused ? "focused" : ""} ${win.isMinimized ? "minimized" : ""}`}
                  onClick={() => {
                    if (isFocused) {
                      minimizeWindow(win.windowId);
                    } else {
                      focusWindow(win.windowId);
                    }
                  }}
                  aria-label={win.isMinimized ? `Restore ${win.title}` : `Focus ${win.title}`}
                  title={win.isMinimized ? `Restore ${win.title}` : win.title}
                >
                  <span className="taskbar-window-icon" style={{ color: manifest.accentColor }}>
                    <Icon size={15} aria-hidden="true" />
                  </span>
                  <span className="taskbar-window-label">{manifest.shortName}</span>
                  <span className="dock-running-indicator" aria-hidden="true" />
                </button>
              );
            })
          )}
        </div>

        <div className="dock-divider" aria-hidden="true" />

        <div className="taskbar-right">
          <button
            type="button"
            className="dock-action-btn"
            onClick={() => openApp("settings")}
            aria-label="Open Settings"
            title="Settings"
          >
            <Settings size={14} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`dock-action-btn ${notificationsOpen ? "active" : ""}`}
            onClick={onToggleNotifications}
            aria-label="Open notifications"
            aria-expanded={notificationsOpen}
            title="Gateway notifications"
          >
            <Bell size={14} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={`dock-user-btn ${peoplePanelOpen ? "active" : ""}`}
            onClick={onTogglePeoplePanel}
            aria-label="Toggle People panel and demo identity switcher"
            aria-pressed={peoplePanelOpen}
            title="Switch demo employee via People panel"
          >
            <Users size={13} aria-hidden="true" />
            <span className="dock-user-name">{currentEmployee?.name ?? "Demo User"}</span>
          </button>

          <button
            type="button"
            className="dock-action-btn"
            onClick={() => void resetDemo()}
            aria-label="Reset demo database"
            title="Reset demo state"
          >
            <RotateCcw size={13} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="dock-classic-btn"
            onClick={onSwitchToClassic}
            title="Open Classic Workspace"
          >
            <Layers size={13} aria-hidden="true" />
            <span>Classic</span>
          </button>

          <span
            role="status"
            className={`taskbar-status-dot ${backendHealthy ? "online" : "offline"}`}
            title={backendHealthy ? "LATCH Gateway Live" : "LATCH Gateway Offline"}
            aria-label={backendHealthy ? "LATCH Gateway Live" : "LATCH Gateway Offline"}
          />

          {showTaskbarClock && (
            <div className="dock-clock-block">
              <span className="taskbar-clock mono">{clock}</span>
              <span className="taskbar-date">{dateLabel}</span>
            </div>
          )}
        </div>
      </div>

      {notificationsOpen && (
        <div
          className="dock-notifications-popover"
          style={{ zIndex: DESKTOP_Z_INDEX.LAUNCHER }}
          role="dialog"
          aria-label="System notifications"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="dock-notif-head">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>LATCH System Status</span>
          </div>
          <div className="dock-notif-body">
            <div className="dock-notif-row">
              <span>Security Gateway</span>
              <span className={`badge ${backendHealthy ? "badge-allow" : "badge-block"}`}>
                {backendHealthy ? "Online" : "Offline"}
              </span>
            </div>
            <div className="dock-notif-row">
              <span>Active Session</span>
              <span className="mono">{currentEmployee?.role ?? "—"}</span>
            </div>
            <div className="dock-notif-row">
              <span>Open Windows</span>
              <span className="mono">{windows.length}</span>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: "100%", justifyContent: "center" }}
            onClick={() => {
              onToggleNotifications();
              openApp("latch-security");
            }}
          >
            Open LATCH Security Center
          </button>
        </div>
      )}
    </footer>
  );
}
