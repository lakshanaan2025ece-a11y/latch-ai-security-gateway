import { Icon } from './Icons';

type SiteHandoffProps = {
  title: string;
  url: string;
  onOpen: () => void;
};

export function SiteHandoff({ title, url, onOpen }: SiteHandoffProps) {
  return (
    <main className="handoff-page">
      <div className="handoff-card">
        <div className="handoff-icon"><Icon name="external" /></div>
        <p className="eyebrow">EXTERNAL WEBSITE</p>
        <h1>{title}</h1>
        <p className="handoff-url">{url}</p>
        <div className="assessment-note">
          <Icon name="gate" />
          <span>
            <strong>Site security: Not assessed</strong>
            <small>This LATCH build has no website inspection or navigation policy API.</small>
          </span>
        </div>
        <a
          className="open-site-button"
          href={url}
          onClick={onOpen}
          rel="noopener noreferrer"
          target="_blank"
        >
          Open site in your browser <Icon name="external" />
        </a>
        <p className="handoff-footnote">
          The website will open outside this preview. No safety decision has been made.
        </p>
      </div>
    </main>
  );
}
