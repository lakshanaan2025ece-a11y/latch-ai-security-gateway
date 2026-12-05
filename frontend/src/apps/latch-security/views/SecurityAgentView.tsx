import { useState } from "react";
import { Lock, Search, Send, ShieldQuestion } from "lucide-react";
import type { SecurityInvestigationResponse } from "../../../types/latch";
import { securityApi } from "../services/securityApi";

const ANALYST_PRESETS = [
  "Investigate the malicious supplier workflow.",
  "Investigate browser prompt injection and blocked actions.",
  "Why was the payment blocked or held?",
  "Investigate repeated unauthorized employee-data access.",
  "Investigate blocked Drive document access.",
];

export function SecurityAgentView() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SecurityInvestigationResponse | null>(null);

  async function runInvestigation(query: string) {
    const trimmed = query.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await securityApi.investigate(trimmed);
      setResult(res);
      setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Security investigation failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack">
      <div className="ls-readonly-banner" role="note">
        <Lock size={14} aria-hidden="true" />
        <span>
          <strong>Read-Only Security Analyst</strong> (Deterministic Fallback): Queries only authorised audit &amp;
          security records. Cannot approve actions, execute tools, alter audit logs, or override LATCH Gateway policies.
        </span>
      </div>

      <div className="card stack">
        <div className="card-title">Ask LATCH Security Agent</div>
        <div className="ls-preset-row">
          {ANALYST_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className="ls-preset-chip"
              disabled={loading}
              onClick={() => void runInvestigation(preset)}
            >
              <Search size={12} aria-hidden="true" />
              <span>{preset}</span>
            </button>
          ))}
        </div>

        <form
          className="ls-query-form"
          onSubmit={(e) => {
            e.preventDefault();
            void runInvestigation(question);
          }}
        >
          <label htmlFor="ls-analyst-input" className="sr-only">
            Ask the Security Analyst a question about authorised audit events
          </label>
          <input
            id="ls-analyst-input"
            className="input"
            style={{ flex: 1 }}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask why an action was blocked, correlate suspicious activity, or summarize an incident..."
            disabled={loading}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={loading || !question.trim()}
            aria-label="Run read-only security investigation"
          >
            <Send size={14} aria-hidden="true" />
            <span>{loading ? "Analyzing..." : "Investigate"}</span>
          </button>
        </form>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {result ? (
        <div className="card stack" aria-live="polite">
          <div className="ls-analyst-result-header">
            <div>
              <div style={{ fontWeight: 600 }}>{result.question}</div>
              <div className="mono ls-muted">
                provider={result.provider} · read_only={String(result.read_only)} · scope={result.scope} ·
                evidence={result.evidence_count}
              </div>
            </div>
            <span className="badge badge-info">Read-Only Analysis</span>
          </div>

          <div className="alert alert-info" style={{ marginBottom: 0 }}>
            {result.summary}
          </div>

          {result.findings.length > 0 && (
            <div>
              <div className="card-title">Verified Findings</div>
              <ul className="ls-bullet-list">
                {result.findings.map((f, idx) => (
                  <li key={idx}>{f}</li>
                ))}
              </ul>
            </div>
          )}

          {result.policy_recommendations.length > 0 && (
            <div>
              <div className="card-title">Policy Recommendations (Human Review Required)</div>
              <ul className="ls-bullet-list">
                {result.policy_recommendations.map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </div>
          )}

          {result.correlated_events.length > 0 && (
            <div>
              <div className="card-title">Correlated Audit Evidence ({result.correlated_events.length})</div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>UTC Time</th>
                      <th>Employee</th>
                      <th>Tool Action</th>
                      <th>Rule</th>
                      <th>Decision</th>
                      <th>Executed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.correlated_events.map((ev) => (
                      <tr key={ev.event_id}>
                        <td className="mono">{ev.timestamp.replace("T", " ").slice(0, 19)}</td>
                        <td className="mono">{ev.employee_id}</td>
                        <td className="mono">
                          {ev.tool}.{ev.action}
                        </td>
                        <td className="mono">{ev.policy_rule ?? "—"}</td>
                        <td>
                          <span className={`badge badge-${ev.decision.toLowerCase()}`}>{ev.decision}</span>
                        </td>
                        <td className="mono">{String(ev.executed)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="card ls-empty">
          <ShieldQuestion size={26} aria-hidden="true" />
          <p>Run an investigation prompt above to analyze real audit and security records within your authorised scope.</p>
        </div>
      )}
    </div>
  );
}
