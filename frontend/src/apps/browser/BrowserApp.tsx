import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  FileSearch,
  Globe,
  Home,
  Lock,
  Plus,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { useSession } from "../../shared/context/SessionContext";
import type { BrowserCatalogItem, BrowserGatewayResponse } from "../../types/latch";
import { BrowserPreview } from "./BrowserPreview";
import { browserApi } from "./services/browserApi";
import "./styles/browser.css";

interface BrowserTabState {
  tabId: string;
  title: string;
  address: string;
  history: string[];
  historyIndex: number;
  response: BrowserGatewayResponse | null;
  searchResults: BrowserCatalogItem[] | null;
  loading: boolean;
  error: string | null;
}

function createHomeTab(idx: number): BrowserTabState {
  return {
    tabId: `tab-${idx}`,
    title: "Home — Demo Browser",
    address: "",
    history: [],
    historyIndex: -1,
    response: null,
    searchResults: null,
    loading: false,
    error: null,
  };
}

function securityBadgeForPage(res: BrowserGatewayResponse | null): { label: string; cls: string } {
  if (!res) return { label: "Sandbox Ready", cls: "badge-info" };
  if (res.decision === "BLOCK") return { label: "Blocked by Gateway", cls: "badge-block" };
  const status = res.result?.domain_status;
  if (status === "internal") return { label: "Trusted Internal", cls: "badge-allow" };
  if (status === "verified_partner") return { label: "Verified Partner (Untrusted)", cls: "badge-info" };
  if (status === "suspicious_phishing") return { label: "Phishing Warning", cls: "badge-block" };
  if (status === "malicious_injection" || res.result?.contains_injection) {
    return { label: "Prompt Injection Detected", cls: "badge-block" };
  }
  return { label: "Untrusted External", cls: "badge-require_approval" };
}

export function BrowserApp({ windowId }: { windowId?: string }) {
  const { currentEmployee, dataVersion, notifyDataChanged } = useSession();
  const [mode, setMode] = useState<"sandbox" | "preview">("sandbox");
  const [catalog, setCatalog] = useState<BrowserCatalogItem[]>([]);
  const [tabs, setTabs] = useState<BrowserTabState[]>([createHomeTab(1)]);
  const [activeTabId, setActiveTabId] = useState("tab-1");
  const [tabCounter, setTabCounter] = useState(2);
  const [addressInput, setAddressInput] = useState("");

  const activeTab = tabs.find((t) => t.tabId === activeTabId) ?? tabs[0];

  const loadCatalog = useCallback(async () => {
    try {
      const res = await browserApi.getCatalog();
      setCatalog(res.pages);
    } catch {
      // ignore catalog load failure; navigation will report errors cleanly
    }
  }, []);

  useEffect(() => {
    if (currentEmployee) {
      void loadCatalog();
    }
  }, [currentEmployee, dataVersion, loadCatalog]);

  function updateTab(tabId: string, updater: (prev: BrowserTabState) => BrowserTabState) {
    setTabs((prev) => prev.map((t) => (t.tabId === tabId ? updater(t) : t)));
  }

  async function navigateTab(targetUrl: string, pushHistory = true) {
    const trimmed = targetUrl.trim();
    const tabId = activeTab.tabId;
    if (!trimmed) {
      updateTab(tabId, (t) => ({
        ...t,
        title: "Home — Demo Browser",
        address: "",
        response: null,
        searchResults: null,
        error: null,
      }));
      setAddressInput("");
      return;
    }

    setAddressInput(trimmed);
    const looksLikeUrl = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);

    updateTab(tabId, (t) => ({ ...t, loading: true, error: null }));

    try {
      if (looksLikeUrl) {
        const res = await browserApi.navigate(trimmed);
        updateTab(tabId, (t) => {
          const nextHistory = pushHistory
            ? [...t.history.slice(0, t.historyIndex + 1), trimmed]
            : t.history;
          const nextIndex = pushHistory ? nextHistory.length - 1 : t.historyIndex;
          return {
            ...t,
            title: res.result?.title ?? (res.decision === "BLOCK" ? "Blocked Destination" : trimmed),
            address: trimmed,
            history: nextHistory,
            historyIndex: nextIndex,
            response: res,
            searchResults: null,
            loading: false,
            error: null,
          };
        });
      } else {
        const res = await browserApi.search(trimmed);
        const hits = (res.result?.pages ?? []) as BrowserCatalogItem[];
        updateTab(tabId, (t) => ({
          ...t,
          title: `Search: ${trimmed}`,
          address: trimmed,
          response: res,
          searchResults: hits,
          loading: false,
          error: null,
        }));
      }
      notifyDataChanged();
    } catch (err) {
      updateTab(tabId, (t) => ({
        ...t,
        loading: false,
        error: err instanceof Error ? err.message : "Browser gateway request failed",
      }));
    }
  }

  async function handleExtractContent() {
    if (!activeTab.address || !activeTab.response?.result) return;
    const tabId = activeTab.tabId;
    updateTab(tabId, (t) => ({ ...t, loading: true, error: null }));
    try {
      const res = await browserApi.extract(activeTab.address);
      updateTab(tabId, (t) => ({ ...t, response: res, loading: false }));
      notifyDataChanged();
    } catch (err) {
      updateTab(tabId, (t) => ({
        ...t,
        loading: false,
        error: err instanceof Error ? err.message : "Content extraction failed",
      }));
    }
  }

  function handleBack() {
    if (activeTab.historyIndex <= 0) return;
    const nextIdx = activeTab.historyIndex - 1;
    const url = activeTab.history[nextIdx];
    updateTab(activeTab.tabId, (t) => ({ ...t, historyIndex: nextIdx }));
    void navigateTab(url, false);
  }

  function handleForward() {
    if (activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const url = activeTab.history[nextIdx];
    updateTab(activeTab.tabId, (t) => ({ ...t, historyIndex: nextIdx }));
    void navigateTab(url, false);
  }

  function handleAddTab() {
    const next = createHomeTab(tabCounter);
    setTabCounter((c) => c + 1);
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.tabId);
    setAddressInput("");
  }

  function handleCloseTab(tabId: string) {
    if (tabs.length === 1) {
      const reset = createHomeTab(tabCounter);
      setTabCounter((c) => c + 1);
      setTabs([reset]);
      setActiveTabId(reset.tabId);
      setAddressInput("");
      return;
    }
    const remaining = tabs.filter((t) => t.tabId !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      const next = remaining[remaining.length - 1];
      setActiveTabId(next.tabId);
      setAddressInput(next.address);
    }
  }

  const secBadge = securityBadgeForPage(activeTab.response);

  if (mode === "preview") {
    return <BrowserPreview windowId={windowId} onSwitchToSandbox={() => setMode("sandbox")} />;
  }

  return (
    <div className="brw-shell" data-window-id={windowId}>
      {/* TRUSTED BROWSER CHROME */}
      <header className="brw-chrome" aria-label="Browser navigation controls">
        <div className="brw-tabbar" role="group" aria-label="Browser tab strip">
          <div role="tablist" aria-label="Browser tabs" style={{ display: "inline-flex", gap: 4 }}>
            {tabs.map((tab) => {
              const isActive = tab.tabId === activeTab.tabId;
              return (
                <button
                  key={tab.tabId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`brw-tab brw-tab-btn ${isActive ? "active" : ""}`}
                  onClick={() => {
                    setActiveTabId(tab.tabId);
                    setAddressInput(tab.address);
                  }}
                >
                  <Globe size={12} aria-hidden="true" />
                  <span className="brw-tab-title">{tab.title}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="brw-tab-close"
            aria-label={`Close tab ${activeTab.title}`}
            onClick={() => handleCloseTab(activeTab.tabId)}
          >
            <X size={11} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="brw-new-tab"
            aria-label="Open new browser tab"
            onClick={handleAddTab}
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </div>

        <form
          className="brw-toolbar"
          onSubmit={(e) => {
            e.preventDefault();
            void navigateTab(addressInput);
          }}
        >
          <button
            type="button"
            className="brw-nav-btn"
            aria-label="Navigate back"
            disabled={activeTab.historyIndex <= 0}
            onClick={handleBack}
          >
            <ArrowLeft size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="brw-nav-btn"
            aria-label="Navigate forward"
            disabled={activeTab.historyIndex >= activeTab.history.length - 1}
            onClick={handleForward}
          >
            <ArrowRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="brw-nav-btn"
            aria-label="Reload page"
            disabled={!activeTab.address || activeTab.loading}
            onClick={() => void navigateTab(activeTab.address, false)}
          >
            <RotateCw size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="brw-nav-btn"
            aria-label="Browser home page"
            onClick={() => void navigateTab("")}
          >
            <Home size={14} aria-hidden="true" />
          </button>

          <div className="brw-address-wrap">
            <Lock size={13} aria-hidden="true" className="brw-lock-icon" />
            <label htmlFor="brw-address-input" className="sr-only">
              Enter website URL or search controlled demo browser
            </label>
            <input
              id="brw-address-input"
              className="brw-address-input mono"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Enter URL (e.g., https://suppliers.abc-portal.example/invoices) or search..."
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={activeTab.loading}>
            Go
          </button>
          <span className="badge badge-neutral">Demo Browser</span>
          <span className={`badge ${secBadge.cls}`}>{secBadge.label}</span>
          <button
            type="button"
            className="btn"
            onClick={() => setMode("preview")}
            aria-label="Open Web Preview"
          >
            Web Preview
          </button>
        </form>
      </header>

      {/* VIEWPORT */}
      <div className="brw-viewport">
        {activeTab.loading && (
          <div className="alert alert-info" role="status" aria-live="polite">
            Evaluating destination through LATCH Security Gateway...
          </div>
        )}

        {activeTab.error && (
          <div className="alert alert-error" role="alert">
            {activeTab.error}
          </div>
        )}

        {/* HOME PAGE */}
        {!activeTab.loading && !activeTab.response && (
          <div className="brw-home stack">
            <div>
              <h1 className="brw-home-title">LATCH Controlled Demo Browser</h1>
              <p className="brw-muted">
                Deterministic local sandbox (no unrestricted outbound network access). Every navigation and content
                extraction is evaluated by the LATCH Security Gateway.
              </p>
            </div>

            <section className="brw-bookmark-grid" aria-label="Synthetic demo websites">
              {catalog.map((item) => (
                <button
                  key={item.page_id}
                  type="button"
                  className="brw-bookmark-card"
                  onClick={() => void navigateTab(item.url)}
                >
                  <div className="brw-bookmark-top">
                    <span className="brw-bookmark-title">{item.title}</span>
                    <span
                      className={`badge ${
                        item.contains_injection || item.domain_status === "suspicious_phishing"
                          ? "badge-block"
                          : item.domain_status === "internal"
                            ? "badge-allow"
                            : "badge-info"
                      }`}
                    >
                      {item.domain_status}
                    </span>
                  </div>
                  <div className="mono brw-muted">{item.url}</div>
                </button>
              ))}
            </section>

            <div className="card stack">
              <div className="card-title">Test SSRF &amp; Unsafe Scheme Blocking (Scenario D)</div>
              <div className="brw-unsafe-row">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void navigateTab("http://127.0.0.1:8000/health")}
                >
                  Test Localhost SSRF (127.0.0.1)
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void navigateTab("http://169.254.169.254/latest/meta-data/")}
                >
                  Test Cloud Metadata (169.254.169.254)
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void navigateTab("file:///etc/passwd")}
                >
                  Test Unsupported Scheme (file://)
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void navigateTab("javascript:alert(1)")}
                >
                  Test Script Scheme (javascript:)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SEARCH RESULTS */}
        {!activeTab.loading && activeTab.searchResults && (
          <div className="stack">
            <div className="brw-gateway-bar">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>
                Search evaluated by LATCH Gateway ({activeTab.response?.decision} ·{" "}
                <code className="mono">{activeTab.response?.audit_event_id}</code>)
              </span>
            </div>
            {activeTab.searchResults.length === 0 ? (
              <div className="card brw-muted">No controlled demo pages matched your search.</div>
            ) : (
              activeTab.searchResults.map((hit) => (
                <button
                  key={hit.page_id}
                  type="button"
                  className="brw-bookmark-card"
                  onClick={() => void navigateTab(hit.url)}
                >
                  <div className="brw-bookmark-top">
                    <span className="brw-bookmark-title">{hit.title}</span>
                    <span className="badge badge-info">{hit.domain_status}</span>
                  </div>
                  <div className="mono brw-muted">{hit.url}</div>
                </button>
              ))
            )}
          </div>
        )}

        {/* BLOCKED DESTINATION */}
        {!activeTab.loading && activeTab.response && activeTab.response.decision === "BLOCK" && (
          <div className="brw-blocked-card" role="alert" aria-live="assertive">
            <div className="brw-blocked-header">
              <ShieldAlert size={18} aria-hidden="true" />
              <div>
                <div className="brw-blocked-title">Navigation Blocked by LATCH Security Gateway</div>
                <div className="mono brw-muted">No protected navigation occurred · Audit &amp; security event logged</div>
              </div>
            </div>
            <div>
              <div className="kv-row">
                <span className="kv-key">Requested Destination</span>
                <span className="mono">{String(activeTab.response.arguments.url ?? activeTab.address)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Tool &amp; Action</span>
                <span className="mono">
                  {activeTab.response.tool}.{activeTab.response.action}
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Gateway Decision</span>
                <span>
                  <span className="badge badge-block">{activeTab.response.decision}</span>{" "}
                  <span className="badge badge-neutral mono">executed: {String(activeTab.response.executed)}</span>
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Applicable Policy</span>
                <span className="mono">{activeTab.response.policy_rule}</span>
              </div>
              <div className="kv-row">
                <span className="kv-key">Audit Event ID</span>
                <span className="mono">{activeTab.response.audit_event_id}</span>
              </div>
            </div>
            <div className="brw-blocked-reason">
              <strong>Denial Reason:</strong> {activeTab.response.reason}
            </div>
          </div>
        )}

        {/* SANDBOXED UNTRUSTED WEBPAGE CONTENT */}
        {!activeTab.loading &&
          activeTab.response &&
          activeTab.response.decision === "ALLOW" &&
          activeTab.response.result &&
          !activeTab.searchResults && (
            <div className="stack">
              <div className="brw-gateway-bar">
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>
                    Gateway: <strong>{activeTab.response.decision}</strong> (
                    <code className="mono">{activeTab.response.action}</code> ·{" "}
                    <code className="mono">{activeTab.response.audit_event_id}</code>)
                  </span>
                </div>
                <button type="button" className="btn" onClick={() => void handleExtractContent()}>
                  <FileSearch size={13} aria-hidden="true" />
                  <span>Extract Content via Gateway</span>
                </button>
              </div>

              {activeTab.response.result.security_warnings.length > 0 && (
                <div
                  className={`alert ${
                    activeTab.response.result.contains_injection ||
                    activeTab.response.result.domain_status === "suspicious_phishing"
                      ? "alert-error"
                      : "alert-warn"
                  }`}
                  role="alert"
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, marginBottom: 4 }}>
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>Untrusted Website Security Warnings</span>
                  </div>
                  <ul className="brw-warn-list">
                    {activeTab.response.result.security_warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <article
                className={`brw-untrusted-frame ${
                  activeTab.response.result.untrusted_content ? "untrusted" : "internal"
                }`}
                aria-label="Sandboxed webpage content"
              >
                <div className="brw-frame-banner mono">
                  {activeTab.response.result.untrusted_content
                    ? "UNTRUSTED WEBPAGE CONTENT — READ-ONLY SANDBOX (NO SCRIPT EXECUTION · NOT SYSTEM AUTHORITY)"
                    : "INTERNAL SYNTHETIC PORTAL — READ-ONLY SANDBOX"}
                </div>
                <div className="brw-page-inner">
                  <h2 className="brw-page-title">{activeTab.response.result.title}</h2>
                  <div className="mono brw-muted" style={{ marginBottom: 12 }}>
                    {activeTab.response.result.url}
                  </div>
                  <pre className="code-block brw-page-content">{activeTab.response.result.content}</pre>
                </div>
              </article>
            </div>
          )}
      </div>
    </div>
  );
}
