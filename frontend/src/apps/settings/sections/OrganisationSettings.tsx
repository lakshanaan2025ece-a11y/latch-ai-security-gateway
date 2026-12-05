import { useState } from "react";
import { Lock, Save } from "lucide-react";
import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow } from "../components/SettingsPrimitives";

interface OrganisationSettingsProps {
  organization: SettingsPayload["organization"];
  integrations: SettingsPayload["integrations"];
  saving: boolean;
  onSaveOrgName: (name: string) => Promise<void>;
}

function statusBadge(status: SettingsPayload["integrations"][number]["status"]): { label: string; cls: string } {
  if (status === "connected") return { label: "Connected", cls: "badge-allow" };
  if (status === "demo_integration") return { label: "Demo Integration", cls: "badge-info" };
  if (status === "not_connected") return { label: "Not Connected", cls: "badge-require_approval" };
  return { label: "Unavailable", cls: "badge-neutral" };
}

export function OrganisationSettings({
  organization,
  integrations,
  saving,
  onSaveOrgName,
}: OrganisationSettingsProps) {
  const [orgName, setOrgName] = useState(organization.name);
  const canManage = Boolean(organization.can_manage_organization);

  return (
    <div className="os-set-stack">
      <SettingsGroup title="Organisation Profile">
        <SettingsRow title="Organisation ID" control={<span className="mono">{organization.organisation_id}</span>} />
        <SettingsRow title="Primary Domain" control={<span className="mono">{organization.primary_domain}</span>} />
        <SettingsRow
          title="Organisation Name"
          description={canManage ? "Editable by Organisation Admin (audit logged)." : "Read-only — requires Organisation Admin role."}
          htmlFor="org-name-input"
          control={
            <form
              className="os-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (canManage && orgName.trim()) void onSaveOrgName(orgName.trim());
              }}
            >
              <input
                id="org-name-input"
                className="input os-input-compact"
                value={orgName}
                disabled={!canManage || saving}
                onChange={(e) => setOrgName(e.target.value)}
              />
              {canManage ? (
                <button type="submit" className="btn btn-primary" disabled={saving || !orgName.trim()}>
                  <Save size={13} aria-hidden="true" />
                  <span>Save</span>
                </button>
              ) : (
                <span className="badge badge-neutral">
                  <Lock size={11} aria-hidden="true" style={{ marginRight: 4 }} />
                  Locked
                </span>
              )}
            </form>
          }
        />
      </SettingsGroup>

      <SettingsGroup title={`Members & Roles (${organization.employee_count})`} description="Server-enforced RBAC roles and approval eligibility.">
        <div className="os-set-table-pad">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Department</th>
                  <th>Role</th>
                  <th>Approver</th>
                </tr>
              </thead>
              <tbody>
                {organization.employees.map((emp) => (
                  <tr key={emp.employee_id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{emp.name}</div>
                      <div className="mono os-table-desc">{emp.email}</div>
                    </td>
                    <td>{emp.department}</td>
                    <td className="mono">{emp.role}</td>
                    <td>
                      {emp.is_reviewer ? (
                        <span className="badge badge-allow">Authorised</span>
                      ) : (
                        <span className="badge badge-neutral">Standard</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </SettingsGroup>

      {organization.teams && organization.teams.length > 0 && (
        <SettingsGroup title="Teams & Departments" description="Read-only department breakdown from the tenant directory.">
          {organization.teams.map((t) => (
            <SettingsRow key={t.name} title={t.name} control={<span className="mono">{t.member_count} member(s)</span>} />
          ))}
        </SettingsGroup>
      )}

      <SettingsGroup title="Installed LATCH Applications">
        <SettingsRow
          title="Available Desktop Apps"
          control={
            <div className="os-pill-wrap">
              {organization.available_apps.map((app) => (
                <span key={app} className="badge badge-info">
                  {app}
                </span>
              ))}
            </div>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Integrations" description="Live runtime connection status. No external service is falsely marked connected.">
        {integrations.map((intg) => {
          const b = statusBadge(intg.status);
          return (
            <SettingsRow
              key={intg.id}
              title={intg.name}
              description={intg.detail}
              control={<span className={`badge ${b.cls}`}>{b.label}</span>}
            />
          );
        })}
      </SettingsGroup>
    </div>
  );
}
