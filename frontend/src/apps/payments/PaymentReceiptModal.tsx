import { useEffect, useRef } from "react";
import { CheckCircle2, Clock, ShieldAlert, X } from "lucide-react";
import type { ApprovalRecord, AuditEventRecord, PaymentRequestRecord } from "./types";

interface PaymentReceiptModalProps {
  payment: PaymentRequestRecord;
  approval?: ApprovalRecord;
  auditEvents: AuditEventRecord[];
  onClose: () => void;
}

export function PaymentReceiptModal({
  payment,
  approval,
  auditEvents,
  onClose,
}: PaymentReceiptModalProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !dialog) return;

      const focusableElements = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      );
      if (focusableElements.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }

      const first = focusableElements[0];
      const last = focusableElements[focusableElements.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  const isProcessed = payment.status === "Processed";
  const isPending = payment.status.toLowerCase().includes("awaiting");

  const statusTone = isProcessed ? "allow" : isPending ? "warn" : "block";

  const linkedAudit = auditEvents.filter(
    (evt) =>
      (payment.approval_id && evt.approval_id === payment.approval_id) ||
      (payment.transaction_id && evt.state_change?.includes(payment.transaction_id)) ||
      (evt.tool === "finance" &&
        evt.action === "initiate_payment" &&
        evt.arguments?.payment_request_id === payment.payment_request_id)
  );

  return (
    <div
      className="paytm-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="paytm-modal"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="paytm-receipt-title"
        aria-describedby="paytm-receipt-description"
        tabIndex={-1}
      >
        <header className="paytm-modal-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            {isProcessed ? (
              <CheckCircle2 size={18} color="#4ade80" />
            ) : isPending ? (
              <Clock size={18} color="#fbbf24" />
            ) : (
              <ShieldAlert size={18} color="#f87171" />
            )}
            <div>
              <h2 id="paytm-receipt-title" style={{ fontSize: 14, fontWeight: 700 }}>LATCH Pay Receipt</h2>
              <div className="paytm-mono" style={{ fontSize: 11, opacity: 0.8 }}>
                {payment.payment_request_id}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="paytm-icon-btn"
            ref={closeButtonRef}
            onClick={onClose}
            aria-label="Close receipt"
          >
            <X size={15} />
          </button>
        </header>

        <div className="paytm-modal-body">
          <p id="paytm-receipt-description" className="paytm-visually-hidden">
            Payment details from the simulated local sandbox. No real money transfer occurred.
          </p>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, color: "#64748b" }}>Paid / Requested To</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "#002970" }}>{payment.recipient_name}</div>
              <div className="paytm-mono" style={{ fontSize: 11, color: "#64748b" }}>
                Recipient ID: {payment.recipient_id}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="paytm-tabular" style={{ fontSize: 22, fontWeight: 800, color: "#172033" }}>
                ${payment.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              <span className={`paytm-badge ${statusTone}`}>{payment.status}</span>
            </div>
          </div>

          <div className="paytm-kv-list" style={{ background: "#f8fafc", padding: 12, borderRadius: 12, border: "1px solid #e2e8f0" }}>
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Transaction ID</span>
              <span className="paytm-kv-v paytm-mono">{payment.transaction_id ?? "Not executed yet"}</span>
            </div>
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Reference</span>
              <span className="paytm-kv-v">{payment.reference}</span>
            </div>
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Linked Invoice</span>
              <span className="paytm-kv-v paytm-mono">{payment.invoice_id ?? "Direct Vendor Payment"}</span>
            </div>
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Requested By</span>
              <span className="paytm-kv-v paytm-mono">{payment.employee_id}</span>
            </div>
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Approval ID</span>
              <span className="paytm-kv-v paytm-mono">{payment.approval_id ?? "Auto-allowed (<= $500)"}</span>
            </div>
            {approval && (
              <>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k">Reviewer</span>
                  <span className="paytm-kv-v paytm-mono">{approval.reviewer_id ?? "Pending Review"}</span>
                </div>
                <div className="paytm-kv-item">
                  <span className="paytm-kv-k">SHA-256 Binding</span>
                  <span className="paytm-kv-v paytm-mono" title={approval.action_binding_hash}>
                    {approval.action_binding_hash.slice(0, 18)}…
                  </span>
                </div>
              </>
            )}
            <div className="paytm-kv-item">
              <span className="paytm-kv-k">Updated (UTC)</span>
              <span className="paytm-kv-v paytm-mono">{payment.updated_at}</span>
            </div>
          </div>

          {linkedAudit.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#002970" }}>
                LATCH Audit Trail ({linkedAudit.length})
              </div>
              {linkedAudit.slice(0, 4).map((evt) => (
                <div
                  key={evt.audit_event_id}
                  style={{
                    fontSize: 11.5,
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 9,
                    padding: "7px 9px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong className="paytm-mono">{evt.stage}</strong>
                    <span className="paytm-mono" style={{ color: "#64748b" }}>
                      {evt.decision} · executed={String(evt.executed)}
                    </span>
                  </div>
                  <div style={{ color: "#475569", marginTop: 2 }}>{evt.reason}</div>
                </div>
              ))}
            </div>
          )}

          <p style={{ fontSize: 11, color: "#64748b", textAlign: "center" }}>
            Simulated Local Sandbox Ledger — Zero real banking or money transfer occurred.
          </p>
        </div>
      </section>
    </div>
  );
}
