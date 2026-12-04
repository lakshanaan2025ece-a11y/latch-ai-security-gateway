import type { FormEvent } from 'react';
import { Icon } from './Icons';

type AddressBarProps = {
  value: string;
  canGoBack: boolean;
  canGoForward: boolean;
  canRefresh: boolean;
  isBookmarked: boolean;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
  onForward: () => void;
  onHome: () => void;
  onRefresh: () => void;
  onToggleBookmark: () => void;
  onOpenSecurity: () => void;
  onOpenMenu: () => void;
};

export function AddressBar({
  value,
  canGoBack,
  canGoForward,
  canRefresh,
  isBookmarked,
  onChange,
  onSubmit,
  onBack,
  onForward,
  onHome,
  onRefresh,
  onToggleBookmark,
  onOpenSecurity,
  onOpenMenu,
}: AddressBarProps) {
  return (
    <div className="toolbar">
      <div className="navigation-controls">
        <button aria-label="Go back" className="icon-button" disabled={!canGoBack} onClick={onBack} type="button">
          <Icon name="back" />
        </button>
        <button aria-label="Go forward" className="icon-button" disabled={!canGoForward} onClick={onForward} type="button">
          <Icon name="forward" />
        </button>
        <button aria-label="Reload the LATCH start page" className="icon-button" disabled={!canRefresh} onClick={onRefresh} type="button">
          <Icon name="refresh" />
        </button>
        <button aria-label="Go to new tab page" className="icon-button" onClick={onHome} type="button">
          <Icon name="home" />
        </button>
      </div>
      <form className="address-form" onSubmit={onSubmit}>
        <Icon className="address-leading-icon" name={value ? 'globe' : 'search'} />
        <input
          aria-label="Search or enter a website address"
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search or enter a website address"
          spellCheck={false}
          value={value}
        />
        <button
          aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark this address'}
          className={`address-action icon-button${isBookmarked ? ' selected' : ''}`}
          disabled={!value}
          onClick={onToggleBookmark}
          title={isBookmarked ? 'Remove bookmark' : 'Bookmark this address'}
          type="button"
        >
          <Icon name="star" />
        </button>
      </form>
      <button className="security-status" onClick={onOpenSecurity} type="button">
        <Icon name="gate" />
        <span><strong>NOT ASSESSED</strong><small>Site security</small></span>
      </button>
      <button aria-label="Browser menu" className="icon-button menu-button" onClick={onOpenMenu} type="button">
        <Icon name="dots" />
      </button>
    </div>
  );
}
