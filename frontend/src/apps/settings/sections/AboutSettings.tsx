import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow } from "../components/SettingsPrimitives";

interface AboutSettingsProps {
  about: NonNullable<SettingsPayload["about"]>;
  backendHealthy: boolean;
}

export function AboutSettings({ about, backendHealthy }: AboutSettingsProps) {
  return (
    <div className="os-set-stack">
      <SettingsGroup title="About LATCH" description="AI Agent Security Gateway — Clash of Commits 2026 (PS-CYB-02).">
        <SettingsRow title="Product" control={<span>{about.product_name}</span>} />
        <SettingsRow title="Version" control={<span className="mono">{about.version}</span>} />
        <SettingsRow
          title="Backend Gateway Status"
          control={
            <span className={`badge ${backendHealthy ? "badge-allow" : "badge-block"}`}>
              {backendHealthy ? "Connected (Healthy)" : "Offline"}
            </span>
          }
        />
        <SettingsRow title="Enforcement Mode" control={<span className="mono">{about.gateway_mode}</span>} />
        <SettingsRow
          title="Interactive API Documentation"
          description="Inspect OpenAPI contracts served directly by FastAPI."
          control={
            <a
              className="btn"
              href={`http://127.0.0.1:8000${about.docs_url}`}
              target="_blank"
              rel="noreferrer"
            >
              Open /docs
            </a>
          }
        />
      </SettingsGroup>
    </div>
  );
}
