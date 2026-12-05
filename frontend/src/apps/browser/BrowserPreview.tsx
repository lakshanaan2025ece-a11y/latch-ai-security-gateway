import { useEffect, useState, type FormEvent } from 'react';
import { AddressBar } from '../../components/AddressBar';
import { BrowserTabStrip } from '../../components/BrowserTabStrip';
import { Icon } from '../../components/Icons';
import { SecurityPanel, type ServiceStatus } from '../../components/SecurityPanel';
import { SiteHandoff } from '../../components/SiteHandoff';
import { StartPage } from '../../components/StartPage';
import { checkLatchHealth } from '../../services/latchApi';
import { currentEntry, type BrowserTab, type PageEntry, type RecentSite } from '../../types/browser';
import './browser.css';

let nextTabNumber = 1;

function createTab(): BrowserTab {
  return {
    id: `tab-${nextTabNumber++}`,
    history: [{ kind: 'start', title: 'New tab', url: '' }],
    historyIndex: 0,
  };
}

function resolveAddress(input: string): { url: string; error?: string } {
  const value = input.trim();
  if (!value) return { url: '', error: 'Enter a search or website address.' };

  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value);
  const looksLikeSearch = /\s/.test(value) || (!value.includes('.') && !/^localhost(?::\d+)?$/i.test(value));
  const candidate = hasScheme
    ? value
    : looksLikeSearch
      ? `https://www.google.com/search?q=${encodeURIComponent(value)}`
      : `https://${value}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { url: '', error: 'Only http and https website addresses are supported.' };
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return { url: '', error: 'Enter a valid website address without embedded credentials.' };
    }
    return { url: parsed.href };
  } catch {
    return { url: '', error: 'That search or website address is not valid.' };
  }
}

function entryForUrl(url: string): PageEntry {
  const parsed = new URL(url);
  const isSearch = parsed.hostname === 'www.google.com' && parsed.pathname === '/search';
  return {
    kind: 'handoff',
    title: isSearch ? 'Search results' : parsed.hostname.replace(/^www\./, ''),
    url,
  };
}

export function BrowserPreview({
  windowId,
  onSwitchToSandbox,
}: {
  windowId?: string;
  onSwitchToSandbox?: () => void;
}) {
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [createTab()]);
  const [activeTabId, setActiveTabId] = useState(tabs[0].id);
  const [address, setAddress] = useState('');
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [recentSites, setRecentSites] = useState<RecentSite[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [serviceStatus, setServiceStatus] = useState<ServiceStatus>('checking');
  const [serviceError, setServiceError] = useState('');

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const entry = currentEntry(activeTab);
  const isBookmarked = entry.url !== '' && bookmarks.includes(entry.url);
  const canGoBack = activeTab.historyIndex > 0;
  const canGoForward = activeTab.historyIndex < activeTab.history.length - 1;

  useEffect(() => {
    setAddress(entry.url);
  }, [activeTabId, entry.url]);

  useEffect(() => {
    void runHealthCheck();
  }, []);

  async function runHealthCheck() {
    setServiceStatus('checking');
    setServiceError('');
    try {
      const healthy = await checkLatchHealth();
      setServiceStatus(healthy ? 'available' : 'unavailable');
      if (!healthy) setServiceError('The health endpoint did not identify the expected LATCH service.');
    } catch (error) {
      setServiceStatus('unavailable');
      setServiceError(error instanceof Error ? error.message : 'The LATCH health check failed.');
    }
  }

  function navigate(input: string) {
    const result = resolveAddress(input);
    if (result.error) {
      setFeedback(result.error);
      return;
    }

    const nextEntry = entryForUrl(result.url);
    setTabs((currentTabs) => currentTabs.map((tab) => {
      if (tab.id !== activeTabId) return tab;
      const history = tab.history.slice(0, tab.historyIndex + 1);
      history.push(nextEntry);
      return { ...tab, history, historyIndex: history.length - 1 };
    }));
    setAddress(result.url);
    setFeedback('');
    setMenuOpen(false);
  }

  function submitAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(address);
  }

  function moveHistory(offset: -1 | 1) {
    const nextIndex = activeTab.historyIndex + offset;
    if (nextIndex < 0 || nextIndex >= activeTab.history.length) return;
    setTabs((currentTabs) => currentTabs.map((tab) =>
      tab.id === activeTabId ? { ...tab, historyIndex: nextIndex } : tab,
    ));
    setAddress(activeTab.history[nextIndex].url);
    setFeedback('');
  }

  function goHome() {
    const homeEntry: PageEntry = { kind: 'start', title: 'New tab', url: '' };
    setTabs((currentTabs) => currentTabs.map((tab) => {
      if (tab.id !== activeTabId) return tab;
      const history = tab.history.slice(0, tab.historyIndex + 1);
      history.push(homeEntry);
      return { ...tab, history, historyIndex: history.length - 1 };
    }));
    setAddress('');
    setFeedback('');
  }

  function openNewTab() {
    const newTab = createTab();
    setTabs((currentTabs) => [...currentTabs, newTab]);
    setActiveTabId(newTab.id);
    setMenuOpen(false);
    setFeedback('');
  }

  function closeTab(id: string) {
    if (tabs.length === 1) {
      const replacement = createTab();
      setTabs([replacement]);
      setActiveTabId(replacement.id);
      return;
    }

    const closingIndex = tabs.findIndex((tab) => tab.id === id);
    const remaining = tabs.filter((tab) => tab.id !== id);
    setTabs(remaining);
    if (id === activeTabId) {
      setActiveTabId(remaining[Math.max(0, closingIndex - 1)].id);
    }
  }

  function toggleBookmark() {
    if (!entry.url) return;
    setBookmarks((current) => current.includes(entry.url)
      ? current.filter((url) => url !== entry.url)
      : [...current, entry.url],
    );
  }

  function recordOpenedSite() {
    if (entry.kind !== 'handoff') return;
    const site = { title: entry.title, url: entry.url };
    setRecentSites((current) => [site, ...current.filter((item) => item.url !== site.url)].slice(0, 6));
    setFeedback(`Opened ${entry.title} in a new tab in your existing browser.`);
  }

  return (
    <div className="latch-browser" id={`browser-${windowId ?? 'preview'}`}>
      <div className="browser-shell">
        <BrowserTabStrip
          activeTabId={activeTabId}
          onClose={closeTab}
          onNew={openNewTab}
          onSelect={(id) => { setActiveTabId(id); setFeedback(''); }}
          tabs={tabs}
        />
        <AddressBar
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          canRefresh={entry.kind === 'start'}
          isBookmarked={isBookmarked}
          onBack={() => moveHistory(-1)}
          onChange={setAddress}
          onForward={() => moveHistory(1)}
          onHome={goHome}
          onOpenMenu={() => setMenuOpen((open) => !open)}
          onOpenSecurity={() => setPanelOpen(true)}
          onRefresh={() => void runHealthCheck()}
          onSubmit={submitAddress}
          onToggleBookmark={toggleBookmark}
          value={address}
        />

        {menuOpen && (
          <div className="browser-menu" role="menu">
            <button onClick={openNewTab} role="menuitem" type="button"><Icon name="plus" />New tab</button>
            <button onClick={() => { setPanelOpen(true); setMenuOpen(false); }} role="menuitem" type="button">
              <Icon name="bookmark" />Bookmarks &amp; recent
            </button>
            <button onClick={() => { setPanelOpen(true); setMenuOpen(false); }} role="menuitem" type="button">
              <Icon name="gate" />Site security details
            </button>
            <div className="menu-footer">LATCH web preview · no Chromium engine</div>
          </div>
        )}

        {feedback && (
          <div className="feedback-message" role="status">
            <span>{feedback}</span>
            <button aria-label="Dismiss message" className="icon-button" onClick={() => setFeedback('')} type="button">
              <Icon name="close" />
            </button>
          </div>
        )}

        {entry.kind === 'start'
          ? <StartPage onNavigate={navigate} recentSites={recentSites} />
          : <SiteHandoff onOpen={recordOpenedSite} title={entry.title} url={entry.url} />}

        <footer className="app-footer">
          <span><span className={`connection-dot ${serviceStatus}`} />LATCH API {serviceStatus === 'available' ? 'available' : serviceStatus === 'checking' ? 'checking' : 'unavailable'}</span>
          <span>Website security is not assessed</span>
          {onSwitchToSandbox && (
            <button
              type="button"
              className="btn"
              onClick={onSwitchToSandbox}
              style={{ marginLeft: 'auto', padding: '2px 8px', fontSize: 11 }}
            >
              Gateway Sandbox
            </button>
          )}
        </footer>

        {panelOpen && (
          <SecurityPanel
            bookmarks={bookmarks}
            onCheckHealth={runHealthCheck}
            onClose={() => setPanelOpen(false)}
            onNavigate={navigate}
            recentSites={recentSites}
            serviceError={serviceError}
            serviceStatus={serviceStatus}
            siteUrl={entry.url}
          />
        )}
      </div>
    </div>
  );
}
