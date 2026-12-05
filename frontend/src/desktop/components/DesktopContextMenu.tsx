import { useWindowManager } from "../context/WindowManagerContext";
import { getAppManifest } from "../registry/appRegistry";
import { DESKTOP_Z_INDEX } from "../types/desktop";

interface DesktopContextMenuProps {
  onSwitchToClassic: () => void;
  onResetIconPositions: () => void;
  onTogglePeoplePanel: () => void;
  peoplePanelOpen: boolean;
}

export function DesktopContextMenu({
  onSwitchToClassic,
  onResetIconPositions,
  onTogglePeoplePanel,
  peoplePanelOpen,
}: DesktopContextMenuProps) {
  const {
    contextMenu,
    windows,
    openApp,
    focusWindow,
    minimizeAllWindows,
    closeAllWindows,
    closeContextMenu,
  } = useWindowManager();

  if (!contextMenu.isOpen) return null;

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = Math.min(contextMenu.x, Math.max(8, vw - 230));
  const top = Math.min(contextMenu.y, Math.max(8, vh - 260));

  const targetManifest = contextMenu.targetAppId ? getAppManifest(contextMenu.targetAppId) : null;
  const existingTargetWindow = targetManifest
    ? windows.find((w) => w.appId === targetManifest.id)
    : undefined;

  return (
    <div
      className="desktop-context-menu"
      style={{ left, top, zIndex: DESKTOP_Z_INDEX.CONTEXT_MENU }}
      role="menu"
      aria-label={targetManifest ? `${targetManifest.name} actions` : "Desktop actions"}
      onClick={(e) => e.stopPropagation()}
    >
      {targetManifest ? (
        <>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => openApp(targetManifest.id)}
          >
            Open {targetManifest.name}
          </button>
          {existingTargetWindow && (
            <button
              type="button"
              role="menuitem"
              className="context-menu-item"
              onClick={() => focusWindow(existingTargetWindow.windowId)}
            >
              Bring Window to Front
            </button>
          )}
          <div className="context-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              closeContextMenu();
              onResetIconPositions();
            }}
          >
            Reset Icon Layout
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => openApp("work-agent")}
          >
            Open Work Agent
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => openApp("latch-security")}
          >
            Open LATCH Security
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => openApp("settings")}
          >
            Desktop Settings
          </button>
          <div className="context-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              closeContextMenu();
              onResetIconPositions();
            }}
          >
            Reset Desktop Icon Layout
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              closeContextMenu();
              onTogglePeoplePanel();
            }}
          >
            {peoplePanelOpen ? "Hide People Panel" : "Show People Panel"}
          </button>
          <div className="context-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            disabled={windows.length === 0}
            onClick={minimizeAllWindows}
          >
            Minimize All Windows
          </button>
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            disabled={windows.length === 0}
            onClick={closeAllWindows}
          >
            Close All Windows
          </button>
          <div className="context-menu-divider" />
          <button
            type="button"
            role="menuitem"
            className="context-menu-item"
            onClick={() => {
              closeContextMenu();
              onSwitchToClassic();
            }}
          >
            Open Classic Workspace
          </button>
        </>
      )}
    </div>
  );
}
