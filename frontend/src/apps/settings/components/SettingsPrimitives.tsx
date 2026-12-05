import type { ReactNode } from "react";

interface SettingsGroupProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export function SettingsGroup({ title, description, children }: SettingsGroupProps) {
  return (
    <section className="os-set-group" aria-label={title}>
      <div className="os-set-group-head">
        <h2 className="os-set-group-title">{title}</h2>
        {description && <p className="os-set-group-desc">{description}</p>}
      </div>
      <div className="os-set-group-body">{children}</div>
    </section>
  );
}

interface SettingsRowProps {
  title: string;
  description?: string;
  htmlFor?: string;
  control: ReactNode;
}

export function SettingsRow({ title, description, htmlFor, control }: SettingsRowProps) {
  return (
    <div className="os-set-row">
      <div className="os-set-row-meta">
        {htmlFor ? (
          <label htmlFor={htmlFor} className="os-set-row-title">
            {title}
          </label>
        ) : (
          <div className="os-set-row-title">{title}</div>
        )}
        {description && <div className="os-set-row-desc">{description}</div>}
      </div>
      <div className="os-set-row-control">{control}</div>
    </div>
  );
}

interface SettingsToggleProps {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}

export function SettingsToggle({ id, label, checked, disabled, onChange }: SettingsToggleProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`os-switch ${checked ? "on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="os-switch-thumb" aria-hidden="true" />
    </button>
  );
}

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SettingsSegmentedProps<T extends string> {
  ariaLabel: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}

export function SettingsSegmented<T extends string>({
  ariaLabel,
  value,
  options,
  disabled,
  onChange,
}: SettingsSegmentedProps<T>) {
  return (
    <div className="os-segmented" role="radiogroup" aria-label={ariaLabel}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            className={`os-segmented-btn ${active ? "active" : ""}`}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
