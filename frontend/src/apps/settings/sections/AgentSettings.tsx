import { useState } from "react";
import { Save } from "lucide-react";
import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow, SettingsSegmented, SettingsToggle } from "../components/SettingsPrimitives";

interface AgentSettingsProps {
  agent: SettingsPayload["agent"];
  saving: boolean;
  onSaveAgent: (patch: {
    name?: string;
    description?: string;
    response_verbosity?: "concise" | "detailed";
    require_confirmation_hints?: boolean;
    status?: "active" | "paused";
  }) => Promise<void>;
}

export function AgentSettings({ agent, saving, onSaveAgent }: AgentSettingsProps) {
  const [name, setName] = useState(agent.name);
  const [desc, setDesc] = useState(agent.description);

  return (
    <div className="os-set-stack">
      <SettingsGroup title="Work Agent" description="Configure your bound enterprise Work Agent. Security rules remain enforced by LATCH Gateway.">
        <SettingsRow
          title="Work Agent Enabled"
          description={`Agent ID: ${agent.agent_id}. Pausing blocks new automated actions under POL-001.`}
          htmlFor="ag-enabled"
          control={
            <SettingsToggle
              id="ag-enabled"
              label="Enable or pause Work Agent"
              checked={agent.status === "active"}
              disabled={saving}
              onChange={(on) => void onSaveAgent({ status: on ? "active" : "paused" })}
            />
          }
        />
        <SettingsRow
          title="Agent Name"
          htmlFor="ag-name"
          control={
            <form
              className="os-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) void onSaveAgent({ name: name.trim() });
              }}
            >
              <input
                id="ag-name"
                className="input os-input-compact"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
              <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
                <Save size={13} aria-hidden="true" />
                <span>Save</span>
              </button>
            </form>
          }
        />
        <SettingsRow
          title="Description"
          htmlFor="ag-desc"
          control={
            <form
              className="os-inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (desc.trim()) void onSaveAgent({ description: desc.trim() });
              }}
            >
              <input
                id="ag-desc"
                className="input os-input-wide"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                disabled={saving}
              />
              <button type="submit" className="btn" disabled={saving || !desc.trim()}>
                Update
              </button>
            </form>
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Agent Behaviour">
        <SettingsRow
          title="Response Detail"
          description="Control how detailed Work Agent task summaries appear."
          control={
            <SettingsSegmented<"concise" | "detailed">
              ariaLabel="Response detail preference"
              value={agent.response_verbosity}
              disabled={saving}
              options={[
                { value: "concise", label: "Concise" },
                { value: "detailed", label: "Detailed" },
              ]}
              onChange={(response_verbosity) => void onSaveAgent({ response_verbosity })}
            />
          }
        />
        <SettingsRow
          title="Approval Confirmation Hints"
          description="Highlight when a proposed payment or action will require human approval."
          htmlFor="ag-hints"
          control={
            <SettingsToggle
              id="ag-hints"
              label="Toggle approval confirmation hints"
              checked={agent.require_confirmation_hints}
              disabled={saving}
              onChange={(require_confirmation_hints) => void onSaveAgent({ require_confirmation_hints })}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Model Provider" description="Honest runtime model status. Secret API keys are never exposed to the frontend.">
        <SettingsRow title="Active Provider" control={<span className="mono">{agent.active_provider}</span>} />
        <SettingsRow
          title="External LLM Status"
          control={<span className="badge badge-require_approval">{agent.external_llm_label}</span>}
        />
      </SettingsGroup>

      <SettingsGroup title="Tool Permissions & History" description="Protected tools allowed for this role are enforced server-side by LATCH Gateway.">
        <SettingsRow
          title="Authorised Protected Tools"
          control={
            <div className="os-pill-wrap">
              {agent.allowed_tools.map((t) => (
                <span key={t} className="badge badge-info mono">
                  {t}
                </span>
              ))}
            </div>
          }
        />
        <SettingsRow
          title="Recorded Work Agent Runs"
          description="View complete run timelines inside the Work Agent or LATCH Security apps."
          control={<span className="mono">{agent.runs_count ?? 0} run(s)</span>}
        />
      </SettingsGroup>
    </div>
  );
}
