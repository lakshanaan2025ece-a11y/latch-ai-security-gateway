import type { ComponentType } from "react";

export type DesktopAppId =
  | "work-agent"
  | "latch-security"
  | "settings"
  | "gmail"
  | "drive"
  | "browser"
  | "database"
  | "payments";

export interface WindowSize {
  width: number;
  height: number;
}

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AppIconProps {
  size?: number;
  className?: string;
}

export interface AppManifest {
  id: DesktopAppId;
  name: string;
  shortName: string;
  description: string;
  category: "Assistant" | "Communication" | "Storage" | "Web" | "Data" | "Finance" | "Security" | "System";
  accentColor: string;
  icon: ComponentType<AppIconProps>;
  component: ComponentType<{ windowId: string }>;
  defaultSize: WindowSize;
  minSize: WindowSize;
  allowMultiple: boolean;
}

export interface WindowInstance {
  windowId: string;
  appId: DesktopAppId;
  title: string;
  bounds: WindowBounds;
  restoreBounds: WindowBounds | null;
  zIndex: number;
  isMinimized: boolean;
  isMaximized: boolean;
}

export interface DesktopContextMenuState {
  isOpen: boolean;
  x: number;
  y: number;
  targetAppId?: DesktopAppId | null;
}

/**
 * Centralized desktop z-index layering hierarchy.
 * Application windows remain strictly within [WINDOW_BASE, WINDOW_MAX] so they
 * can never overlap the Top Bar, Taskbar/Dock, App Launcher, or desktop-level overlays.
 */
export const DESKTOP_Z_INDEX = {
  BACKGROUND: 0,
  DESKTOP_ICONS: 10,
  PEOPLE_PANEL: 20,
  WINDOW_BASE: 100,
  WINDOW_MAX: 899,
  TOP_BAR: 950,
  TASKBAR: 1000,
  LAUNCHER: 1100,
  CONTEXT_MENU: 1150,
  MODAL_OVERLAY: 1200,
} as const;

export const DESKTOP_LAYOUT = {
  TOP_BAR_HEIGHT: 32,
  TASKBAR_HEIGHT: 60,
  PEOPLE_PANEL_WIDTH: 276,
  MIN_VISIBLE_TITLEBAR_X: 120,
  MIN_VISIBLE_TITLEBAR_Y: 40,
} as const;
