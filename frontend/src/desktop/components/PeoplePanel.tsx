import { useEffect, useState } from "react";
import { ChevronRight, ShieldCheck, Users, X } from "lucide-react";
import { useSession } from "../../shared/context/SessionContext";
import type { EmployeeProfile } from "../../types/latch";
import { DESKTOP_LAYOUT, DESKTOP_Z_INDEX } from "../types/desktop";

interface PeoplePanelProps {
  isOpen: boolean;
  onToggle: () => void;
}

const AVATAR_GRADIENTS = [
  "linear-gradient(135deg, #2563eb, #06b6d4)",
  "linear-gradient(135deg, #0d9488, #22d3ee)",
  "linear-gradient(135deg, #4f46e5, #38bdf8)",
  "linear-gradient(135deg, #0284c7, #6366f1)",
  "linear-gradient(135deg, #059669, #14b8a6)",
];

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

function gradientFor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

export function PeoplePanel({ isOpen, onToggle }: PeoplePanelProps) {
  const { employees, currentEmployee, switchEmployee } = useSession();
  const [showAllMembers, setShowAllMembers] = useState(false);
  const [candidate, setCandidate] = useState<EmployeeProfile | null>(null);
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);

  useEffect(() => {
    if (!candidate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !switching) {
        setCandidate(null);
        setSwitchError(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [candidate, switching]);

  const featured = employees.filter((e) => e.demo_featured);
  const baseList = featured.length > 0 ? featured : employees;
  const visibleEmployees = showAllMembers
    ? employees
    : currentEmployee && !baseList.some((e) => e.employee_id === currentEmployee.employee_id)
      ? [currentEmployee, ...baseList]
      : baseList;

  async function handleConfirmSwitch() {
    if (!candidate) return;
    setSwitching(true);
    setSwitchError(null);
    try {
      await switchEmployee(candidate.employee_id);
      setCandidate(null);
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : "Backend rejected demo identity switch");
    } finally {
      setSwitching(false);
    }
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        className="people-panel-reopen-btn"
        style={{ zIndex: DESKTOP_Z_INDEX.PEOPLE_PANEL }}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        aria-label="Show People panel"
        title="Show People panel"
      >
        <Users size={15} aria-hidden="true" />
        <span>People</span>
      </button>
    );
  }

  return (
    <>
      <aside
        className="desktop-people-panel"
        style={{
          width: DESKTOP_LAYOUT.PEOPLE_PANEL_WIDTH,
          zIndex: DESKTOP_Z_INDEX.PEOPLE_PANEL,
        }}
        aria-label="Organisation people directory"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="people-panel-header">
          <div className="people-panel-title-wrap">
            <Users size={14} aria-hidden="true" className="people-panel-icon" />
            <div>
              <h2 className="people-panel-title">People</h2>
              <div className="people-panel-subtitle">Demo Identity Switcher · Demo Only</div>
            </div>
          </div>
          <button
            type="button"
            className="people-panel-collapse-btn"
            onClick={onToggle}
            aria-label="Collapse People panel"
            title="Collapse People panel"
          >
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="people-panel-list" role="list" aria-label="Demo organisation employees">
          {visibleEmployees.map((emp) => {
            const isCurrent = currentEmployee?.employee_id === emp.employee_id;
            const presence = isCurrent ? "active" : emp.presence ?? "available";
            return (
              <div key={emp.employee_id} role="listitem" className="people-row-wrap">
                <button
                  type="button"
                  className={`people-row ${isCurrent ? "current" : ""}`}
                  onClick={() => {
                    if (isCurrent) return;
                    setSwitchError(null);
                    setCandidate(emp);
                  }}
                  aria-current={isCurrent ? "true" : undefined}
                  aria-label={
                    isCurrent
                      ? `${emp.name}, ${emp.job_title} (Current demo session)`
                      : `Switch demo session to ${emp.name}, ${emp.job_title}`
                  }
                >
                  <span className="people-avatar-wrap">
                    <span
                      className="people-avatar"
                      style={{ background: gradientFor(emp.employee_id) }}
                      aria-hidden="true"
                    >
                      {initialsFor(emp.name)}
                    </span>
                    <span className={`people-presence-dot ${presence}`} aria-hidden="true" />
                  </span>
                  <span className="people-meta">
                    <span className="people-name-line">
                      <span className="people-name">{emp.name}</span>
                      {isCurrent && <span className="people-you-tag">Active</span>}
                    </span>
                    <span className="people-role">{emp.job_title}</span>
                    {emp.current_activity && (
                      <span className="people-activity">{emp.current_activity}</span>
                    )}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {employees.length > visibleEmployees.length || showAllMembers ? (
          <div className="people-panel-footer">
            <button
              type="button"
              className="people-toggle-all-btn"
              onClick={() => setShowAllMembers((v) => !v)}
            >
              {showAllMembers
                ? "Show featured demo team"
                : `Show all organisation members (${employees.length})`}
            </button>
          </div>
        ) : null}
      </aside>

      {candidate && (
        <div
          className="people-switch-backdrop"
          style={{ zIndex: DESKTOP_Z_INDEX.MODAL_OVERLAY }}
          onClick={() => {
            if (!switching) {
              setCandidate(null);
              setSwitchError(null);
            }
          }}
        >
          <div
            className="people-switch-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="demo-switch-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="people-switch-head">
              <div>
                <div className="people-switch-eyebrow">Demo-Only Identity Switch</div>
                <h3 id="demo-switch-title" className="people-switch-title">
                  Switch session to {candidate.name}?
                </h3>
              </div>
              <button
                type="button"
                className="people-panel-collapse-btn"
                aria-label="Close identity switch dialog"
                disabled={switching}
                onClick={() => {
                  setCandidate(null);
                  setSwitchError(null);
                }}
              >
                <X size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="people-switch-card">
              <span
                className="people-avatar people-avatar-lg"
                style={{ background: gradientFor(candidate.employee_id) }}
                aria-hidden="true"
              >
                {initialsFor(candidate.name)}
              </span>
              <div className="people-switch-details">
                <div className="people-switch-name">{candidate.name}</div>
                <div className="people-switch-sub">
                  {candidate.job_title} · {candidate.department}
                </div>
                <div className="people-switch-sub mono">{candidate.email}</div>
                <div className="people-switch-role-row">
                  <span className="badge badge-info mono">{candidate.role}</span>
                  {candidate.is_reviewer && <span className="badge badge-allow">Approval Reviewer</span>}
                </div>
              </div>
            </div>

            <div className="people-switch-note">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>
                The LATCH backend validates this demo employee, issues a new server-side demo session token, and
                enforces all RBAC permissions server-side.
              </span>
            </div>

            {switchError && (
              <div className="alert alert-error" role="alert">
                {switchError}
              </div>
            )}

            <div className="people-switch-actions">
              <button
                type="button"
                className="btn"
                disabled={switching}
                onClick={() => {
                  setCandidate(null);
                  setSwitchError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={switching}
                onClick={() => void handleConfirmSwitch()}
              >
                {switching ? "Switching session..." : "Switch Demo Identity"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
