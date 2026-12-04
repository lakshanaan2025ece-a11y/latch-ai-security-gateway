import type { BrowserTab } from '../types/browser';
import { currentEntry } from '../types/browser';
import { Icon } from './Icons';

type BrowserTabStripProps = {
  tabs: BrowserTab[];
  activeTabId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
};

export function BrowserTabStrip({
  tabs,
  activeTabId,
  onSelect,
  onClose,
  onNew,
}: BrowserTabStripProps) {
  return (
    <div className="tab-strip">
      <div className="brand">
        <span className="brand-mark"><Icon name="gate" /></span>
        <span className="brand-name">LATCH</span>
      </div>
      <div className="tabs" role="tablist" aria-label="Browser tabs">
        {tabs.map((tab) => {
          const entry = currentEntry(tab);
          const title = entry.kind === 'start'
            ? 'New tab'
            : new URL(entry.url).hostname.replace(/^www\./, '');

          return (
            <div
              className={`browser-tab${tab.id === activeTabId ? ' active' : ''}`}
              key={tab.id}
              role="presentation"
            >
              <button
                aria-selected={tab.id === activeTabId}
                className="tab-select"
                onClick={() => onSelect(tab.id)}
                role="tab"
                type="button"
              >
                <Icon className="tab-favicon" name={entry.kind === 'start' ? 'gate' : 'globe'} />
                <span>{title}</span>
              </button>
              <button
                aria-label={`Close ${title} tab`}
                className="tab-close icon-button"
                onClick={() => onClose(tab.id)}
                type="button"
              >
                <Icon name="close" />
              </button>
            </div>
          );
        })}
      </div>
      <button aria-label="New tab" className="new-tab icon-button" onClick={onNew} type="button">
        <Icon name="plus" />
      </button>
      <div className="window-caption" aria-label="Web preview; native window controls unavailable">
        WEB PREVIEW
      </div>
    </div>
  );
}
