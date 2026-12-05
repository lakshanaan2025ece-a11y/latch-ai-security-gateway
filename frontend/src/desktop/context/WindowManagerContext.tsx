import { createContext, useCallback, useContext, useEffect, useMemo, useReducer } from "react";
import type { ReactNode } from "react";
import { clampWindowPosition } from "../hooks/useWindowDrag";
import { getAppManifest } from "../registry/appRegistry";
import {
  DESKTOP_LAYOUT,
  DESKTOP_Z_INDEX,
  type DesktopAppId,
  type DesktopContextMenuState,
  type WindowBounds,
  type WindowInstance,
} from "../types/desktop";

interface WindowManagerState {
  windows: WindowInstance[];
  focusedWindowId: string | null;
  nextZIndex: number;
  instanceCounter: number;
  isLauncherOpen: boolean;
  contextMenu: DesktopContextMenuState;
}

type WindowAction =
  | { type: "OPEN_APP"; appId: DesktopAppId }
  | { type: "CLOSE_WINDOW"; windowId: string }
  | { type: "FOCUS_WINDOW"; windowId: string }
  | { type: "MINIMIZE_WINDOW"; windowId: string }
  | { type: "TOGGLE_MAXIMIZE_WINDOW"; windowId: string }
  | { type: "MOVE_WINDOW"; windowId: string; x: number; y: number }
  | { type: "RECLAMP_WINDOWS" }
  | { type: "MINIMIZE_ALL" }
  | { type: "CLOSE_ALL" }
  | { type: "TOGGLE_LAUNCHER" }
  | { type: "CLOSE_LAUNCHER" }
  | { type: "OPEN_CONTEXT_MENU"; x: number; y: number; targetAppId?: DesktopAppId | null }
  | { type: "CLOSE_CONTEXT_MENU" };

const INITIAL_STATE: WindowManagerState = {
  windows: [],
  focusedWindowId: null,
  nextZIndex: DESKTOP_Z_INDEX.WINDOW_BASE + 1,
  instanceCounter: 1,
  isLauncherOpen: false,
  contextMenu: { isOpen: false, x: 0, y: 0, targetAppId: null },
};

function computeInitialBounds(appId: DesktopAppId, openCount: number): WindowBounds {
  const manifest = getAppManifest(appId);
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const usableHeight = Math.max(360, vh - DESKTOP_LAYOUT.TASKBAR_HEIGHT);

  const width = Math.min(manifest.defaultSize.width, Math.max(manifest.minSize.width, vw - 48));
  const height = Math.min(manifest.defaultSize.height, Math.max(manifest.minSize.height, usableHeight - 40));

  const cascadeOffset = (openCount % 7) * 28;
  const rawX = Math.max(24, Math.round((vw - width) / 2) + cascadeOffset - 40);
  const rawY = Math.max(20, Math.round((usableHeight - height) / 2) + cascadeOffset - 40);
  const clamped = clampWindowPosition(rawX, rawY, width);

  return { x: clamped.x, y: clamped.y, width, height };
}

function normalizeZIndices(windows: WindowInstance[], focusId: string | null): { windows: WindowInstance[]; nextZIndex: number } {
  const sorted = [...windows].sort((a, b) => a.zIndex - b.zIndex);
  let cursor = DESKTOP_Z_INDEX.WINDOW_BASE;
  const map = new Map<string, number>();
  for (const win of sorted) {
    if (win.windowId !== focusId) {
      map.set(win.windowId, cursor++);
    }
  }
  if (focusId && windows.some((w) => w.windowId === focusId)) {
    map.set(focusId, cursor++);
  }
  return {
    windows: windows.map((w) => ({ ...w, zIndex: map.get(w.windowId) ?? DESKTOP_Z_INDEX.WINDOW_BASE })),
    nextZIndex: cursor,
  };
}

function assignTopZIndex(
  windows: WindowInstance[],
  targetId: string,
  nextZIndex: number
): { windows: WindowInstance[]; nextZIndex: number } {
  if (nextZIndex >= DESKTOP_Z_INDEX.WINDOW_MAX) {
    return normalizeZIndices(windows, targetId);
  }
  return {
    windows: windows.map((w) => (w.windowId === targetId ? { ...w, zIndex: nextZIndex } : w)),
    nextZIndex: nextZIndex + 1,
  };
}

function findTopVisibleWindowId(windows: WindowInstance[]): string | null {
  const visible = windows.filter((w) => !w.isMinimized);
  if (visible.length === 0) return null;
  return visible.reduce((top, curr) => (curr.zIndex > top.zIndex ? curr : top)).windowId;
}

function windowReducer(state: WindowManagerState, action: WindowAction): WindowManagerState {
  switch (action.type) {
    case "OPEN_APP": {
      const manifest = getAppManifest(action.appId);
      const existing = !manifest.allowMultiple
        ? state.windows.find((w) => w.appId === action.appId)
        : undefined;

      if (existing) {
        const restored = state.windows.map((w) =>
          w.windowId === existing.windowId ? { ...w, isMinimized: false } : w
        );
        const stacked = assignTopZIndex(restored, existing.windowId, state.nextZIndex);
        return {
          ...state,
          windows: stacked.windows,
          focusedWindowId: existing.windowId,
          nextZIndex: stacked.nextZIndex,
          isLauncherOpen: false,
          contextMenu: { ...state.contextMenu, isOpen: false },
        };
      }

      const windowId = `${manifest.id}-${state.instanceCounter}`;
      const bounds = computeInitialBounds(manifest.id, state.windows.length);
      const created: WindowInstance = {
        windowId,
        appId: manifest.id,
        title: manifest.name,
        bounds,
        restoreBounds: null,
        zIndex: state.nextZIndex,
        isMinimized: false,
        isMaximized: false,
      };
      const appended = [...state.windows, created];
      const stacked =
        state.nextZIndex >= DESKTOP_Z_INDEX.WINDOW_MAX
          ? normalizeZIndices(appended, windowId)
          : { windows: appended, nextZIndex: state.nextZIndex + 1 };

      return {
        ...state,
        windows: stacked.windows,
        focusedWindowId: windowId,
        nextZIndex: stacked.nextZIndex,
        instanceCounter: state.instanceCounter + 1,
        isLauncherOpen: false,
        contextMenu: { ...state.contextMenu, isOpen: false },
      };
    }

    case "CLOSE_WINDOW": {
      const remaining = state.windows.filter((w) => w.windowId !== action.windowId);
      const nextFocused =
        state.focusedWindowId === action.windowId
          ? findTopVisibleWindowId(remaining)
          : state.focusedWindowId;
      return {
        ...state,
        windows: remaining,
        focusedWindowId: nextFocused,
      };
    }

    case "FOCUS_WINDOW": {
      const target = state.windows.find((w) => w.windowId === action.windowId);
      if (!target) return state;
      const unminimized = state.windows.map((w) =>
        w.windowId === action.windowId ? { ...w, isMinimized: false } : w
      );
      const stacked = assignTopZIndex(unminimized, action.windowId, state.nextZIndex);
      return {
        ...state,
        windows: stacked.windows,
        focusedWindowId: action.windowId,
        nextZIndex: stacked.nextZIndex,
        isLauncherOpen: false,
        contextMenu: { ...state.contextMenu, isOpen: false },
      };
    }

    case "MINIMIZE_WINDOW": {
      const updated = state.windows.map((w) =>
        w.windowId === action.windowId ? { ...w, isMinimized: true } : w
      );
      const nextFocused =
        state.focusedWindowId === action.windowId
          ? findTopVisibleWindowId(updated)
          : state.focusedWindowId;
      return {
        ...state,
        windows: updated,
        focusedWindowId: nextFocused,
      };
    }

    case "TOGGLE_MAXIMIZE_WINDOW": {
      const target = state.windows.find((w) => w.windowId === action.windowId);
      if (!target) return state;

      const updated = state.windows.map((w) => {
        if (w.windowId !== action.windowId) return w;
        if (!w.isMaximized) {
          return {
            ...w,
            isMaximized: true,
            isMinimized: false,
            restoreBounds: { ...w.bounds },
          };
        }
        const restoredBounds = w.restoreBounds ?? w.bounds;
        const clamped = clampWindowPosition(restoredBounds.x, restoredBounds.y, restoredBounds.width);
        return {
          ...w,
          isMaximized: false,
          bounds: { ...restoredBounds, x: clamped.x, y: clamped.y },
          restoreBounds: null,
        };
      });

      const stacked = assignTopZIndex(updated, action.windowId, state.nextZIndex);
      return {
        ...state,
        windows: stacked.windows,
        focusedWindowId: action.windowId,
        nextZIndex: stacked.nextZIndex,
      };
    }

    case "MOVE_WINDOW": {
      return {
        ...state,
        windows: state.windows.map((w) =>
          w.windowId === action.windowId && !w.isMaximized
            ? { ...w, bounds: { ...w.bounds, x: action.x, y: action.y } }
            : w
        ),
      };
    }

    case "RECLAMP_WINDOWS": {
      return {
        ...state,
        windows: state.windows.map((w) => {
          if (w.isMaximized) return w;
          const clamped = clampWindowPosition(w.bounds.x, w.bounds.y, w.bounds.width);
          return { ...w, bounds: { ...w.bounds, x: clamped.x, y: clamped.y } };
        }),
      };
    }

    case "MINIMIZE_ALL": {
      return {
        ...state,
        windows: state.windows.map((w) => ({ ...w, isMinimized: true })),
        focusedWindowId: null,
        contextMenu: { ...state.contextMenu, isOpen: false },
      };
    }

    case "CLOSE_ALL": {
      return {
        ...state,
        windows: [],
        focusedWindowId: null,
        contextMenu: { ...state.contextMenu, isOpen: false },
      };
    }

    case "TOGGLE_LAUNCHER":
      return {
        ...state,
        isLauncherOpen: !state.isLauncherOpen,
        contextMenu: { ...state.contextMenu, isOpen: false },
      };

    case "CLOSE_LAUNCHER":
      return state.isLauncherOpen ? { ...state, isLauncherOpen: false } : state;

    case "OPEN_CONTEXT_MENU":
      return {
        ...state,
        isLauncherOpen: false,
        contextMenu: { isOpen: true, x: action.x, y: action.y, targetAppId: action.targetAppId ?? null },
      };

    case "CLOSE_CONTEXT_MENU":
      return state.contextMenu.isOpen
        ? { ...state, contextMenu: { ...state.contextMenu, isOpen: false } }
        : state;

    default:
      return state;
  }
}

interface WindowManagerContextValue {
  windows: WindowInstance[];
  focusedWindowId: string | null;
  isLauncherOpen: boolean;
  contextMenu: DesktopContextMenuState;
  openApp: (appId: DesktopAppId) => void;
  closeWindow: (windowId: string) => void;
  focusWindow: (windowId: string) => void;
  minimizeWindow: (windowId: string) => void;
  toggleMaximizeWindow: (windowId: string) => void;
  moveWindow: (windowId: string, x: number, y: number) => void;
  minimizeAllWindows: () => void;
  closeAllWindows: () => void;
  toggleLauncher: () => void;
  closeLauncher: () => void;
  openContextMenu: (x: number, y: number, targetAppId?: DesktopAppId | null) => void;
  closeContextMenu: () => void;
}

const WindowManagerContext = createContext<WindowManagerContextValue | null>(null);

export function WindowManagerProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(windowReducer, INITIAL_STATE);

  useEffect(() => {
    const onResize = () => dispatch({ type: "RECLAMP_WINDOWS" });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const openApp = useCallback((appId: DesktopAppId) => dispatch({ type: "OPEN_APP", appId }), []);
  const closeWindow = useCallback((windowId: string) => dispatch({ type: "CLOSE_WINDOW", windowId }), []);
  const focusWindow = useCallback((windowId: string) => dispatch({ type: "FOCUS_WINDOW", windowId }), []);
  const minimizeWindow = useCallback((windowId: string) => dispatch({ type: "MINIMIZE_WINDOW", windowId }), []);
  const toggleMaximizeWindow = useCallback(
    (windowId: string) => dispatch({ type: "TOGGLE_MAXIMIZE_WINDOW", windowId }),
    []
  );
  const moveWindow = useCallback(
    (windowId: string, x: number, y: number) => dispatch({ type: "MOVE_WINDOW", windowId, x, y }),
    []
  );
  const minimizeAllWindows = useCallback(() => dispatch({ type: "MINIMIZE_ALL" }), []);
  const closeAllWindows = useCallback(() => dispatch({ type: "CLOSE_ALL" }), []);
  const toggleLauncher = useCallback(() => dispatch({ type: "TOGGLE_LAUNCHER" }), []);
  const closeLauncher = useCallback(() => dispatch({ type: "CLOSE_LAUNCHER" }), []);
  const openContextMenu = useCallback(
    (x: number, y: number, targetAppId?: DesktopAppId | null) =>
      dispatch({ type: "OPEN_CONTEXT_MENU", x, y, targetAppId }),
    []
  );
  const closeContextMenu = useCallback(() => dispatch({ type: "CLOSE_CONTEXT_MENU" }), []);

  const value = useMemo<WindowManagerContextValue>(
    () => ({
      windows: state.windows,
      focusedWindowId: state.focusedWindowId,
      isLauncherOpen: state.isLauncherOpen,
      contextMenu: state.contextMenu,
      openApp,
      closeWindow,
      focusWindow,
      minimizeWindow,
      toggleMaximizeWindow,
      moveWindow,
      minimizeAllWindows,
      closeAllWindows,
      toggleLauncher,
      closeLauncher,
      openContextMenu,
      closeContextMenu,
    }),
    [
      state,
      openApp,
      closeWindow,
      focusWindow,
      minimizeWindow,
      toggleMaximizeWindow,
      moveWindow,
      minimizeAllWindows,
      closeAllWindows,
      toggleLauncher,
      closeLauncher,
      openContextMenu,
      closeContextMenu,
    ]
  );

  return <WindowManagerContext.Provider value={value}>{children}</WindowManagerContext.Provider>;
}

export function useWindowManager(): WindowManagerContextValue {
  const ctx = useContext(WindowManagerContext);
  if (!ctx) {
    throw new Error("useWindowManager must be used within WindowManagerProvider");
  }
  return ctx;
}
