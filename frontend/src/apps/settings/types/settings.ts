export type SettingsSectionId =
  | "personal"
  | "system"
  | "agent"
  | "security"
  | "organization"
  | "about";

export interface SettingsSearchEntry {
  id: string;
  section: SettingsSectionId;
  sectionLabel: string;
  title: string;
  description: string;
  keywords: string;
}

export const SETTINGS_SEARCH_INDEX: readonly SettingsSearchEntry[] = [
  { id: "account", section: "personal", sectionLabel: "Personal", title: "Account & Profile", description: "Display name, email, employee ID, and active role", keywords: "account profile name email identity role" },
  { id: "appearance", section: "personal", sectionLabel: "Personal", title: "Appearance", description: "Dark, Light, High Contrast theme, accent colour, and density", keywords: "theme dark light contrast accent color density ui" },
  { id: "notifications", section: "personal", sectionLabel: "Personal", title: "Notifications", description: "Security alerts, approval notifications, Work Agent and system alerts", keywords: "notifications alerts bells approvals" },
  { id: "region", section: "personal", sectionLabel: "Personal", title: "Language & Region", description: "Language, date format, time format, and time zone", keywords: "language region date time timezone locale" },
  { id: "desktop-dock", section: "system", sectionLabel: "System", title: "Desktop & Dock", description: "Desktop icon visibility and taskbar clock preferences", keywords: "desktop dock icons taskbar clock" },
  { id: "windows", section: "system", sectionLabel: "System", title: "Windows & Multitasking", description: "Window focus, minimize state preservation, and restore rules", keywords: "windows multitasking focus minimize restore" },
  { id: "shortcuts", section: "system", sectionLabel: "System", title: "Keyboard Shortcuts", description: "Supported keyboard navigation and window shortcuts", keywords: "keyboard shortcuts esc enter hotkeys" },
  { id: "storage", section: "system", sectionLabel: "System", title: "Storage & Data", description: "Local SQLite demo database stats and confirmed demo reset", keywords: "storage data sqlite reset demo" },
  { id: "work-agent", section: "agent", sectionLabel: "AI & Agents", title: "Work Agent & Behaviour", description: "Agent status, name, description, verbosity, and confirmation hints", keywords: "agent work assistant verbosity autonomy" },
  { id: "provider", section: "agent", sectionLabel: "AI & Agents", title: "Model Provider", description: "Deterministic mock provider and external LLM connection status", keywords: "model provider gemini llm mock api" },
  { id: "tools", section: "agent", sectionLabel: "AI & Agents", title: "Tool Permissions & History", description: "Protected tools bound to your agent and task execution count", keywords: "tools permissions history runs" },
  { id: "policies", section: "security", sectionLabel: "Security & Privacy", title: "Security Policies", description: "Deterministic policy rules (POL-001..POL-012) and fail-closed enforcement", keywords: "security policies rules fail-closed rbac" },
  { id: "approvals", section: "security", sectionLabel: "Security & Privacy", title: "Approval Rules & Delegations", description: "Payment approval threshold (USD), SHA-256 binding, and delegations", keywords: "approval threshold payment delegation sha256" },
  { id: "sessions", section: "security", sectionLabel: "Security & Privacy", title: "Sessions & Audit Retention", description: "Server-side session tokens and append-only SQLite audit information", keywords: "sessions access audit retention sqlite triggers" },
  { id: "org-profile", section: "organization", sectionLabel: "Organisation", title: "Organisation Profile & Members", description: "Organisation name, domain, members, roles, and department teams", keywords: "organisation organization members roles teams directory" },
  { id: "integrations", section: "organization", sectionLabel: "Organisation", title: "Applications & Integrations", description: "Installed LATCH apps and honest backend integration statuses", keywords: "applications apps integrations siem gemini" },
  { id: "about", section: "about", sectionLabel: "About LATCH", title: "About LATCH", description: "Application version, backend health, gateway mode, and API docs", keywords: "about version status docs health" },
] as const;
