import type { RecentSite } from '../types/browser';
import { Icon } from './Icons';

export type ServiceStatus = 'checking' | 'available' | 'unavailable';

type SecurityPanelProps = {
  siteUrl: string;
  serviceStatus: ServiceStatus;
  serviceError: string;
  bookmarks: string[];
  recentSites: RecentSite[];
  onClose: () => void;
  onCheckHealth: () => void;
  onNavigate: (url: string) => void;
};

export function SecurityPanel({
  siteUrl,
  serviceStatus,
  serviceError,
  bookmarks,
  recentSites,
  onClose,
  onCheckHealth,
  onNavigate,
}: SecurityPanelProps) {
  return (
    <div className="panel-backdrop" onMouseDown={onClose}>
      <aside
        aria-label="LATCH site and browser information"
        aria-modal="true"
        className="details-panel"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="panel-header">
          <div><span className="panel-kicker">LATCH</span><h2>Site information</h2></div>
          <button aria-label="Close panel" className="icon-button" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>

        <section className="panel-section">
          <div className="panel-status-line"><Icon name="gate" /><span>Website security</span></div>
          <span className="assessment-badge">NOT ASSESSED</span>
          <p className="panel-copy">
            LATCH has not evaluated this website. The backend currently exposes
            health status only; it has no website assessment endpoint.
          </p>
          <p className="panel-url">{siteUrl || 'New tab'}</p>
        </section>

        <section className="panel-section service-section">
          <div className="panel-section-heading">
            <div><span className="panel-kicker">BACKEND CONNECTIVITY</span><h3>LATCH API</h3></div>
            <span className={`connection-dot ${serviceStatus}`} />
          </div>
          <div className="service-status">
            {serviceStatus === 'checking' && 'Checking service health…'}
            {serviceStatus === 'available' && 'Service available'}
            {serviceStatus === 'unavailable' && 'Service unavailable'}
          </div>
          {serviceError && <p className="service-error">{serviceError}</p>}
          <button className="text-button" disabled={serviceStatus === 'checking'} onClick={onCheckHealth} type="button">
            Check again
          </button>
        </section>

        <section className="panel-section">
          <div className="panel-section-heading"><div><span className="panel-kicker">THIS SESSION</span><h3>Bookmarks</h3></div></div>
          {bookmarks.length ? (
            <div className="panel-list">
              {bookmarks.map((url) => (
                <button key={url} onClick={() => { onNavigate(url); onClose(); }} type="button">
                  <Icon name="bookmark" /><span>{new URL(url).hostname}</span><Icon className="panel-list-arrow" name="arrow" />
                </button>
              ))}
            </div>
          ) : <p className="panel-empty">No bookmarks saved in this session.</p>}
        </section>

        <section className="panel-section">
          <div className="panel-section-heading"><div><span className="panel-kicker">THIS SESSION</span><h3>Recently opened</h3></div></div>
          {recentSites.length ? (
            <div className="panel-list">
              {recentSites.map((site) => (
                <button key={site.url} onClick={() => { onNavigate(site.url); onClose(); }} type="button">
                  <Icon name="clock" /><span>{site.title}</span><Icon className="panel-list-arrow" name="arrow" />
                </button>
              ))}
            </div>
          ) : <p className="panel-empty">No websites opened yet.</p>}
        </section>
      </aside>
    </div>
  );
}
