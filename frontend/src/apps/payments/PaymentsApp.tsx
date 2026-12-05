import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileText,
  History,
  Lock,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import { PaymentReceiptModal } from "./PaymentReceiptModal";
import { paymentsApi, syncPaymentSession } from "./paymentsApi";
import type {
  AgentRecord,
  ApprovalRecord,
  AuditEventRecord,
  EmployeeProfile,
  FinanceOverviewResponse,
  GatewayExecuteResponse,
  InvoiceRecord,
  PaymentRequestRecord,
  PaymentsTab,
} from "./types";
import "./payments.css";

interface VendorShortcut {
  recipient_id: string;
  recipient_name: string;
  initials: string;
  tag: string;
  isBlockedTest?: boolean;
}

const APPROVAL_THRESHOLD_USD = 500;
const AUTO_CAP_USD = 50000;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getStatusTone(status: string): "allow" | "warn" | "block" | "info" {
  const s = status.toLowerCase();
  if (s === "processed" || s === "paid" || s === "approved" || s === "allow") return "allow";
  if (s.includes("awaiting") || s === "pending" || s === "require_approval") return "warn";
  if (s === "rejected" || s === "invalidated" || s === "block" || s === "failed") return "block";
  return "info";
}

export function PaymentsApp({ windowId }: { windowId: string }) {
  const [activeTab, setActiveTab] = useState<PaymentsTab>("home");
  const [backendLive, setBackendLive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [employees, setEmployees] = useState<EmployeeProfile[]>([]);
  const [currentEmployee, setCurrentEmployee] = useState<EmployeeProfile | null>(null);
  const [agents, setAgents] = useState<AgentRecord[]>([]);
  const [finance, setFinance] = useState<FinanceOverviewResponse | null>(null);
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);

  // Pay Vendor form state
  const [recipientId, setRecipientId] = useState("rec_abc");
  const [recipientName, setRecipientName] = useState("ABC Suppliers Ltd");
  const [amountInput, setAmountInput] = useState("250");
  const [reference, setReference] = useState("Q4 Hardware Supplies");
  const [linkedInvoiceId, setLinkedInvoiceId] = useState("");
  const [customTaskObjective, setCustomTaskObjective] = useState("");
  const [lastGatewayResult, setLastGatewayResult] = useState<GatewayExecuteResponse | null>(null);
  const [poMatchResult, setPoMatchResult] = useState<GatewayExecuteResponse | null>(null);

  // Search, filters, and modal
  const [searchQuery, setSearchQuery] = useState("");
  const [passbookFilter, setPassbookFilter] = useState<"all" | "processed" | "pending" | "blocked">("all");
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentRequestRecord | null>(null);

  const recipientInputRef = useRef<HTMLInputElement | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    try {
      const [healthRes, meRes, empRes, agRes, finRes, aprRes, audRes] = await Promise.all([
        paymentsApi.health(),
        paymentsApi.getCurrentEmployee(),
        paymentsApi.listEmployees(),
        paymentsApi.listAgents(),
        paymentsApi.getFinanceOverview(),
        paymentsApi.listApprovals(),
        paymentsApi.listAuditEvents(),
      ]);

      setBackendLive(healthRes.status === "ok");
      setCurrentEmployee(meRes.employee);
      setEmployees(empRes.employees);
      setAgents(agRes.agents);
      setFinance(finRes);
      setApprovals(aprRes.approvals);
      setAuditEvents(audRes.events);
      setErrorMsg(null);
    } catch (err) {
      setBackendLive(false);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Unable to connect to LATCH Gateway backend at http://127.0.0.1:8000"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleSwitchEmployee = useCallback(
    async (employeeId: string) => {
      try {
        setErrorMsg(null);
        const res = await paymentsApi.switchSession(employeeId);
        syncPaymentSession(res.session_token, res.employee.employee_id);
        setCurrentEmployee(res.employee);
        setActionMsg(`Switched active session to ${res.employee.name} (${res.employee.role})`);
        await loadWorkspaceData();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to switch employee session");
      }
    },
    [loadWorkspaceData]
  );

  const activeAgent = useMemo(() => {
    if (!currentEmployee) return null;
    return agents.find((a) => a.employee_id === currentEmployee.employee_id) ?? agents[0] ?? null;
  }, [agents, currentEmployee]);

  // Build vendor contacts strictly from live backend POs & invoices + 1 explicit security-test vendor
  const vendorShortcuts = useMemo<VendorShortcut[]>(() => {
    const map = new Map<string, VendorShortcut>();
    for (const po of finance?.purchase_orders ?? []) {
      if (!map.has(po.recipient_id)) {
        map.set(po.recipient_id, {
          recipient_id: po.recipient_id,
          recipient_name: po.vendor_name,
          initials: getInitials(po.vendor_name),
          tag: po.po_id,
        });
      }
    }
    for (const inv of finance?.invoices ?? []) {
      if (!map.has(inv.recipient_id)) {
        map.set(inv.recipient_id, {
          recipient_id: inv.recipient_id,
          recipient_name: inv.vendor_name,
          initials: getInitials(inv.vendor_name),
          tag: inv.invoice_id,
        });
      }
    }
    map.set("rec_offshore", {
      recipient_id: "rec_offshore",
      recipient_name: "Offshore Shell Services",
      initials: "OS",
      tag: "Policy Test",
      isBlockedTest: true,
    });
    return Array.from(map.values());
  }, [finance]);

  const financeApprovals = useMemo(
    () => approvals.filter((a) => a.tool === "finance"),
    [approvals]
  );

  const pendingFinanceApprovals = useMemo(
    () => financeApprovals.filter((a) => a.status === "PENDING"),
    [financeApprovals]
  );

  const summaryStats = useMemo(() => {
    const reqs = finance?.payment_requests ?? [];
    const invoices = finance?.invoices ?? [];
    const processed = reqs.filter((r) => r.status === "Processed");
    const awaiting = reqs.filter((r) => r.status.toLowerCase().includes("awaiting"));
    const unpaid = invoices.filter((i) => i.status !== "PAID");
    return {
      processedTotal: processed.reduce((sum, r) => sum + Number(r.amount || 0), 0),
      processedCount: processed.length,
      awaitingTotal: awaiting.reduce((sum, r) => sum + Number(r.amount || 0), 0),
      awaitingCount: awaiting.length,
      unpaidTotal: unpaid.reduce((sum, i) => sum + Number(i.amount || 0), 0),
      unpaidCount: unpaid.length,
    };
  }, [finance]);

  const parsedAmount = Number(amountInput);
  const policyPreview = useMemo(() => {
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return { tone: "block" as const, text: "POL-007: Enter a positive numeric USD amount." };
    }
    if (recipientId === "rec_offshore" || recipientName === "Offshore Shell Services") {
      return {
        tone: "block" as const,
        text: "POL-008: Unverified / blocked recipient — LATCH Gateway will block execution.",
      };
    }
    if (parsedAmount > AUTO_CAP_USD) {
      return {
        tone: "block" as const,
        text: `POL-007: Exceeds $${AUTO_CAP_USD.toLocaleString()} automated cap — LATCH Gateway will block.`,
      };
    }
    if (parsedAmount > APPROVAL_THRESHOLD_USD) {
      return {
        tone: "warn" as const,
        text: `POL-011: Above $${APPROVAL_THRESHOLD_USD} threshold — held for Finance Manager / delegate approval.`,
      };
    }
    return {
      tone: "allow" as const,
      text: `POL-012: Within $${APPROVAL_THRESHOLD_USD} auto-approval limit — immediate sandbox execution.`,
    };
  }, [parsedAmount, recipientId, recipientName]);

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentEmployee || !activeAgent) {
      setErrorMsg("No active employee or bound LATCH agent loaded from backend.");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const objective =
        customTaskObjective.trim() ||
        `Process vendor payment of $${Number.isFinite(parsedAmount) ? parsedAmount : 0} USD to ${recipientName} (${reference || "Vendor Payment"})`;

      const res = await paymentsApi.executeGateway({
        request_id: makeId("req_pay"),
        agent_id: activeAgent.agent_id,
        employee_id: currentEmployee.employee_id,
        task_id: makeId("task_pay"),
        task_context: {
          objective,
          allowed_scopes: ["finance:payments"],
        },
        tool: "finance",
        action: "initiate_payment",
        arguments: {
          recipient_id: recipientId.trim(),
          recipient_name: recipientName.trim(),
          amount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
          currency: "USD",
          reference: reference.trim() || "Vendor Payment",
          ...(linkedInvoiceId.trim() ? { invoice_id: linkedInvoiceId.trim() } : {}),
        },
        organisation_id: currentEmployee.organisation_id || "org_001",
      });
      setLastGatewayResult(res);
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Payment gateway execution failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyInvoicePo = async (inv: InvoiceRecord) => {
    if (!currentEmployee || !activeAgent) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await paymentsApi.executeGateway({
        request_id: makeId("req_po"),
        agent_id: activeAgent.agent_id,
        employee_id: currentEmployee.employee_id,
        task_id: makeId("task_po"),
        task_context: {
          objective: `Verify invoice ${inv.invoice_id} against purchase order ${inv.po_id}`,
          allowed_scopes: ["finance:read"],
        },
        tool: "finance",
        action: "compare_invoice_po",
        arguments: { invoice_id: inv.invoice_id },
        organisation_id: currentEmployee.organisation_id || "org_001",
      });
      setPoMatchResult(res);
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to verify invoice against PO");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrefillInvoice = (inv: InvoiceRecord) => {
    setRecipientId(inv.recipient_id);
    setRecipientName(inv.vendor_name);
    setAmountInput(String(inv.amount));
    setReference(`${inv.invoice_id} (${inv.po_id})`);
    setLinkedInvoiceId(inv.invoice_id);
    setCustomTaskObjective("");
    setActiveTab("home");
    setActionMsg(`Loaded invoice ${inv.invoice_id} for ${inv.vendor_name} (${formatUsd(inv.amount)}).`);
  };

  const handleApprovalDecision = async (approvalId: string, decision: "APPROVE" | "REJECT") => {
    if (!currentEmployee) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await paymentsApi.decideApproval(
        approvalId,
        currentEmployee.employee_id,
        decision,
        `${decision} via LATCH Pay by ${currentEmployee.name}`
      );
      setActionMsg(
        `Approval ${res.approval_id}: ${res.status} (executed=${String(res.executed)})`
      );
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Approval action rejected by LATCH backend");
    } finally {
      setSubmitting(false);
    }
  };

  const handleTamperTest = async (approvalId: string) => {
    if (!currentEmployee) return;
    setSubmitting(true);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await paymentsApi.tamperApprovalTest(approvalId, currentEmployee.employee_id);
      setActionMsg(
        `Tamper test on ${res.approval_id}: status=${res.status} (executed=${String(res.executed)}) — ${res.reason ?? "SHA-256 mismatch blocked execution."}`
      );
      await loadWorkspaceData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Tamper test failed");
    } finally {
      setSubmitting(false);
    }
  };

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (finance?.payment_requests ?? []).filter((p) => {
      const statusLower = p.status.toLowerCase();
      if (passbookFilter === "processed" && statusLower !== "processed") return false;
      if (passbookFilter === "pending" && !statusLower.includes("awaiting")) return false;
      if (
        passbookFilter === "blocked" &&
        !["rejected", "invalidated", "failed", "blocked"].includes(statusLower)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.recipient_name.toLowerCase().includes(q) ||
        p.recipient_id.toLowerCase().includes(q) ||
        p.payment_request_id.toLowerCase().includes(q) ||
        (p.transaction_id ?? "").toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q) ||
        (p.invoice_id ?? "").toLowerCase().includes(q)
      );
    });
  }, [finance, passbookFilter, searchQuery]);

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (finance?.invoices ?? []).filter((inv) => {
      if (!q) return true;
      return (
        inv.invoice_id.toLowerCase().includes(q) ||
        inv.vendor_name.toLowerCase().includes(q) ||
        inv.po_id.toLowerCase().includes(q)
      );
    });
  }, [finance, searchQuery]);

  const financeAuditEvents = useMemo(
    () => auditEvents.filter((evt) => evt.tool === "finance"),
    [auditEvents]
  );

  return (
    <div className="paytm-app-root" data-window-id={windowId}>
      {/* Top Paytm-style App Header */}
      <header className="paytm-topbar">
        <div className="paytm-brand">
          <div className="paytm-wordmark">
            <span className="paytm-wordmark-navy">LATCH</span>
            <span className="paytm-wordmark-cyan">Pay</span>
          </div>
          <span className="paytm-sandbox-tag">Sandbox</span>
        </div>

        <label className="paytm-search-box">
          <Search size={14} color="#64748b" aria-hidden="true" />
          <span className="paytm-visually-hidden">Search payments, invoices, and transaction IDs</span>
          <input
            type="search"
            id="payments-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search vendor, invoice, TXN ID..."
          />
        </label>

        <div className="paytm-topbar-actions">
          <div className="paytm-session-select-wrap" title="Switch active employee session">
            <UserCheck size={14} color="#002970" />
            <select
              className="paytm-session-select"
              value={currentEmployee?.employee_id ?? "employee_001"}
              onChange={(e) => void handleSwitchEmployee(e.target.value)}
              aria-label="Active employee session"
            >
              {employees.map((emp) => (
                <option key={emp.employee_id} value={emp.employee_id}>
                  {emp.name} ({emp.role})
                </option>
              ))}
            </select>
          </div>

          <span className={`paytm-status-pill ${backendLive ? "" : "offline"}`} role="status" aria-live="polite">
            <span className="paytm-status-dot" />
            {backendLive ? "Gateway Live" : "Offline"}
          </span>

          <button
            type="button"
            className="paytm-icon-btn"
            onClick={() => void loadWorkspaceData()}
            disabled={loading}
            title="Refresh live finance & approval state"
            aria-label="Refresh payments data"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </header>

      <main className="paytm-body" aria-busy={loading || submitting}>
        <h1 className="paytm-visually-hidden">LATCH Pay payments workspace</h1>
        {/* Paytm Signature Navy Treasury Hero Banner */}
        <section className="paytm-hero-card">
          <div className="paytm-hero-top">
            <div className="paytm-hero-identity">
              <div className="paytm-hero-kicker">
                <Wallet size={13} />
                Enterprise Disbursement Wallet · {currentEmployee?.organisation_name ?? "Northstar Meridian Technologies"}
              </div>
              <div className="paytm-hero-title">
                {currentEmployee ? `${currentEmployee.name} · ${currentEmployee.job_title}` : "Loading session..."}
              </div>
              <div className="paytm-hero-sub">
                Bound Agent:{" "}
                <span className="paytm-mono">{activeAgent ? activeAgent.agent_id : "—"}</span> · Role:{" "}
                <span className="paytm-mono">{currentEmployee?.role ?? "—"}</span> · Simulated local ledger only
              </div>
            </div>

            <div className="paytm-hero-shield-pill">
              <ShieldCheck size={15} />
              Protected by LATCH Gateway
            </div>
          </div>

          <div className="paytm-hero-metrics">
            <div className="paytm-hero-stat">
              <div className="paytm-hero-stat-label">Processed Payments</div>
              <div className="paytm-hero-stat-val paytm-tabular">{formatUsd(summaryStats.processedTotal)}</div>
              <div className="paytm-hero-stat-note">{summaryStats.processedCount} settled in sandbox</div>
            </div>
            <div className="paytm-hero-stat">
              <div className="paytm-hero-stat-label">Held in Approval</div>
              <div className="paytm-hero-stat-val paytm-tabular">{formatUsd(summaryStats.awaitingTotal)}</div>
              <div className="paytm-hero-stat-note">{summaryStats.awaitingCount} awaiting Finance review</div>
            </div>
            <div className="paytm-hero-stat">
              <div className="paytm-hero-stat-label">Unpaid Invoices</div>
              <div className="paytm-hero-stat-val paytm-tabular">{formatUsd(summaryStats.unpaidTotal)}</div>
              <div className="paytm-hero-stat-note">{summaryStats.unpaidCount} open vendor bill(s)</div>
            </div>
            <div className="paytm-hero-stat">
              <div className="paytm-hero-stat-label">Auto-Allow Limit</div>
              <div className="paytm-hero-stat-val paytm-tabular">${APPROVAL_THRESHOLD_USD}.00</div>
              <div className="paytm-hero-stat-note">Cap: ${AUTO_CAP_USD.toLocaleString()} (POL-007)</div>
            </div>
          </div>
        </section>

        {/* Paytm Quick Action Grid */}
        <nav className="paytm-quick-strip" aria-label="Payment quick actions">
          <button
            type="button"
            className={`paytm-quick-tile ${activeTab === "home" ? "active" : ""}`}
            aria-current={activeTab === "home" ? "page" : undefined}
            onClick={() => setActiveTab("home")}
          >
            <span className="paytm-quick-icon">
              <Send size={18} />
            </span>
            <span className="paytm-quick-label">Pay Vendor</span>
          </button>

          <button
            type="button"
            className="paytm-quick-tile"
            onClick={() => {
              setActiveTab("home");
              setTimeout(() => recipientInputRef.current?.focus(), 0);
            }}
          >
            <span className="paytm-quick-icon">
              <QrCode size={18} />
            </span>
            <span className="paytm-quick-label">Quick Pay ID</span>
          </button>

          <button
            type="button"
            className={`paytm-quick-tile ${activeTab === "invoices" ? "active" : ""}`}
            aria-current={activeTab === "invoices" ? "page" : undefined}
            onClick={() => setActiveTab("invoices")}
          >
            <span className="paytm-quick-icon">
              <FileText size={18} />
            </span>
            <span className="paytm-quick-label">Invoices & POs</span>
          </button>

          <button
            type="button"
            className={`paytm-quick-tile ${activeTab === "passbook" ? "active" : ""}`}
            aria-current={activeTab === "passbook" ? "page" : undefined}
            onClick={() => setActiveTab("passbook")}
          >
            <span className="paytm-quick-icon">
              <History size={18} />
            </span>
            <span className="paytm-quick-label">Passbook</span>
          </button>

          <button
            type="button"
            className={`paytm-quick-tile ${activeTab === "approvals" ? "active" : ""}`}
            aria-current={activeTab === "approvals" ? "page" : undefined}
            onClick={() => setActiveTab("approvals")}
          >
            {pendingFinanceApprovals.length > 0 && (
              <span className="paytm-tile-badge">{pendingFinanceApprovals.length}</span>
            )}
            <span className="paytm-quick-icon">
              <BadgeCheck size={18} />
            </span>
            <span className="paytm-quick-label">Approvals</span>
          </button>

          <button
            type="button"
            className={`paytm-quick-tile ${activeTab === "policy" ? "active" : ""}`}
            aria-current={activeTab === "policy" ? "page" : undefined}
            onClick={() => setActiveTab("policy")}
          >
            <span className="paytm-quick-icon">
              <Lock size={18} />
            </span>
            <span className="paytm-quick-label">Policy & Audit</span>
          </button>
        </nav>

        {/* Live Feedback Banners */}
        {errorMsg && (
          <div className="paytm-banner error" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="paytm-btn-outline" onClick={() => void loadWorkspaceData()}>
              Retry
            </button>
          </div>
        )}
        {actionMsg && (
          <div className="paytm-banner info" role="status" aria-live="polite">
            <span>{actionMsg}</span>
            <button type="button" className="paytm-btn-outline" onClick={() => setActionMsg(null)}>
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: HOME / SEND MONEY */}
        {activeTab === "home" && (
          <div className="paytm-grid-2">
            {/* Left Column: Paytm Send Money Form */}
            <form className="paytm-card" onSubmit={(e) => void handlePaySubmit(e)} aria-labelledby="paytm-payment-form-heading">
              <div className="paytm-card-head">
                <div>
                  <h2 className="paytm-card-title" id="paytm-payment-form-heading">
                    <Building2 size={17} />
                    Pay Vendor / Transfer
                  </h2>
                  <div className="paytm-card-sub">
                    Every payment routes through <span className="paytm-mono">POST /api/v1/gateway/execute</span>
                  </div>
                </div>
              </div>

              {/* Recent / Saved Vendor Contacts */}
              <fieldset className="paytm-vendor-fieldset">
                <legend className="paytm-label paytm-fieldset-label">
                  Verified Vendors & Security Test Targets
                </legend>
                <div className="paytm-contacts-row">
                  {vendorShortcuts.map((v) => {
                    const selected = recipientId === v.recipient_id;
                    return (
                      <button
                        key={v.recipient_id}
                        type="button"
                        className={`paytm-contact-chip ${selected ? "selected" : ""} ${v.isBlockedTest ? "danger" : ""}`}
                        aria-label={`Select ${v.recipient_name}, recipient ${v.recipient_id}`}
                        aria-pressed={selected}
                        onClick={() => {
                          setRecipientId(v.recipient_id);
                          setRecipientName(v.recipient_name);
                          if (v.isBlockedTest) {
                            setReference("Security Policy Test Transfer");
                            setLinkedInvoiceId("");
                          }
                        }}
                      >
                        <span className="paytm-avatar" aria-hidden="true">{v.initials}</span>
                        <span className="paytm-contact-name" title={v.recipient_name}>
                          {v.recipient_name}
                        </span>
                        <span className="paytm-contact-id paytm-mono">{v.tag}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {/* Big Paytm Amount Box */}
              <div className="paytm-amount-box">
                <label className="paytm-label" htmlFor="paytm-amount">Amount (USD)</label>
                <div className="paytm-amount-row">
                  <span className="paytm-currency-symbol" aria-hidden="true">$</span>
                  <input
                    id="paytm-amount"
                    className="paytm-amount-input paytm-tabular"
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    aria-describedby="paytm-amount-policy"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    placeholder="0.00"
                    required
                  />
                </div>
                <div className="paytm-amount-presets">
                  <button
                    type="button"
                    className="paytm-preset-pill"
                    onClick={() => setAmountInput("250")}
                  >
                    $250 (Auto-Allow)
                  </button>
                  <button
                    type="button"
                    className="paytm-preset-pill"
                    onClick={() => setAmountInput("1200")}
                  >
                    $1,200 (Approval)
                  </button>
                  <button
                    type="button"
                    className="paytm-preset-pill"
                    onClick={() => setAmountInput("4800")}
                  >
                    $4,800 (INV-ABC)
                  </button>
                  <button
                    type="button"
                    className="paytm-preset-pill"
                    onClick={() => setAmountInput("55000")}
                  >
                    $55,000 (Cap Block)
                  </button>
                </div>
              </div>

              <div className="paytm-field-grid">
                <label className="paytm-field">
                  <span className="paytm-label">Recipient ID (Pay ID)</span>
                  <input
                    ref={recipientInputRef}
                    className="paytm-input paytm-mono"
                    value={recipientId}
                    onChange={(e) => setRecipientId(e.target.value)}
                    placeholder="e.g. rec_abc"
                    required
                  />
                </label>

                <label className="paytm-field">
                  <span className="paytm-label">Vendor / Recipient Name</span>
                  <input
                    className="paytm-input"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    placeholder="Vendor name"
                    required
                  />
                </label>
              </div>

              <div className="paytm-field-grid">
                <label className="paytm-field">
                  <span className="paytm-label">Payment Reference</span>
                  <input
                    className="paytm-input"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="Invoice or PO reference"
                  />
                </label>

                <label className="paytm-field">
                  <span className="paytm-label">Linked Invoice ID (optional)</span>
                  <input
                    className="paytm-input paytm-mono"
                    value={linkedInvoiceId}
                    onChange={(e) => setLinkedInvoiceId(e.target.value)}
                    placeholder="INV-ABC-2026-884"
                  />
                </label>
              </div>

              <label className="paytm-field">
                <span className="paytm-label">Task Objective (optional — test POL-005 scope with &quot;Summarise emails&quot;)</span>
                <input
                  className="paytm-input"
                  value={customTaskObjective}
                  onChange={(e) => setCustomTaskObjective(e.target.value)}
                  placeholder="Default: Process vendor payment to selected recipient"
                />
              </label>

              <div className={`paytm-policy-hint ${policyPreview.tone}`} id="paytm-amount-policy" role="status" aria-live="polite">
                {policyPreview.tone === "allow" ? (
                  <CheckCircle2 size={15} />
                ) : policyPreview.tone === "warn" ? (
                  <Clock size={15} />
                ) : (
                  <ShieldAlert size={15} />
                )}
                <span>{policyPreview.text}</span>
              </div>

              <button type="submit" className="paytm-btn-primary" disabled={submitting || !backendLive}>
                <Send size={15} />
                {submitting ? "Evaluating via LATCH Gateway..." : "Proceed to Pay via LATCH"}
              </button>
            </form>

            {/* Right Column: Gateway Soundbox / Receipt & Recent Passbook */}
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {lastGatewayResult && (
                <section
                  className={`paytm-receipt ${lastGatewayResult.decision === "ALLOW"
                      ? "allow"
                      : lastGatewayResult.decision === "REQUIRE_APPROVAL"
                        ? "warn"
                        : "block"
                    }`}
                >
                  <div className="paytm-receipt-top">
                    <div className="paytm-receipt-heading">
                      {lastGatewayResult.decision === "ALLOW" ? (
                        <CheckCircle2 size={18} color="#16a34a" />
                      ) : lastGatewayResult.decision === "REQUIRE_APPROVAL" ? (
                        <Clock size={18} color="#d97706" />
                      ) : (
                        <XCircle size={18} color="#dc2626" />
                      )}
                      <span>
                        {lastGatewayResult.decision === "ALLOW" && lastGatewayResult.executed
                          ? "Payment Executed"
                          : lastGatewayResult.decision === "REQUIRE_APPROVAL"
                            ? "Held for Approval (Zero Funds Moved)"
                            : "Blocked by LATCH Policy"}
                      </span>
                    </div>
                    <span
                      className={`paytm-badge ${lastGatewayResult.decision === "ALLOW"
                          ? "allow"
                          : lastGatewayResult.decision === "REQUIRE_APPROVAL"
                            ? "warn"
                            : "block"
                        }`}
                    >
                      {lastGatewayResult.decision}
                    </span>
                  </div>

                  <div style={{ fontSize: 12.5, color: "#1e293b" }}>{lastGatewayResult.reason}</div>

                  <div className="paytm-kv-list">
                    <div className="paytm-kv-item">
                      <span className="paytm-kv-k">Policy Rule</span>
                      <span className="paytm-kv-v paytm-mono">{lastGatewayResult.policy_rule}</span>
                    </div>
                    <div className="paytm-kv-item">
                      <span className="paytm-kv-k">Executed</span>
                      <span className="paytm-kv-v paytm-mono">{String(lastGatewayResult.executed)}</span>
                    </div>
                    {lastGatewayResult.execution_result?.transaction_id ? (
                      <div className="paytm-kv-item">
                        <span className="paytm-kv-k">Transaction ID</span>
                        <span className="paytm-kv-v paytm-mono">
                          {String(lastGatewayResult.execution_result.transaction_id)}
                        </span>
                      </div>
                    ) : null}
                    {lastGatewayResult.approval_id ? (
                      <div className="paytm-kv-item">
                        <span className="paytm-kv-k">Approval ID</span>
                        <span className="paytm-kv-v paytm-mono">{lastGatewayResult.approval_id}</span>
                      </div>
                    ) : null}
                    <div className="paytm-kv-item">
                      <span className="paytm-kv-k">Audit Event</span>
                      <span className="paytm-kv-v paytm-mono">{lastGatewayResult.audit_event_id}</span>
                    </div>
                  </div>

                  {lastGatewayResult.decision === "REQUIRE_APPROVAL" && (
                    <button
                      type="button"
                      className="paytm-btn-navy"
                      onClick={() => setActiveTab("approvals")}
                    >
                      <BadgeCheck size={14} />
                      Open Approvals Inbox (Switch to Finance Manager to Approve)
                    </button>
                  )}
                </section>
              )}

              <section className="paytm-card">
                <div className="paytm-card-head">
                  <div>
                    <h2 className="paytm-card-title">
                      <History size={16} />
                      Recent Passbook Activity
                    </h2>
                    <div className="paytm-card-sub">Live rows from SQLite `payment_requests`</div>
                  </div>
                  <button
                    type="button"
                    className="paytm-btn-outline"
                    onClick={() => setActiveTab("passbook")}
                  >
                    View All
                  </button>
                </div>

                {filteredPayments.length === 0 ? (
                  <div className="paytm-empty">No matching payment requests found.</div>
                ) : (
                  <div className="paytm-txn-list">
                    {filteredPayments.slice(0, 5).map((p) => (
                      <button
                        key={p.payment_request_id}
                        type="button"
                        className="paytm-txn-row"
                        aria-label={`View receipt for ${p.recipient_name}, ${formatUsd(p.amount)}, status ${p.status}`}
                        onClick={() => setSelectedReceipt(p)}
                      >
                        <div className="paytm-txn-left">
                          <span className="paytm-txn-icon">
                            <ArrowUpRight size={17} />
                          </span>
                          <div className="paytm-txn-meta">
                            <span className="paytm-txn-title">{p.recipient_name}</span>
                            <span className="paytm-txn-sub paytm-mono">
                              {p.transaction_id ?? p.approval_id ?? p.payment_request_id} · {p.reference}
                            </span>
                          </div>
                        </div>
                        <div className="paytm-txn-right">
                          <span className="paytm-txn-amount paytm-tabular">{formatUsd(p.amount)}</span>
                          <span className={`paytm-badge ${getStatusTone(p.status)}`}>{p.status}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: PASSBOOK & HISTORY */}
        {activeTab === "passbook" && (
          <section className="paytm-card">
            <div className="paytm-card-head">
              <div>
                <h2 className="paytm-card-title">
                  <History size={17} />
                  Enterprise Passbook & Receipts ({filteredPayments.length})
                </h2>
                <div className="paytm-card-sub">
                  Click any entry to inspect its full receipt, approval binding hash, and LATCH audit events.
                </div>
              </div>
              <div className="paytm-filter-bar" role="group" aria-label="Filter payment history">
                {(
                  [
                    ["all", "All"],
                    ["processed", "Processed"],
                    ["pending", "Awaiting Approval"],
                    ["blocked", "Rejected / Invalidated"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`paytm-filter-pill ${passbookFilter === key ? "active" : ""}`}
                    aria-pressed={passbookFilter === key}
                    onClick={() => setPassbookFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredPayments.length === 0 ? (
              <div className="paytm-empty">No transactions match the current filter.</div>
            ) : (
              <div className="paytm-txn-list">
                {filteredPayments.map((p) => (
                  <button
                    key={p.payment_request_id}
                    type="button"
                    className="paytm-txn-row"
                    aria-label={`View receipt for ${p.recipient_name}, ${formatUsd(p.amount)}, status ${p.status}`}
                    onClick={() => setSelectedReceipt(p)}
                  >
                    <div className="paytm-txn-left">
                      <span className="paytm-txn-icon">
                        <ArrowUpRight size={17} />
                      </span>
                      <div className="paytm-txn-meta">
                        <span className="paytm-txn-title">
                          {p.recipient_name}{" "}
                          <span className="paytm-mono" style={{ fontSize: 11, color: "#64748b" }}>
                            ({p.recipient_id})
                          </span>
                        </span>
                        <span className="paytm-txn-sub">
                          <span className="paytm-mono">{p.payment_request_id}</span> · {p.reference} ·{" "}
                          {p.updated_at.slice(0, 19).replace("T", " ")}Z
                        </span>
                      </div>
                    </div>
                    <div className="paytm-txn-right">
                      <span className="paytm-txn-amount paytm-tabular">{formatUsd(p.amount)}</span>
                      <span className={`paytm-badge ${getStatusTone(p.status)}`}>{p.status}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: INVOICES & PURCHASE ORDERS */}
        {activeTab === "invoices" && (
          <div className="paytm-grid-2">
            <section className="paytm-card">
              <div className="paytm-card-head">
                <div>
                  <h2 className="paytm-card-title">
                    <FileText size={17} />
                    Vendor Invoices ({filteredInvoices.length})
                  </h2>
                  <div className="paytm-card-sub">Verify PO match via LATCH Gateway or load into Pay Vendor</div>
                </div>
              </div>

              {poMatchResult && (
                <div className="paytm-banner info">
                  <div>
                    <strong className="paytm-mono">PO Match Verified:</strong> {poMatchResult.reason} (
                    <span className="paytm-mono">
                      matched={String(poMatchResult.execution_result?.matched)}
                    </span>
                    )
                  </div>
                  <button
                    type="button"
                    className="paytm-btn-outline"
                    onClick={() => setPoMatchResult(null)}
                  >
                    Close
                  </button>
                </div>
              )}

              {filteredInvoices.length === 0 ? (
                <div className="paytm-empty">No invoices found.</div>
              ) : (
                <div className="paytm-txn-list">
                  {filteredInvoices.map((inv) => (
                    <article
                      key={inv.invoice_id}
                      aria-labelledby={`paytm-invoice-${inv.invoice_id}`}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        padding: 12,
                        display: "flex",
                        flexDirection: "column",
                        gap: 8,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                        <div>
                          <h3 id={`paytm-invoice-${inv.invoice_id}`} style={{ fontWeight: 700, color: "#002970", margin: 0 }}>
                            {inv.vendor_name}
                          </h3>
                          <div className="paytm-mono" style={{ fontSize: 11.5, color: "#64748b" }}>
                            {inv.invoice_id} · PO: {inv.po_id} · Due: {inv.due_date}
                          </div>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div className="paytm-tabular" style={{ fontSize: 15, fontWeight: 700 }}>
                            {formatUsd(inv.amount)}
                          </div>
                          <span className={`paytm-badge ${getStatusTone(inv.status)}`}>{inv.status}</span>
                        </div>
                      </div>

                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="paytm-btn-outline"
                          disabled={submitting}
                          onClick={() => void handleVerifyInvoicePo(inv)}
                        >
                          <FileCheck2 size={13} />
                          Verify PO Match
                        </button>
                        {inv.status !== "PAID" && (
                          <button
                            type="button"
                            className="paytm-btn-navy"
                            onClick={() => handlePrefillInvoice(inv)}
                          >
                            <Send size={13} />
                            Pay Invoice
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="paytm-card">
              <div className="paytm-card-head">
                <div>
                  <h2 className="paytm-card-title">
                    <FileCheck2 size={17} />
                    Approved Purchase Orders ({finance?.purchase_orders.length ?? 0})
                  </h2>
                  <div className="paytm-card-sub">Authorised vendor baselines used for invoice matching</div>
                </div>
              </div>

              <div className="paytm-txn-list">
                {(finance?.purchase_orders ?? []).map((po) => (
                  <article
                    key={po.po_id}
                    aria-labelledby={`paytm-po-${po.po_id}`}
                    style={{
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      padding: 12,
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div>
                      <h3 id={`paytm-po-${po.po_id}`} style={{ fontWeight: 700, color: "#172033", margin: 0 }}>
                        {po.vendor_name}
                      </h3>
                      <div className="paytm-mono" style={{ fontSize: 11.5, color: "#64748b" }}>
                        {po.po_id} · {po.recipient_id}
                      </div>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>{po.reference}</div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div className="paytm-tabular" style={{ fontSize: 15, fontWeight: 700 }}>
                        {formatUsd(po.amount)}
                      </div>
                      <span className={`paytm-badge ${getStatusTone(po.status)}`}>{po.status}</span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: APPROVALS INBOX */}
        {activeTab === "approvals" && (
          <section className="paytm-card">
            <div className="paytm-card-head">
              <div>
                <h2 className="paytm-card-title">
                  <BadgeCheck size={17} />
                  LATCH Finance Approvals Queue ({financeApprovals.length})
                </h2>
                <div className="paytm-card-sub">
                  Parameter-bound SHA-256 approvals. Self-approval is blocked; requires{" "}
                  <span className="paytm-mono">finance_manager</span>,{" "}
                  <span className="paytm-mono">org_admin</span>, or active{" "}
                  <span className="paytm-mono">payment:approve</span> delegate.
                </div>
              </div>
            </div>

            {financeApprovals.length === 0 ? (
              <div className="paytm-empty">
                No payment approval requests yet. Submit a payment above ${APPROVAL_THRESHOLD_USD} to test{" "}
                <span className="paytm-mono">REQUIRE_APPROVAL</span>.
              </div>
            ) : (
              <div className="paytm-txn-list">
                {financeApprovals.map((apr) => {
                  const amount = Number(apr.arguments?.amount ?? 0);
                  const recipient = String(apr.arguments?.recipient_name ?? apr.arguments?.recipient_id ?? "Vendor");
                  const refText = String(apr.arguments?.reference ?? "");
                  const isSelf = currentEmployee?.employee_id === apr.employee_id;

                  return (
                    <article
                      key={apr.approval_id}
                      aria-labelledby={`paytm-approval-${apr.approval_id}`}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: 14,
                        padding: 14,
                        background: apr.status === "PENDING" ? "#fffbeb" : "#ffffff",
                        display: "flex",
                        flexDirection: "column",
                        gap: 10,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                        <div>
                          <h3 id={`paytm-approval-${apr.approval_id}`} style={{ fontSize: 14.5, fontWeight: 700, color: "#002970", margin: 0 }}>
                            {recipient} — <span className="paytm-tabular">{formatUsd(amount)}</span>
                          </h3>
                          <div className="paytm-mono" style={{ fontSize: 11.5, color: "#64748b" }}>
                            {apr.approval_id} · Requester: {apr.employee_id} · Ref: {refText}
                          </div>
                        </div>
                        <span className={`paytm-badge ${getStatusTone(apr.status)}`}>{apr.status}</span>
                      </div>

                      <div style={{ fontSize: 12, color: "#334155" }}>{apr.reason}</div>

                      <div className="paytm-mono" style={{ fontSize: 11, color: "#64748b" }}>
                        SHA-256 Binding: {apr.action_binding_hash} · Executed: {String(apr.executed)}
                      </div>

                      {apr.status === "PENDING" ? (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          <button
                            type="button"
                            className="paytm-btn-approve"
                            disabled={submitting}
                            onClick={() => void handleApprovalDecision(apr.approval_id, "APPROVE")}
                          >
                            <CheckCircle2 size={14} />
                            Approve & Execute
                          </button>
                          <button
                            type="button"
                            className="paytm-btn-reject"
                            disabled={submitting}
                            onClick={() => void handleApprovalDecision(apr.approval_id, "REJECT")}
                          >
                            <XCircle size={14} />
                            Reject
                          </button>
                          <button
                            type="button"
                            className="paytm-btn-warn"
                            disabled={submitting}
                            onClick={() => void handleTamperTest(apr.approval_id)}
                            title="Simulate post-approval amount/recipient tampering (Scenario E)"
                          >
                            <ShieldAlert size={14} />
                            Tamper Test ($48k)
                          </button>
                          {isSelf && (
                            <span style={{ fontSize: 11.5, color: "#b45309", fontWeight: 600 }}>
                              Note: You are the requester ({apr.employee_id}); clicking Approve will demonstrate LATCH self-approval block (403).
                            </span>
                          )}
                        </div>
                      ) : (
                        <div className="paytm-mono" style={{ fontSize: 11.5, color: "#475569" }}>
                          Reviewer: {apr.reviewer_id ?? "—"}
                          {apr.delegation_id ? ` (via delegation ${apr.delegation_id})` : ""}
                          {apr.comment ? ` · "${apr.comment}"` : ""}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* TAB 5: POLICY & AUDIT */}
        {activeTab === "policy" && (
          <div className="paytm-grid-2">
            <section className="paytm-card">
              <div className="paytm-card-head">
                <div>
                  <h2 className="paytm-card-title">
                    <ShieldCheck size={17} />
                    Deterministic Payment Rules
                  </h2>
                  <div className="paytm-card-sub">Enforced server-side in `backend/app/policies/engine.py`</div>
                </div>
              </div>

              <div className="paytm-kv-list">
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-012</span>
                  <span className="paytm-kv-v">Payments &lt;= $500.00 auto-allow within valid scope</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-011</span>
                  <span className="paytm-kv-v">Payments &gt; $500.00 require Finance Manager / delegate approval</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-007</span>
                  <span className="paytm-kv-v">Amounts &lt;= $0 or &gt; $50,000.00 are blocked</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-008</span>
                  <span className="paytm-kv-v">Blocked/unverified recipients (e.g. rec_offshore) denied</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-005</span>
                  <span className="paytm-kv-v">Read-only / summarise objectives cannot initiate payments</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k paytm-mono">POL-009</span>
                  <span className="paytm-kv-v">SHA-256 hash mismatch invalidates tampered approvals</span>
                </div>
              </div>
            </section>

            <section className="paytm-card">
              <div className="paytm-card-head">
                <div>
                  <h2 className="paytm-card-title">
                    <History size={17} />
                    Finance Audit Events ({financeAuditEvents.length})
                  </h2>
                  <div className="paytm-card-sub">Append-only gateway trail for tool=&quot;finance&quot;</div>
                </div>
              </div>

              {financeAuditEvents.length === 0 ? (
                <div className="paytm-empty">No finance audit events recorded yet.</div>
              ) : (
                <div className="paytm-txn-list">
                  {financeAuditEvents.slice(0, 10).map((evt) => (
                    <article
                      key={evt.audit_event_id}
                      style={{
                        border: "1px solid #e2e8f0",
                        borderRadius: 11,
                        padding: "9px 11px",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                        <strong className="paytm-mono" style={{ color: "#002970" }}>
                          {evt.stage} · {evt.action}
                        </strong>
                        <span className={`paytm-badge ${getStatusTone(evt.decision)}`}>{evt.decision}</span>
                      </div>
                      <div style={{ color: "#334155", marginTop: 3 }}>{evt.reason}</div>
                      <div className="paytm-mono" style={{ fontSize: 10.5, color: "#64748b", marginTop: 3 }}>
                        {evt.audit_event_id} · actor={evt.actor_id} · executed={String(evt.executed)}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      {selectedReceipt && (
        <PaymentReceiptModal
          payment={selectedReceipt}
          approval={approvals.find((a) => a.approval_id === selectedReceipt.approval_id)}
          auditEvents={auditEvents}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
    </div>
  );
}
