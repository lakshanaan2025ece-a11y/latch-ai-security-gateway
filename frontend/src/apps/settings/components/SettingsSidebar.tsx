import { Bot, Building2, Info, Monitor, Search, Shield, User, X } from "lucide-react";
import { SETTINGS_SEARCH_INDEX, type SettingsSectionId } from "../types/settings";

interface SettingsSidebarProps {
  activeSection: SettingsSectionId;
  searchQuery: string;
  userName: string;
  userRole: string;
  onSearchChange: (q: string) => void;
  onSelectSection: (section: SettingsSectionId) => void;
}

const SIDEBAR_ITEMS: Array<{ id: SettingsSectionId; label: string; icon: typeof User; color: string }> = [
  { id: "personal", label: "Personal", icon: User, color: "#3b82f6" },
  { id: "system", label: "System", icon: Monitor, color: "#64748b" },
  { id: "agent", label: "AI & Agents", icon: Bot, color: "#38bdf8" },
  { id: "security", label: "Security & Privacy", icon: Shield, color: "#22c55e" },
  { id: "organization", label: "Organisation", icon: Building2, color: "#818cf8" },
  { id: "about", label: "About LATCH", icon: Info, color: "#94a3b8" },
];

export function SettingsSidebar({
  activeSection,
  searchQuery,
  userName,
  userRole,
  onSearchChange,
  onSelectSection,
}: SettingsSidebarProps) {
  const q = searchQuery.trim().toLowerCase();
  const matches = q
    ? SETTINGS_SEARCH_INDEX.filter(
        (entry) =>
          entry.title.toLowerCase().includes(q) ||
          entry.description.toLowerCase().includes(q) ||
          entry.keywords.toLowerCase().includes(q) ||
          entry.sectionLabel.toLowerCase().includes(q)
      )
    : [];

  return (
    <aside className="os-set-sidebar" aria-label="Settings navigation">
      <div className="os-set-profile-pill">
        <div className="os-set-avatar" aria-hidden="true">
          {userName.slice(0, 1).toUpperCase()}
        </div>
        <div className="os-set-profile-meta">
          <div className="os-set-profile-name">{userName}</div>
          <div className="os-set-profile-role mono">{userRole}</div>
        </div>
      </div>

      <div className="os-set-search">
        <Search size={13} aria-hidden="true" />
        <label htmlFor="os-settings-search" className="sr-only">
          Search settings
        </label>
        <input
          id="os-settings-search"
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search settings"
        />
        {searchQuery && (
          <button
            type="button"
            className="os-set-search-clear"
            aria-label="Clear settings search"
            onClick={() => onSearchChange("")}
          >
            <X size={12} aria-hidden="true" />
          </button>
        )}
      </div>

      {q ? (
        <div className="os-set-search-results" role="region" aria-label="Matching settings">
          {matches.length === 0 ? (
            <div className="os-set-search-empty">No settings match "{searchQuery}".</div>
          ) : (
            matches.map((m) => (
              <button
                key={m.id}
                type="button"
                className="os-set-search-item"
                onClick={() => {
                  onSelectSection(m.section);
                  onSearchChange("");
                }}
              >
                <div className="os-set-search-item-title">{m.title}</div>
                <div className="os-set-search-item-sub">
                  {m.sectionLabel} · {m.description}
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        <nav className="os-set-nav" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`os-set-nav-btn ${active ? "active" : ""}`}
                onClick={() => onSelectSection(item.id)}
              >
                <span className="os-set-nav-icon" style={{ background: `${item.color}22`, color: item.color }}>
                  <Icon size={14} aria-hidden="true" />
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </aside>
  );
}
