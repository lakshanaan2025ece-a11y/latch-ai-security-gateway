import { useState } from "react";
import { RotateCcw } from "lucide-react";
import type { SettingsPayload } from "../../../types/latch";
import { SettingsGroup, SettingsRow, SettingsToggle } from "../components/SettingsPrimitives";

interface SystemSettingsProps {
  system: NonNullable<SettingsPayload["system"]>;
  saving: boolean;
  onSaveSystem: (patch: { show_desktop_icons?: boolean; show_taskbar_clock?: boolean }) => Promise<void>;
  onConfirmResetDemo: () => Promise<void>;
}

export function SystemSettings({ system, saving, onSaveSystem, onConfirmResetDemo }: SystemSettingsProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <div className="os-set-stack">
      <SettingsGroup title="Desktop & Dock" description="Controls desktop icons and taskbar display inside LATCH OS.">
        <SettingsRow
          title="Show Desktop Icons"
          description="Display application icons directly on the desktop canvas."
          htmlFor="sys-desktop-icons"
          control={
            <SettingsToggle
              id="sys-desktop-icons"
              label="Toggle desktop icons"
              checked={system.show_desktop_icons}
              disabled={saving}
              onChange={(v) => void onSaveSystem({ show_desktop_icons: v })}
            />
          }
        />
        <SettingsRow
          title="Show Taskbar Clock"
          description="Display local time on the right side of the persistent taskbar."
          htmlFor="sys-clock"
          control={
            <SettingsToggle
              id="sys-clock"
              label="Toggle taskbar clock"
              checked={system.show_taskbar_clock}
              disabled={saving}
              onChange={(v) => void onSaveSystem({ show_taskbar_clock: v })}
            />
          }
        />
        <SettingsRow
          title="Taskbar Position"
          description="Persistent bottom taskbar remains above application windows."
          control={<span className="badge badge-neutral">Bottom (Fixed)</span>}
        />
      </SettingsGroup>

      <SettingsGroup title="Windows & Multitasking">
        <SettingsRow
          title="Window Focus Behaviour"
          description="Clicking any window brings it to the top of the window stack (z-index 100–899)."
          control={<span className="mono">Click to Focus</span>}
        />
        <SettingsRow
          title="Minimise State Preservation"
          description="Minimised windows remain mounted so in-progress tasks are never lost."
          control={<span className="badge badge-allow">Enabled</span>}
        />
      </SettingsGroup>

      <SettingsGroup title="Keyboard Shortcuts" description="Verified shortcuts currently implemented in LATCH OS.">
        {system.shortcuts.map((sc) => (
          <SettingsRow
            key={sc.keys}
            title={sc.action}
            control={<kbd className="os-kbd mono">{sc.keys}</kbd>}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup title="Storage & Data" description="Local synthetic demo database statistics and reset controls.">
        <SettingsRow title="Storage Engine" control={<span className="mono">{system.storage.engine}</span>} />
        <SettingsRow title="Audit Events Recorded" control={<span className="mono">{system.storage.audit_events_count}</span>} />
        <SettingsRow title="Agent Runs Recorded" control={<span className="mono">{system.storage.agent_runs_count}</span>} />
        <SettingsRow
          title="Reset Demo Environment"
          description="Restores seeded synthetic data and clears temporary session history."
          control={
            confirmingReset ? (
              <div className="os-inline-form" role="alertdialog" aria-label="Confirm demo reset">
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={saving}
                  onClick={async () => {
                    await onConfirmResetDemo();
                    setConfirmingReset(false);
                  }}
                >
                  Confirm Reset
                </button>
                <button type="button" className="btn" onClick={() => setConfirmingReset(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-danger" onClick={() => setConfirmingReset(true)}>
                <RotateCcw size={13} aria-hidden="true" />
                <span>Reset Demo Data</span>
              </button>
            )
          }
        />
      </SettingsGroup>
    </div>
  );
}
