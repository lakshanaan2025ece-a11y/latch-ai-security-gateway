import { useCallback, useEffect, useState } from "react";
import { useSession } from "../../shared/context/SessionContext";
import type { SettingsPayload } from "../../types/latch";
import { SettingsSidebar } from "./components/SettingsSidebar";
import { AboutSettings } from "./sections/AboutSettings";
import { AgentSettings } from "./sections/AgentSettings";
import { OrganisationSettings } from "./sections/OrganisationSettings";
import { PersonalSettings } from "./sections/PersonalSettings";
import { SecuritySettings } from "./sections/SecuritySettings";
import { SystemSettings } from "./sections/SystemSettings";
import { settingsApi } from "./services/settingsApi";
import type { SettingsSectionId } from "./types/settings";
import "./styles/settings.css";

const SECTION_TITLES: Record<SettingsSectionId, { title: string; subtitle: string }> = {
  personal: { title: "Personal", subtitle: "Account, profile, appearance, notifications, and region" },
  system: { title: "System", subtitle: "Desktop, dock, windows, keyboard shortcuts, and demo storage" },
  agent: { title: "AI & Agents", subtitle: "Work Agent preferences, model provider status, and tool scope" },
  security: { title: "Security & Privacy", subtitle: "Deterministic policies, approval thresholds, sessions, and audit" },
  organization: { title: "Organisation", subtitle: "Organisation profile, members, roles, applications, and integrations" },
  about: { title: "About LATCH", subtitle: "System version, gateway health, and API documentation" },
};

export function SettingsApp({ windowId }: { windowId?: string }) {
  const { currentEmployee, backendHealthy, dataVersion, notifyDataChanged, applyUiPreferences, resetDemo } =
    useSession();
  const [section, setSection] = useState<SettingsSectionId>("personal");
  const [searchQuery, setSearchQuery] = useState("");
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await settingsApi.getSettings();
      setData(res);
      setFeedback(null);
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Failed to load settings" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (currentEmployee) {
      void loadSettings();
    }
  }, [currentEmployee, dataVersion, loadSettings]);

  async function handleSavePersonal(patch: Parameters<typeof settingsApi.updatePersonal>[0]) {
    setSaving(true);
    setFeedback(null);
    try {
      await settingsApi.updatePersonal(patch);
      applyUiPreferences({
        theme: patch.theme,
        accent_color: patch.accent_color,
        density: patch.density,
      });
      await loadSettings();
      setFeedback({ kind: "info", text: "Personal settings saved." });
      notifyDataChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Could not save personal settings" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSystem(patch: Parameters<typeof settingsApi.updateSystem>[0]) {
    setSaving(true);
    setFeedback(null);
    try {
      await settingsApi.updateSystem(patch);
      applyUiPreferences({
        show_desktop_icons: patch.show_desktop_icons,
        show_taskbar_clock: patch.show_taskbar_clock,
      });
      await loadSettings();
      setFeedback({ kind: "info", text: "System preferences saved." });
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Could not save system preferences" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAgent(patch: Parameters<typeof settingsApi.updateAgent>[0]) {
    setSaving(true);
    setFeedback(null);
    try {
      await settingsApi.updateAgent(patch);
      await loadSettings();
      setFeedback({ kind: "info", text: "Work Agent settings saved." });
      notifyDataChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Could not save agent settings" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveThreshold(usd: number) {
    if (usd < 50 || usd > 50000) {
      setFeedback({ kind: "error", text: "Approval threshold must be between $50 and $50,000 USD." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await settingsApi.updateSecurityThreshold(usd);
      await loadSettings();
      setFeedback({
        kind: "info",
        text: `Payment approval threshold updated to $${res.approval_threshold_usd.toLocaleString()} USD (audit logged).`,
      });
      notifyDataChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Security update denied by backend" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOrgName(name: string) {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await settingsApi.updateOrganizationName(name);
      await loadSettings();
      setFeedback({ kind: "info", text: `Organisation name updated to "${res.name}" (audit logged).` });
      notifyDataChanged();
    } catch (err) {
      setFeedback({ kind: "error", text: err instanceof Error ? err.message : "Organisation update denied by backend" });
    } finally {
      setSaving(false);
    }
  }

  const header = SECTION_TITLES[section];

  return (
    <div className="os-set-shell" data-window-id={windowId}>
      <SettingsSidebar
        activeSection={section}
        searchQuery={searchQuery}
        userName={data?.personal.display_name ?? currentEmployee?.name ?? "User"}
        userRole={data?.personal.role ?? currentEmployee?.role ?? "..."}
        onSearchChange={setSearchQuery}
        onSelectSection={(next) => {
          setSection(next);
          setFeedback(null);
        }}
      />

      <div className="os-set-main">
        <header className="os-set-header">
          <h1 className="os-set-title">{header.title}</h1>
          <p className="os-set-subtitle">{header.subtitle}</p>
        </header>

        {feedback && (
          <div
            className={`alert ${feedback.kind === "error" ? "alert-error" : "alert-info"}`}
            role={feedback.kind === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            {feedback.text}
          </div>
        )}

        {loading && !data ? (
          <div className="os-set-loading" role="status" aria-live="polite">
            Loading persisted settings...
          </div>
        ) : !data ? (
          <div className="alert alert-error" role="alert">
            Unable to load settings from backend.
          </div>
        ) : (
          <div className="os-set-body">
            {section === "personal" && (
              <PersonalSettings
                key={`${data.personal.employee_id}-${data.personal.display_name}`}
                personal={data.personal}
                saving={saving}
                onSave={handleSavePersonal}
              />
            )}
            {section === "system" && data.system && (
              <SystemSettings
                system={data.system}
                saving={saving}
                onSaveSystem={handleSaveSystem}
                onConfirmResetDemo={async () => {
                  setSaving(true);
                  try {
                    await resetDemo();
                    await loadSettings();
                    setFeedback({ kind: "info", text: "Demo environment reset to seeded state." });
                  } finally {
                    setSaving(false);
                  }
                }}
              />
            )}
            {section === "agent" && (
              <AgentSettings
                key={`${data.agent.agent_id}-${data.agent.name}`}
                agent={data.agent}
                saving={saving}
                onSaveAgent={handleSaveAgent}
              />
            )}
            {section === "security" && (
              <SecuritySettings
                key={String(data.security.approval_threshold_usd)}
                security={data.security}
                role={data.personal.role}
                saving={saving}
                onSaveThreshold={handleSaveThreshold}
              />
            )}
            {section === "organization" && (
              <OrganisationSettings
                key={data.organization.name}
                organization={data.organization}
                integrations={data.integrations}
                saving={saving}
                onSaveOrgName={handleSaveOrgName}
              />
            )}
            {section === "about" && (
              <AboutSettings
                about={
                  data.about ?? {
                    product_name: "LATCH — AI Agent Security Gateway",
                    version: "0.6.0-demo",
                    backend_status: backendHealthy ? "ok" : "offline",
                    gateway_mode: "Fail-Closed Deterministic",
                    docs_url: "/docs",
                  }
                }
                backendHealthy={backendHealthy}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
