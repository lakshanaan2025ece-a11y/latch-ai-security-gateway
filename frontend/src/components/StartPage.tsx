import type { RecentSite } from '../types/browser';
import { Icon } from './Icons';

const shortcuts = [
  { title: 'Google', url: 'https://www.google.com', mark: 'G' },
  { title: 'YouTube', url: 'https://www.youtube.com', mark: 'Y' },
  { title: 'GitHub', url: 'https://github.com', mark: 'GH' },
  { title: 'Wikipedia', url: 'https://www.wikipedia.org', mark: 'W' },
  { title: 'MDN', url: 'https://developer.mozilla.org', mark: 'M' },
];

type StartPageProps = {
  recentSites: RecentSite[];
  onNavigate: (address: string) => void;
};

export function StartPage({ recentSites, onNavigate }: StartPageProps) {
  return (
    <main className="start-page">
      <div className="start-content">
        <div className="welcome-mark"><Icon name="gate" /></div>
        <p className="eyebrow">YOUR SPACE, WITH LATCH</p>
        <h1>A quieter place to browse.</h1>
        <p className="start-description">
          Search the web or enter an address. LATCH site security checks are not
          available in this preview.
        </p>
        <form
          className="start-search"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const input = new FormData(form).get('search');
            if (typeof input === 'string' && input.trim()) onNavigate(input);
          }}
        >
          <Icon name="search" />
          <input
            aria-label="Search the web or enter a website address"
            autoComplete="off"
            name="search"
            placeholder="Search the web or enter a website address"
          />
          <button aria-label="Search" type="submit"><Icon name="arrow" /></button>
        </form>

        <section className="shortcut-section" aria-labelledby="shortcuts-heading">
          <div className="section-heading">
            <h2 id="shortcuts-heading">Shortcuts</h2>
            <span>Choose a site to prepare a link</span>
          </div>
          <div className="shortcuts">
            {shortcuts.map((shortcut) => (
              <button
                className="shortcut"
                key={shortcut.title}
                onClick={() => onNavigate(shortcut.url)}
                type="button"
              >
                <span className={`shortcut-mark mark-${shortcut.mark.toLowerCase()}`}>{shortcut.mark}</span>
                <span>{shortcut.title}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="recent-section" aria-labelledby="recent-heading">
          <div className="section-heading">
            <h2 id="recent-heading">Recently opened</h2>
            <span>Links you opened from this session</span>
          </div>
          {recentSites.length ? (
            <div className="recent-list">
              {recentSites.map((site) => (
                <button className="recent-item" key={site.url} onClick={() => onNavigate(site.url)} type="button">
                  <span className="recent-site-icon"><Icon name="globe" /></span>
                  <span className="recent-site-copy"><strong>{site.title}</strong><small>{site.url}</small></span>
                  <Icon className="recent-arrow" name="arrow" />
                </button>
              ))}
            </div>
          ) : (
            <p className="empty-recent">Websites you open will appear here.</p>
          )}
        </section>

        <p className="preview-notice">
          <Icon name="external" />
          This web preview opens sites in your existing browser. It does not render web pages.
        </p>
      </div>
    </main>
  );
}
