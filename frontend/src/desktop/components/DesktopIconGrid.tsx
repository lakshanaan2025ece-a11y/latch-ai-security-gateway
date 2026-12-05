import { useEffect, useMemo, useState } from "react";
import { useSession } from "../../shared/context/SessionContext";
import { useWindowManager } from "../context/WindowManagerContext";
import { APP_REGISTRY } from "../registry/appRegistry";
import { DESKTOP_LAYOUT, DESKTOP_Z_INDEX, type DesktopAppId } from "../types/desktop";
import { DesktopIcon } from "./DesktopIcon";

interface DesktopIconGridProps {
  clearSelectionSignal: number;
  resetPositionsSignal: number;
  peoplePanelOpen: boolean;
}

type IconPositionMap = Record<DesktopAppId, { x: number; y: number }>;

const CELL_W = 104;
const CELL_H = 104;
const ORIGIN_X = 20;
const ORIGIN_Y = 20;
const ICON_WIDTH = 92;
const ICON_HEIGHT = 92;

function storageKeyFor(employeeId?: string): string {
  return `latch_desktop_icon_positions_${employeeId ?? "default"}`;
}

export function computeDefaultIconPositions(): IconPositionMap {
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const usableH = Math.max(360, vh - DESKTOP_LAYOUT.TOP_BAR_HEIGHT - DESKTOP_LAYOUT.TASKBAR_HEIGHT - 32);
  const rowsPerCol = Math.max(3, Math.floor(usableH / CELL_H));
  const map = {} as IconPositionMap;
  APP_REGISTRY.forEach((manifest, index) => {
    const col = Math.floor(index / rowsPerCol);
    const row = index % rowsPerCol;
    map[manifest.id] = {
      x: ORIGIN_X + col * CELL_W,
      y: ORIGIN_Y + row * CELL_H,
    };
  });
  return map;
}

function loadSavedPositions(employeeId?: string): IconPositionMap {
  const defaults = computeDefaultIconPositions();
  try {
    const raw = window.localStorage.getItem(storageKeyFor(employeeId));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<IconPositionMap>;
    const merged = { ...defaults };
    for (const manifest of APP_REGISTRY) {
      const pos = parsed[manifest.id];
      if (pos && typeof pos.x === "number" && typeof pos.y === "number") {
        merged[manifest.id] = { x: pos.x, y: pos.y };
      }
    }
    return merged;
  } catch {
    return defaults;
  }
}

function clampIconPosition(x: number, y: number, peoplePanelOpen: boolean): { x: number; y: number } {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const rightReserve = peoplePanelOpen && vw >= 960 ? DESKTOP_LAYOUT.PEOPLE_PANEL_WIDTH + 24 : 16;
  const maxX = Math.max(ORIGIN_X, vw - rightReserve - ICON_WIDTH);
  const maxY = Math.max(
    ORIGIN_Y,
    vh - DESKTOP_LAYOUT.TOP_BAR_HEIGHT - DESKTOP_LAYOUT.TASKBAR_HEIGHT - ICON_HEIGHT - 16
  );
  return {
    x: Math.round(Math.min(Math.max(x, 8), maxX)),
    y: Math.round(Math.min(Math.max(y, 8), maxY)),
  };
}

export function DesktopIconGrid({
  clearSelectionSignal,
  resetPositionsSignal,
  peoplePanelOpen,
}: DesktopIconGridProps) {
  const { windows, openApp, openContextMenu } = useWindowManager();
  const { currentEmployee, showDesktopIcons } = useSession();
  const employeeId = currentEmployee?.employee_id;

  const [positions, setPositions] = useState<IconPositionMap>(() => loadSavedPositions(employeeId));
  const [selectedState, setSelectedState] = useState<{ appId: DesktopAppId | null; signal: number }>({
    appId: null,
    signal: clearSelectionSignal,
  });

  useEffect(() => {
    setPositions(loadSavedPositions(employeeId));
  }, [employeeId]);

  useEffect(() => {
    if (resetPositionsSignal === 0) return;
    const defaults = computeDefaultIconPositions();
    setPositions(defaults);
    try {
      window.localStorage.removeItem(storageKeyFor(employeeId));
    } catch {
      // ignore storage errors
    }
  }, [resetPositionsSignal, employeeId]);

  const clampedPositions = useMemo(() => {
    const out = {} as IconPositionMap;
    for (const manifest of APP_REGISTRY) {
      const p = positions[manifest.id] ?? { x: ORIGIN_X, y: ORIGIN_Y };
      out[manifest.id] = clampIconPosition(p.x, p.y, peoplePanelOpen);
    }
    return out;
  }, [positions, peoplePanelOpen]);

  if (!showDesktopIcons) return null;

  const selectedAppId = selectedState.signal === clearSelectionSignal ? selectedState.appId : null;

  function handleMoveIcon(appId: DesktopAppId, rawX: number, rawY: number, commit: boolean) {
    const targetX = commit ? Math.round((rawX - ORIGIN_X) / 26) * 26 + ORIGIN_X : rawX;
    const targetY = commit ? Math.round((rawY - ORIGIN_Y) / 26) * 26 + ORIGIN_Y : rawY;
    const clamped = clampIconPosition(targetX, targetY, peoplePanelOpen);
    setPositions((prev) => {
      const next = { ...prev, [appId]: clamped };
      if (commit) {
        try {
          window.localStorage.setItem(storageKeyFor(employeeId), JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  }

  return (
    <section
      className="desktop-icon-canvas"
      style={{ zIndex: DESKTOP_Z_INDEX.DESKTOP_ICONS }}
      aria-label="Desktop applications"
    >
      {APP_REGISTRY.map((manifest) => {
        const isOpen = windows.some((w) => w.appId === manifest.id);
        return (
          <DesktopIcon
            key={manifest.id}
            manifest={manifest}
            position={clampedPositions[manifest.id]}
            isSelected={selectedAppId === manifest.id}
            isOpen={isOpen}
            onSelect={() => setSelectedState({ appId: manifest.id, signal: clearSelectionSignal })}
            onOpen={() => openApp(manifest.id)}
            onMove={(x, y, commit) => handleMoveIcon(manifest.id, x, y, commit)}
            onContextMenu={(x, y) => openContextMenu(x, y, manifest.id)}
          />
        );
      })}
    </section>
  );
}
