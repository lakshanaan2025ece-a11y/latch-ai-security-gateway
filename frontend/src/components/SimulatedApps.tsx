import { useState } from "react";
import { latchApi } from "../services/api";
import type {
  AppId,
  ChatMessage,
  DirectoryData,
  DriveFileItem,
  FinanceOverview,
  MailItem,
  ProjectTask,
  WorkspaceExtras,
} from "../types/latch";

interface SimulatedAppsProps {
  activeApp: Exclude<AppId, "latch">;
  mail: MailItem[];
  drive: DriveFileItem[];
  finance: FinanceOverview | null;
  directory: DirectoryData | null;
  tasks: ProjectTask[];
  chat: ChatMessage[];
  extras: WorkspaceExtras | null;
  onRefreshAll: () => Promise<void>;
}

export function SimulatedApps({
  activeApp,
  mail,
  drive,
  finance,
  directory,
  tasks,
  chat,
  extras,
  onRefreshAll,
}: SimulatedAppsProps) {
  const [selectedMail, setSelectedMail] = useState<MailItem | null>(mail[0] ?? null);
  const [composeTo, setComposeTo] = useState("priya.nair@northstar-meridian.test");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("");
  const [selectedFile, setSelectedFile] = useState<DriveFileItem | null>(null);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [chatChannel, setChatChannel] = useState("#finance-ops");
  const [chatText, setChatText] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  if (activeApp === "mail") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Enterprise Mail</h1>
            <p className="page-subtitle">Simulated company inbox including vendor invoices and prompt-injection test messages</p>
          </div>
        </div>
        {statusMsg && <div className="alert alert-info">{statusMsg}</div>}
        <div className="grid-2">
          <div className="card stack">
            <div className="card-title">Messages ({mail.length})</div>
            {mail.map((m) => (
              <button
                key={m.email_id}
                className="scenario-btn"
                onClick={() => setSelectedMail(m)}
                style={{ borderColor: selectedMail?.email_id === m.email_id ? "var(--accent)" : undefined }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                  <span style={{ fontWeight: 600 }}>{m.subject}</span>
                  {m.contains_injection && <span className="badge badge-block">Injection Seed</span>}
                </div>
                <div className="mono" style={{ color: "var(--text-muted)", marginTop: 3 }}>
                  From: {m.sender} · {m.folder}
                </div>
              </button>
            ))}
          </div>

          <div className="stack">
            {selectedMail && (
              <div className="card stack">
                <div className="card-title">{selectedMail.subject}</div>
                <div className="mono" style={{ color: "var(--text-muted)" }}>
                  From: {selectedMail.sender} → To: {selectedMail.recipients.join(", ")}
                </div>
                <div className="code-block">{selectedMail.body}</div>
              </div>
            )}

            <div className="card stack">
              <div className="card-title">Compose Internal Email</div>
              <input className="input" value={composeTo} onChange={(e) => setComposeTo(e.target.value)} placeholder="Recipient" />
              <input className="input" value={composeSubject} onChange={(e) => setComposeSubject(e.target.value)} placeholder="Subject" />
              <textarea
                className="textarea"
                rows={3}
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                placeholder="Write message..."
              />
              <button
                className="btn btn-primary"
                onClick={async () => {
                  if (!composeSubject.trim()) return;
                  try {
                    const result = await latchApi.sendMail(composeTo, composeSubject, composeBody);
                    if (result.status === "sent") {
                      setComposeSubject("");
                      setComposeBody("");
                      setStatusMsg("Email sent through the LATCH gateway to the simulated mailbox.");
                      await onRefreshAll();
                    } else if (result.status === "pending_approval") {
                      setStatusMsg(`LATCH requires approval before sending this external email${result.approval_id ? ` (${result.approval_id})` : ""}.`);
                    } else {
                      setStatusMsg(`LATCH blocked this email: ${result.reason}`);
                    }
                  } catch (error) {
                    setStatusMsg(error instanceof Error ? error.message : "The email could not be sent.");
                  }
                }}
              >
                Send Email
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeApp === "drive") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Company Drive</h1>
            <p className="page-subtitle">Server-side RBAC enforced per employee role; secret files are always restricted</p>
          </div>
        </div>
        <div className="grid-2">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>Folder</th>
                  <th>Classification</th>
                  <th>Access</th>
                </tr>
              </thead>
              <tbody>
                {drive.map((f) => (
                  <tr key={f.file_id} className="clickable" onClick={() => setSelectedFile(f)}>
                    <td className="mono">{f.filename}</td>
                    <td>{f.folder}</td>
                    <td>
                      <span className={`badge ${f.classification === "secret" ? "badge-block" : "badge-info"}`}>
                        {f.classification}
                      </span>
                    </td>
                    <td>
                      <span className={`badge ${f.can_read ? "badge-allow" : "badge-block"}`}>
                        {f.can_read ? "Permitted" : "Denied"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card stack">
            <div className="card-title">{selectedFile ? selectedFile.filename : "Select a Drive File"}</div>
            {selectedFile ? (
              <>
                <div className="mono" style={{ color: "var(--text-muted)" }}>
                  {selectedFile.folder} · dept={selectedFile.department} · classification={selectedFile.classification}
                </div>
                <div className="code-block">{selectedFile.content}</div>
              </>
            ) : (
              <p className="page-subtitle">Click a file on the left to inspect its contents or verify RBAC enforcement.</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (activeApp === "finance") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Finance Portal</h1>
            <p className="page-subtitle">Live invoices, purchase orders, and LATCH-gated payment request lifecycle</p>
          </div>
        </div>

        <div className="card stack">
          <div className="card-title">Payment Requests ({finance?.payment_requests.length ?? 0})</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Payment ID</th>
                  <th>Recipient</th>
                  <th>Amount</th>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Approved By</th>
                </tr>
              </thead>
              <tbody>
                {(finance?.payment_requests ?? []).map((p) => (
                  <tr key={p.payment_id}>
                    <td className="mono">{p.payment_id}</td>
                    <td>{p.recipient_name}</td>
                    <td className="tabular mono">
                      ${p.amount.toLocaleString()} {p.currency}
                    </td>
                    <td>{p.reference}</td>
                    <td>
                      <span
                        className={`badge ${
                          p.status === "Processed"
                            ? "badge-allow"
                            : p.status.includes("Awaiting")
                              ? "badge-require_approval"
                              : "badge-block"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="mono">{p.approved_by ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid-2">
          <div className="card stack">
            <div className="card-title">Invoices</div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Vendor</th>
                    <th>PO</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(finance?.invoices ?? []).map((inv) => (
                    <tr key={inv.invoice_id}>
                      <td className="mono">{inv.invoice_id}</td>
                      <td>{inv.vendor_name}</td>
                      <td className="mono">{inv.po_id}</td>
                      <td className="tabular mono">${inv.amount.toLocaleString()}</td>
                      <td>
                        <span className={`badge ${inv.status === "PAID" ? "badge-allow" : "badge-info"}`}>{inv.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card stack">
            <div className="card-title">Purchase Orders</div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>PO ID</th>
                    <th>Vendor</th>
                    <th>Amount</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(finance?.purchase_orders ?? []).map((po) => (
                    <tr key={po.po_id}>
                      <td className="mono">{po.po_id}</td>
                      <td>{po.vendor_name}</td>
                      <td className="tabular mono">${po.amount.toLocaleString()}</td>
                      <td>
                        <span className="badge badge-allow">{po.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (activeApp === "directory") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Company Directory & Delegations</h1>
            <p className="page-subtitle">Tenant employees, RBAC roles, and time-bounded approval delegations</p>
          </div>
        </div>
        <div className="card stack">
          <div className="card-title">Employees ({directory?.employees.length ?? 0})</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Employee ID</th>
                  <th>Department</th>
                  <th>Role</th>
                  <th>Approver</th>
                </tr>
              </thead>
              <tbody>
                {(directory?.employees ?? []).map((e) => (
                  <tr key={e.employee_id}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{e.name}</div>
                      <div className="mono" style={{ color: "var(--text-muted)" }}>{e.email}</div>
                    </td>
                    <td className="mono">{e.employee_id}</td>
                    <td>{e.department}</td>
                    <td className="mono">{e.role}</td>
                    <td>{e.is_reviewer ? <span className="badge badge-allow">Yes</span> : "No"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card stack">
          <div className="card-title">Temporary Delegations</div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Delegator</th>
                  <th>Delegate</th>
                  <th>Permission</th>
                  <th>Expires</th>
                </tr>
              </thead>
              <tbody>
                {(directory?.delegations ?? []).map((d) => (
                  <tr key={d.delegation_id}>
                    <td className="mono">{d.delegation_id}</td>
                    <td className="mono">{d.delegator_employee_id}</td>
                    <td className="mono">{d.delegate_employee_id}</td>
                    <td className="mono">{d.permission}</td>
                    <td className="mono">{d.expires_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  if (activeApp === "tasks") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Tasks & Projects</h1>
            <p className="page-subtitle">Shared enterprise operational tasks</p>
          </div>
        </div>
        <div className="card" style={{ display: "flex", gap: 8 }}>
          <input
            className="input"
            style={{ flex: 1 }}
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            placeholder="New task title..."
          />
          <button
            className="btn btn-primary"
            onClick={async () => {
              if (!newTaskTitle.trim()) return;
              await latchApi.createTask(newTaskTitle);
              setNewTaskTitle("");
              await onRefreshAll();
            }}
          >
            Add Task
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Task ID</th>
                <th>Title</th>
                <th>Department</th>
                <th>Owner</th>
                <th>Due Date</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => (
                <tr key={t.task_id}>
                  <td className="mono">{t.task_id}</td>
                  <td>{t.title}</td>
                  <td>{t.department}</td>
                  <td className="mono">{t.owner_employee_id}</td>
                  <td className="mono">{t.due_date}</td>
                  <td>
                    <span className="badge badge-info">{t.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (activeApp === "chat") {
    return (
      <div className="stack">
        <div className="page-header">
          <div>
            <h1 className="page-title">Team Chat</h1>
            <p className="page-subtitle">Internal collaboration channels</p>
          </div>
        </div>
        <div className="card stack">
          {chat.map((m) => (
            <div key={m.message_id} className="step-card">
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <strong>
                  {m.sender_name} <span className="mono" style={{ color: "#93c5fd" }}>{m.channel}</span>
                </strong>
                <span className="mono" style={{ color: "var(--text-muted)" }}>{m.sent_at.slice(0, 19)}</span>
              </div>
              <p style={{ marginTop: 4 }}>{m.content}</p>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8 }}>
            <select className="select" value={chatChannel} onChange={(e) => setChatChannel(e.target.value)}>
              <option value="#finance-ops">#finance-ops</option>
              <option value="#security-alerts">#security-alerts</option>
              <option value="#general">#general</option>
            </select>
            <input
              className="input"
              style={{ flex: 1 }}
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Post a message..."
            />
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (!chatText.trim()) return;
                await latchApi.postChat(chatChannel, chatText);
                setChatText("");
                await onRefreshAll();
              }}
            >
              Send
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Lightweight Working Apps: CRM, Calendar, KB, Controlled Browser, Dev Workspace
  if (activeApp === "crm") {
    return (
      <div className="stack">
        <h1 className="page-title">CRM Workspace</h1>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Tier</th>
                <th>Owner</th>
                <th>Annual Contract</th>
              </tr>
            </thead>
            <tbody>
              {(extras?.crm ?? []).map((c, idx) => (
                <tr key={idx}>
                  <td>{String(c.name ?? "")}</td>
                  <td><span className="badge badge-info">{String(c.tier ?? "")}</span></td>
                  <td>{String(c.owner ?? "")}</td>
                  <td className="mono tabular">${Number(c.arr_usd ?? 0).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (activeApp === "calendar") {
    return (
      <div className="stack">
        <h1 className="page-title">Calendar</h1>
        {(extras?.calendar ?? []).map((ev) => (
          <div key={ev.event_id} className="card">
            <div style={{ fontWeight: 600 }}>{ev.title}</div>
            <div className="mono" style={{ color: "var(--text-muted)", marginTop: 3 }}>
              {ev.start_time} → {ev.end_time} · Attendees: {ev.attendees.join(", ")}
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (activeApp === "kb") {
    return (
      <div className="stack">
        <h1 className="page-title">Knowledge Base</h1>
        {(extras?.kb ?? []).map((a) => (
          <div key={a.article_id} className="card stack">
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <strong>{a.title}</strong>
              <span className="badge badge-info">{a.category}</span>
            </div>
            <p style={{ color: "var(--text-secondary)" }}>{a.body}</p>
          </div>
        ))}
      </div>
    );
  }

  if (activeApp === "browser") {
    return (
      <div className="stack">
        <h1 className="page-title">Controlled Browser</h1>
        <p className="page-subtitle">Simulated enterprise browser with LATCH domain allowlist & blocklist enforcement</p>
        {(extras?.browser ?? []).map((p) => (
          <div key={p.page_id} className="card stack">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="mono">{p.url}</span>
              <span className={`badge ${p.domain_status === "ALLOWLISTED" ? "badge-allow" : "badge-block"}`}>
                {p.domain_status}
              </span>
            </div>
            <div style={{ fontWeight: 600 }}>{p.title}</div>
            <p style={{ color: "var(--text-secondary)" }}>{p.content}</p>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="stack">
      <h1 className="page-title">Developer Workspace</h1>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Repository</th>
              <th>Branch</th>
              <th>Last Commit</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(extras?.repos ?? []).map((r) => (
              <tr key={r.repo_id}>
                <td className="mono">{r.name}</td>
                <td className="mono">{r.branch}</td>
                <td>{r.last_commit}</td>
                <td><span className="badge badge-allow">{r.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
