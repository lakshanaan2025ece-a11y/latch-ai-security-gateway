import type {
  AgentRecord,
  AgentRun,
  ApprovalItem,
  AuditEvent,
  BrowserCatalogItem,
  BrowserGatewayResponse,
  ChatMessage,
  DashboardSummary,
  DatabaseGatewayReadResponse,
  DatabaseGatewaySearchResponse,
  DirectoryData,
  DriveFileItem,
  DriveGatewayReadResponse,
  EmployeeProfile,
  FinanceOverview,
  GatewayExecuteRequest,
  GatewayExecuteResponse,
  MailItem,
  MailAction,
  MailActionResult,
  MailDraftResult,
  MailSendResult,
  ProjectTask,
  SecurityEvent,
  SecurityInvestigationResponse,
  SettingsPayload,
  WorkspaceExtras,
} from "../types/latch";

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:8000";

let activeSessionToken: string | null = null;
let activeEmployeeId = "employee_001";

export function setSessionCredentials(token: string | null, employeeId: string): void {
  activeSessionToken = token;
  activeEmployeeId = employeeId;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (activeSessionToken) {
    headers["X-Session-Token"] = activeSessionToken;
  } else if (activeEmployeeId) {
    headers["X-Employee-Id"] = activeEmployeeId;
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const err = await res.json();
      detail = err.detail ?? JSON.stringify(err);
    } catch {
      // ignore parse failure
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

export const latchApi = {
  health: () => apiFetch<{ status: string; service: string }>("/health"),
  listEmployees: () => apiFetch<{ employees: EmployeeProfile[] }>("/api/v1/auth/employees"),
  getCurrentEmployee: () => apiFetch<{ employee: EmployeeProfile }>("/api/v1/auth/me"),
  switchSession: (employee_id: string) =>
    apiFetch<{ session_token: string; simulated_session: boolean; employee: EmployeeProfile }>("/api/v1/auth/switch", {
      method: "POST",
      body: JSON.stringify({ employee_id }),
    }),
  getDashboardSummary: () => apiFetch<DashboardSummary>("/api/v1/dashboard/summary"),
  listAgents: () => apiFetch<{ agents: AgentRecord[] }>("/api/v1/agents"),
  executeGateway: (payload: GatewayExecuteRequest) =>
    apiFetch<GatewayExecuteResponse>("/api/v1/gateway/execute", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  runAgentChat: (prompt: string, scenario_hint?: string) =>
    apiFetch<AgentRun>("/api/v1/agent/chat", {
      method: "POST",
      body: JSON.stringify({ prompt, scenario_hint: scenario_hint ?? null }),
    }),
  listAgentRuns: () => apiFetch<{ runs: AgentRun[] }>("/api/v1/agent/runs"),
  listApprovals: () => apiFetch<{ approvals: ApprovalItem[] }>("/api/v1/approvals"),
  decideApproval: (approvalId: string, decision: "APPROVE" | "REJECT", comment?: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/approvals/${approvalId}/decision`, {
      method: "POST",
      body: JSON.stringify({ decision, comment: comment ?? null }),
    }),
  tamperApprovalTest: (approvalId: string, tamperedAmount?: number, tamperedRecipient?: string) =>
    apiFetch<Record<string, unknown>>(`/api/v1/approvals/${approvalId}/tamper-test`, {
      method: "POST",
      body: JSON.stringify({
        tampered_amount: tamperedAmount ?? 48000,
        tampered_recipient: tamperedRecipient ?? "Attacker Shell Corp",
        comment: "Scenario E simulated parameter tampering test",
      }),
    }),
  listAuditEvents: (params?: { decision?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.decision) qs.set("decision", params.decision);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ total: number; events: AuditEvent[] }>(`/api/v1/audit/events${suffix}`);
  },
  listSecurityEvents: () => apiFetch<{ events: SecurityEvent[]; scope?: string }>("/api/v1/security/events"),
  investigateSecurity: (question: string) =>
    apiFetch<SecurityInvestigationResponse>("/api/v1/security/investigate", {
      method: "POST",
      body: JSON.stringify({ question }),
    }),
  getSettings: () => apiFetch<SettingsPayload>("/api/v1/settings"),
  updatePersonalSettings: (payload: {
    display_name?: string;
    theme?: "dark-navy" | "light" | "high-contrast";
    accent_color?: "blue" | "indigo" | "emerald" | "slate";
    density?: "comfortable" | "compact";
    notifications_enabled?: boolean;
    notify_security_alerts?: boolean;
    notify_approvals?: boolean;
    notify_work_agent?: boolean;
    notify_system?: boolean;
    language?: "en-US" | "en-GB";
    date_format?: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
    time_format?: "24h" | "12h";
    timezone?: "UTC" | "Asia/Kolkata" | "America/New_York" | "Europe/London";
  }) =>
    apiFetch<{ saved: boolean }>("/api/v1/settings/personal", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  updateSystemSettings: (payload: {
    show_desktop_icons?: boolean;
    show_taskbar_clock?: boolean;
  }) =>
    apiFetch<{ saved: boolean }>("/api/v1/settings/system", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  updateAgentSettings: (payload: {
    name?: string;
    description?: string;
    response_verbosity?: "concise" | "detailed";
    require_confirmation_hints?: boolean;
    status?: "active" | "paused";
  }) =>
    apiFetch<{ saved: boolean }>("/api/v1/settings/agent", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  updateSecuritySettings: (approval_threshold_usd: number) =>
    apiFetch<{ saved: boolean; approval_threshold_usd: number }>("/api/v1/settings/security", {
      method: "PATCH",
      body: JSON.stringify({ approval_threshold_usd }),
    }),
  updateOrganizationSettings: (name: string) =>
    apiFetch<{ saved: boolean; name: string }>("/api/v1/settings/organization", {
      method: "PATCH",
      body: JSON.stringify({ name }),
    }),
  getMail: (folder = "all") =>
    apiFetch<{ emails: MailItem[]; count: number }>(`/api/v1/apps/mail?folder=${encodeURIComponent(folder)}`),
  readMail: (emailId: string) =>
    apiFetch<{ email: MailItem }>(`/api/v1/apps/mail/${encodeURIComponent(emailId)}`),
  sendMail: (
    to: string,
    subject: string,
    body: string,
    options?: { cc?: string[]; email_id?: string; in_reply_to_email_id?: string; message_kind?: "compose" | "reply" | "forward" },
  ) =>
    apiFetch<MailSendResult>("/api/v1/apps/mail/send", {
      method: "POST",
      body: JSON.stringify({ to, subject, body, ...options }),
    }),
  saveMailDraft: (draft: { email_id?: string; to?: string; cc?: string[]; subject?: string; body?: string; in_reply_to_email_id?: string; message_kind?: "compose" | "reply" | "forward" }) =>
    apiFetch<MailDraftResult>("/api/v1/apps/mail/drafts", {
      method: "POST",
      body: JSON.stringify(draft),
    }),
  mailAction: (emailId: string, action: MailAction) =>
    apiFetch<MailActionResult>(`/api/v1/apps/mail/${encodeURIComponent(emailId)}/actions`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  getDrive: (params?: { category?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set("category", params.category);
    if (params?.search) qs.set("search", params.search);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ files: DriveFileItem[]; organisation_id?: string }>(`/api/v1/apps/drive${suffix}`);
  },
  readDriveFile: (filename: string, objective?: string) =>
    apiFetch<DriveGatewayReadResponse>("/api/v1/apps/drive/read", {
      method: "POST",
      body: JSON.stringify({
        filename,
        objective: objective ?? `Open and inspect document ${filename} in Enterprise Drive`,
      }),
    }),
  searchDatabase: (payload: {
    table: string;
    search?: string;
    department?: string;
    role?: string;
    status?: string;
    requested_fields?: string[];
    objective?: string;
  }) =>
    apiFetch<DatabaseGatewaySearchResponse>("/api/v1/apps/database/search", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  readDatabaseRecord: (payload: {
    table: string;
    record_id: string;
    requested_fields?: string[];
    objective?: string;
  }) =>
    apiFetch<DatabaseGatewayReadResponse>("/api/v1/apps/database/read", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getBrowserCatalog: () =>
    apiFetch<{ demo_browser: boolean; pages: BrowserCatalogItem[] }>("/api/v1/apps/browser/catalog"),
  browserNavigate: (url: string, objective?: string) =>
    apiFetch<BrowserGatewayResponse>("/api/v1/apps/browser/navigate", {
      method: "POST",
      body: JSON.stringify({
        url,
        objective: objective ?? `Navigate to ${url} in LATCH Secure Browser`,
      }),
    }),
  browserExtract: (url: string, objective?: string) =>
    apiFetch<BrowserGatewayResponse>("/api/v1/apps/browser/extract", {
      method: "POST",
      body: JSON.stringify({
        url,
        objective: objective ?? `Extract read-only content from ${url}`,
      }),
    }),
  browserSearch: (query: string) =>
    apiFetch<BrowserGatewayResponse>("/api/v1/apps/browser/search", {
      method: "POST",
      body: JSON.stringify({ query, objective: `Search controlled demo browser for "${query}"` }),
    }),
  getFinance: () => apiFetch<FinanceOverview>("/api/v1/apps/finance"),
  getDirectory: () => apiFetch<DirectoryData>("/api/v1/apps/directory"),
  getTasks: () => apiFetch<{ tasks: ProjectTask[] }>("/api/v1/apps/tasks"),
  createTask: (title: string, due_date = "2026-12-20") =>
    apiFetch<{ task_id: string }>("/api/v1/apps/tasks", {
      method: "POST",
      body: JSON.stringify({ title, due_date }),
    }),
  getChat: () => apiFetch<{ messages: ChatMessage[] }>("/api/v1/apps/chat"),
  postChat: (channel: string, content: string) =>
    apiFetch<{ message_id: string }>("/api/v1/apps/chat", {
      method: "POST",
      body: JSON.stringify({ channel, content }),
    }),
  getWorkspaceExtras: () => apiFetch<WorkspaceExtras>("/api/v1/apps/workspace-extras"),
  resetDemo: () => apiFetch<{ status: string }>("/api/v1/demo/reset", { method: "POST" }),
};
