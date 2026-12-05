import { useEffect, useState } from "react";
import { useWindowManager, WindowManagerProvider } from "../context/WindowManagerContext";
import { DESKTOP_LAYOUT } from "../types/desktop";
import { AppLauncher } from "./AppLauncher";
import { DesktopContextMenu } from "./DesktopContextMenu";
import { DesktopIconGrid } from "./DesktopIconGrid";
import { DesktopTopBar } from "./DesktopTopBar";
import { DesktopWallpaper } from "./DesktopWallpaper";
import { PeoplePanel } from "./PeoplePanel";
import { Taskbar } from "./Taskbar";
import { WindowFrame } from "./WindowFrame";
import "../styles/desktop.css";

interface DesktopShellProps {
  onSwitchToClassic: () => void;
}

function DesktopSurface({ onSwitchToClassic }: DesktopShellProps) {
  const { windows, closeLauncher, openContextMenu, closeContextMenu } = useWindowManager();
  const [clearSelectionSignal, setClearSelectionSignal] = useState(0);
  const [resetPositionsSignal, setResetPositionsSignal] = useState(0);
  const [peoplePanelOpen, setPeoplePanelOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 960 : true
  );
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeLauncher();
        closeContextMenu();
        setNotificationsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeLauncher, closeContextMenu]);

  return (
    <div
      className="desktop-os-root"
      onClick={() => {
        closeLauncher();
        closeContextMenu();
        setNotificationsOpen(false);
        setClearSelectionSignal((n) => n + 1);
      }}
      onContextMenu={(e) => {
        const target = e.target as HTMLElement | null;
        if (
          target?.closest(
            ".desktop-window, .desktop-taskbar, .desktop-launcher, .desktop-topbar, .desktop-people-panel, .people-switch-dialog"
          )
        ) {
          return;
        }
        e.preventDefault();
        openContextMenu(e.clientX, e.clientY, null);
      }}
    >
      <DesktopWallpaper />

      <DesktopTopBar
        notificationsOpen={notificationsOpen}
        onToggleNotifications={() => setNotificationsOpen((v) => !v)}
      />

      <main
        className="desktop-stage"
        style={{
          top: DESKTOP_LAYOUT.TOP_BAR_HEIGHT,
          height: `calc(100vh - ${DESKTOP_LAYOUT.TOP_BAR_HEIGHT + DESKTOP_LAYOUT.TASKBAR_HEIGHT}px)`,
        }}
      >
        <DesktopIconGrid
          clearSelectionSignal={clearSelectionSignal}
          resetPositionsSignal={resetPositionsSignal}
          peoplePanelOpen={peoplePanelOpen}
        />

        <PeoplePanel
          isOpen={peoplePanelOpen}
          onToggle={() => setPeoplePanelOpen((v) => !v)}
        />

        {windows.map((win) => (
          <WindowFrame key={win.windowId} win={win} />
        ))}
      </main>

      <AppLauncher />
      <DesktopContextMenu
        onSwitchToClassic={onSwitchToClassic}
        onResetIconPositions={() => setResetPositionsSignal((n) => n + 1)}
        onTogglePeoplePanel={() => setPeoplePanelOpen((v) => !v)}
        peoplePanelOpen={peoplePanelOpen}
      />
      <Taskbar
        onSwitchToClassic={onSwitchToClassic}
        peoplePanelOpen={peoplePanelOpen}
        onTogglePeoplePanel={() => setPeoplePanelOpen((v) => !v)}
        notificationsOpen={notificationsOpen}
        onToggleNotifications={() => setNotificationsOpen((v) => !v)}
      />
    </div>
  );
}

export function DesktopShell({ onSwitchToClassic }: DesktopShellProps) {
  return (
    <WindowManagerProvider>
      <DesktopSurface onSwitchToClassic={onSwitchToClassic} />
    </WindowManagerProvider>
  );
}
