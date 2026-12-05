import { useState } from "react";
import { Lock, Save } from "lucide-react";
import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow } from "../components/SettingsPrimitives";

interface SecuritySettingsProps {
  security: SettingsPayload["security"];
  role: string;
  saving: boolean;
  onSaveThreshold: (usd: number) => Promise<void>;
}

export function SecuritySettings({ security, role, saving, onSaveThreshold }: SecuritySettingsProps) {
  const [threshold, setThreshold] = useState(String(security.approval_threshold_usd));

  return (
    <div className="os-set-stack">
      {!security.can_manage_security && (
        <div className="alert alert-warn" role="note">
          <Lock size={14} aria-hidden="true" style={{ marginRight: 6, verticalAlign: "text-bottom" }} />
          Read-only view for role <code className="mono">{role}</code>. Only <strong>Security Admin</strong> or{" "}
          <strong>Organisation Admin</strong> may update security thresholds (enforced server-side).
        </div>
      )}

      <SettingsGroup title="Approval Rules" description="Parameter-bound human approvals (SHA-256) with single-use replay protection.">
        <SettingsRow
          title="Payment Human Approval Threshold (USD)"
          description={`Payments strictly above this amount trigger POL-011 (REQUIRE_APPROVAL). Hard cap: $${security.max_automated_payment_usd.toLocaleString()}.`}
          htmlFor="sec-threshold"
          control={
            <form
              className="os-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                const val = Number(threshold);
                if (Number.isFinite(val)) void onSaveThreshold(val);
              }}
            >
              <input
                id="sec-threshold"
                type="number"
                min={50}
                max={50000}
                step={50}
                className="input os-input-num"
                value={threshold}
                disabled={!security.can_manage_security || saving}
                onChange={(e) => setThreshold(e.target.value)}
              />
              {security.can_manage_security && (
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Save size={13} aria-hidden="true" />
                  <span>Update</span>
                </button>
              )}
            </form>
          }
        />
        <SettingsRow
          title="Action-Argument Binding"
          description="Mutating recipient or amount invalidates the approval and logs an incident."
          control={<span className="badge badge-allow mono">{security.parameter_binding_algorithm}</span>}
        />
        <SettingsRow
          title="Fail-Closed Enforcement"
          description="Internal policy evaluation failures default strictly to BLOCK (POL-FAIL-CLOSED)."
          control={<span className="badge badge-allow">Active</span>}
        />
      </SettingsGroup>

      <SettingsGroup title="Sessions & Audit Retention">
        <SettingsRow title="Session Mode" control={<span className="mono">{security.session_mode}</span>} />
        <SettingsRow
          title="Active Sessions (Current Account)"
          control={<span className="mono">{security.active_sessions_count ?? 1}</span>}
        />
        <SettingsRow
          title="Recorded Audit Events"
          description={security.audit_storage_note}
          control={<span className="mono">{security.audit_events_count ?? 0}</span>}
        />
      </SettingsGroup>

      <SettingsGroup title={`Active Deterministic Policies (${security.policies.length})`}>
        <div className="os-set-table-pad">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Policy</th>
                  <th>Effect</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {security.policies.map((p) => (
                  <tr key={p.rule_id}>
                    <td className="mono">{p.rule_id}</td>
                    <td>{p.name}</td>
                    <td>
                      <span className={`badge badge-${p.effect.toLowerCase()}`}>{p.effect}</span>
                    </td>
                    <td className="os-table-desc">{p.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
}
