import { useState } from "react";
import { Save } from "lucide-react";
import type { UiAccent, UiDensity, UiTheme } from "../../../shared/context/SessionContext";
import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow, SettingsSegmented, SettingsToggle } from "../components/SettingsPrimitives";

interface PersonalSettingsProps {
  personal: SettingsPayload["personal"];
  saving: boolean;
  onSave: (patch: {
    display_name?: string;
    theme?: UiTheme;
    accent_color?: UiAccent;
    density?: UiDensity;
    notifications_enabled?: boolean;
    notify_security_alerts?: boolean;
    notify_approvals?: boolean;
    notify_work_agent?: boolean;
    notify_system?: boolean;
    language?: "en-US" | "en-GB";
    date_format?: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
    time_format?: "24h" | "12h";
    timezone?: "UTC" | "Asia/Kolkata" | "America/New_York" | "Europe/London";
  }) => Promise<void>;
}

const ACCENTS: Array<{ value: UiAccent; label: string; swatch: string }> = [
  { value: "blue", label: "Blue", swatch: "#3b82f6" },
  { value: "indigo", label: "Indigo", swatch: "#6366f1" },
  { value: "emerald", label: "Emerald", swatch: "#10b981" },
  { value: "slate", label: "Slate", swatch: "#64748b" },
];

export function PersonalSettings({ personal, saving, onSave }: PersonalSettingsProps) {
  const [displayName, setDisplayName] = useState(personal.display_name);

  return (
    <div className="os-set-stack">
      <SettingsGroup title="Account" description="Protected organisational identity fields are managed by your administrator.">
        <SettingsRow title="Account Identifier" control={<span className="mono">{personal.employee_id}</span>} />
        <SettingsRow title="Work Email" control={<span className="mono">{personal.email}</span>} />
        <SettingsRow title="Role & Department" control={<span className="mono">{personal.role} · {personal.department}</span>} />
        <SettingsRow title="Organisation" control={<span>{personal.organisation_name ?? "Northstar Meridian Technologies"}</span>} />
      </SettingsGroup>

      <SettingsGroup title="Profile">
        <SettingsRow
          title="Display Name"
          description="Shown across your LATCH desktop and workspace."
          htmlFor="os-display-name"
          control={
            <form
              className="os-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (displayName.trim()) void onSave({ display_name: displayName.trim() });
              }}
            >
              <input
                id="os-display-name"
                className="input os-input-compact"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                disabled={saving}
              />
              <button type="submit" className="btn btn-primary" disabled={saving || !displayName.trim()}>
                <Save size={13} aria-hidden="true" />
                <span>Save</span>
              </button>
            </form>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Appearance" description="Changes apply immediately across the LATCH desktop shell and applications.">
        <SettingsRow
          title="Theme"
          description="Choose dark navy, light mode, or high contrast."
          control={
            <SettingsSegmented<UiTheme>
              ariaLabel="Interface theme"
              value={personal.theme}
              disabled={saving}
              options={[
                { value: "dark-navy", label: "Dark" },
                { value: "light", label: "Light" },
                { value: "high-contrast", label: "High Contrast" },
              ]}
              onChange={(theme) => void onSave({ theme })}
            />
          }
        />
        <SettingsRow
          title="Accent Colour"
          description="Restrained accent used for active controls and focus indicators."
          control={
            <div className="os-swatch-row" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((acc) => {
                const active = (personal.accent_color ?? "blue") === acc.value;
                return (
                  <button
                    key={acc.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={`Accent ${acc.label}`}
                    className={`os-swatch-btn ${active ? "active" : ""}`}
                    style={{ background: acc.swatch }}
                    disabled={saving}
                    onClick={() => void onSave({ accent_color: acc.value })}
                  />
                );
              })}
            </div>
          }
        />
        <SettingsRow
          title="Interface Density"
          control={
            <SettingsSegmented<UiDensity>
              ariaLabel="Interface density"
              value={personal.density}
              disabled={saving}
              options={[
                { value: "comfortable", label: "Comfortable" },
                { value: "compact", label: "Compact" },
              ]}
              onChange={(density) => void onSave({ density })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Notifications" description="Persisted per-account notification preferences.">
        <SettingsRow
          title="Security Alerts"
          description="Blocked tool proposals and prompt-injection detections."
          htmlFor="notif-sec"
          control={
            <SettingsToggle
              id="notif-sec"
              label="Toggle security alerts"
              checked={personal.notify_security_alerts ?? true}
              disabled={saving}
              onChange={(v) => void onSave({ notify_security_alerts: v })}
            />
          }
        />
        <SettingsRow
          title="Approval Notifications"
          description="Pending payment and high-impact approval requests."
          htmlFor="notif-apr"
          control={
            <SettingsToggle
              id="notif-apr"
              label="Toggle approval notifications"
              checked={personal.notify_approvals ?? true}
              disabled={saving}
              onChange={(v) => void onSave({ notify_approvals: v })}
            />
          }
        />
        <SettingsRow
          title="Work Agent Notifications"
          description="Task completion and waiting-for-approval status."
          htmlFor="notif-wa"
          control={
            <SettingsToggle
              id="notif-wa"
              label="Toggle Work Agent notifications"
              checked={personal.notify_work_agent ?? true}
              disabled={saving}
              onChange={(v) => void onSave({ notify_work_agent: v })}
            />
          }
        />
        <SettingsRow
          title="System Notifications"
          description="Gateway connectivity and session notices."
          htmlFor="notif-sys"
          control={
            <SettingsToggle
              id="notif-sys"
              label="Toggle system notifications"
              checked={personal.notify_system ?? true}
              disabled={saving}
              onChange={(v) => void onSave({ notify_system: v })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Language & Region">
        <SettingsRow
          title="Language"
          htmlFor="os-lang"
          control={
            <select
              id="os-lang"
              className="select"
              value={personal.language ?? "en-US"}
              disabled={saving}
              onChange={(e) => void onSave({ language: e.target.value as "en-US" | "en-GB" })}
            >
              <option value="en-US">English (US)</option>
              <option value="en-GB">English (UK)</option>
            </select>
          }
        />
        <SettingsRow
          title="Date Format"
          htmlFor="os-date-fmt"
          control={
            <select
              id="os-date-fmt"
              className="select"
              value={personal.date_format ?? "YYYY-MM-DD"}
              disabled={saving}
              onChange={(e) =>
                void onSave({ date_format: e.target.value as "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY" })
              }
            >
              <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
              <option value="DD/MM/YYYY">DD/MM/YYYY</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            </select>
          }
        />
        <SettingsRow
          title="Time Format"
          control={
            <SettingsSegmented<"24h" | "12h">
              ariaLabel="Time format"
              value={personal.time_format ?? "24h"}
              disabled={saving}
              options={[
                { value: "24h", label: "24-hour" },
                { value: "12h", label: "12-hour" },
              ]}
              onChange={(time_format) => void onSave({ time_format })}
            />
          }
        />
        <SettingsRow
          title="Time Zone"
          htmlFor="os-tz"
          control={
            <select
              id="os-tz"
              className="select"
              value={personal.timezone ?? "UTC"}
              disabled={saving}
              onChange={(e) =>
                void onSave({
                  timezone: e.target.value as "UTC" | "Asia/Kolkata" | "America/New_York" | "Europe/London",
                })
              }
            >
              <option value="UTC">UTC</option>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="America/New_York">America/New_York (ET)</option>
              <option value="Europe/London">Europe/London (GMT)</option>
            </select>
          }
        />
      </SettingsGroup>
    </div>
  );
}
