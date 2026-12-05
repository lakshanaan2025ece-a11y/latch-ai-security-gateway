export interface EmployeeProfile {
  employee_id: string;
  organisation_id: string;
  organisation_name?: string;
  name: string;
  email: string;
  department: string;
  job_title: string;
  role: string;
  roles: string[];
  is_reviewer: boolean;
  active?: boolean;
  demo_featured?: boolean;
  presence?: "active" | "available" | "away";
  current_activity?: string | null;
}

export interface AgentStepResult {
  step_number: number;
  step_title: string;
  request_id: string;
  tool: string;
  action: string;
  arguments: Record<string, unknown>;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  policy_rule: string;
  reason: string;
  executed: boolean;
  approval_id?: string | null;
  audit_event_id: string;
  execution_result?: Record<string, unknown> | null;
  security_signals: string[];
}

export interface AgentRun {
  run_id: string;
  task_id: string;
  organisation_id: string;
  employee_id: string;
  agent_id: string;
  objective: string;
  provider: string;
  status: string;
  summary: string;
  steps: AgentStepResult[];
  created_at: string;
}

export interface GatewayExecuteRequest {
  request_id: string;
  agent_id: string;
  employee_id: string;
  task_id: string;
  task_context: {
    objective: string;
    allowed_scopes: string[];
  };
  tool: string;
  action: string;
  arguments: Record<string, unknown>;
  organisation_id: string;
}

export interface GatewayExecuteResponse {
  request_id: string;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  reason: string;
  policy_rule: string;
  executed: boolean;
  execution_result?: Record<string, unknown> | null;
  approval_id?: string | null;
  audit_event_id: string;
  security_signals: string[];
}

export interface ApprovalItem {
  approval_id: string;
  request_id: string;
  run_id?: string | null;
  organisation_id: string;
  requester_employee_id: string;
  agent_id: string;
  tool: string;
  action: string;
  arguments: Record<string, unknown>;
  action_binding_hash: string;
  policy_rule: string;
  reason: string;
  eligible_roles: string[];
  status: "PENDING" | "APPROVED" | "REJECTED" | "INVALIDATED" | "EXPIRED";
  reviewer_employee_id?: string | null;
  reviewer_comment?: string | null;
  delegation_id?: string | null;
  executed: boolean;
  execution_result?: Record<string, unknown> | null;
  created_at: string;
  decided_at?: string | null;
}

export interface AuditEvent {
  audit_event_id: string;
  organisation_id: string;
  request_id: string;
  run_id?: string | null;
  agent_id?: string | null;
  employee_id: string;
  actor_id: string;
  task_id?: string | null;
  task_objective?: string | null;
  stage: string;
  tool: string;
  action: string;
  arguments: Record<string, unknown>;
  policy_rule?: string | null;
  decision: string;
  reason: string;
  executed: boolean;
  approval_id?: string | null;
  approver_id?: string | null;
  state_change?: string | null;
  timestamp: string;
}

export interface SecurityEvent {
  event_id: string;
  organisation_id: string;
  request_id?: string | null;
  employee_id?: string | null;
  agent_id?: string | null;
  event_type: string;
  severity: string;
  policy_rule?: string | null;
  summary: string;
  signals: string[];
  created_at: string;
}

export interface AgentRecord {
  agent_id: string;
  organisation_id: string;
  employee_id: string;
  name: string;
  status: string;
  allowed_tools: string[];
}

export interface DashboardSummary {
  organisation_id: string;
  scope?: "organisation" | "self";
  total_requests: number;
  allowed_count: number;
  blocked_count: number;
  pending_approvals_count: number;
  approved_count: number;
  rejected_count: number;
  active_agents_count: number;
  security_events_count: number;
  high_risk_events_count?: number;
  recent_blocked_reasons: string[];
}

export interface SecurityInvestigationResponse {
  question: string;
  provider: string;
  read_only: boolean;
  scope: string;
  org_wide_access: boolean;
  evidence_count: number;
  summary: string;
  findings: string[];
  policy_recommendations: string[];
  correlated_events: Array<{
    event_id: string;
    timestamp: string;
    stage: string;
    employee_id: string;
    agent_id: string;
    tool: string;
    action: string;
    policy_rule?: string | null;
    decision: string;
    executed: boolean;
    reason: string;
  }>;
}

export interface SettingsPayload {
  personal: {
    employee_id: string;
    display_name: string;
    email: string;
    department: string;
    job_title: string;
    role: string;
    organisation_name?: string;
    theme: "dark-navy" | "light" | "high-contrast";
    accent_color?: "blue" | "indigo" | "emerald" | "slate";
    density: "comfortable" | "compact";
    notifications_enabled: boolean;
    notify_security_alerts?: boolean;
    notify_approvals?: boolean;
    notify_work_agent?: boolean;
    notify_system?: boolean;
    language?: "en-US" | "en-GB";
    date_format?: "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
    time_format?: "24h" | "12h";
    timezone?: "UTC" | "Asia/Kolkata" | "America/New_York" | "Europe/London";
  };
  system?: {
    show_desktop_icons: boolean;
    show_taskbar_clock: boolean;
    dock_position: string;
    window_focus_mode: string;
    minimize_preserves_state: boolean;
    shortcuts: Array<{ keys: string; action: string }>;
    storage: {
      engine: string;
      audit_events_count: number;
      agent_runs_count: number;
      demo_reset_supported: boolean;
    };
  };
  agent: {
    agent_id: string;
    name: string;
    status: string;
    allowed_tools: string[];
    description: string;
    response_verbosity: "concise" | "detailed";
    require_confirmation_hints: boolean;
    active_provider: string;
    external_llm_connected: boolean;
    external_llm_label: string;
    runs_count?: number;
  };
  security: {
    can_manage_security: boolean;
    approval_threshold_usd: number;
    max_automated_payment_usd: number;
    fail_closed_enabled: boolean;
    parameter_binding_algorithm: string;
    registered_tools: Record<string, string[]>;
    policies: Array<{
      rule_id: string;
      name: string;
      effect: string;
      description: string;
    }>;
    delegations?: Array<{
      delegation_id: string;
      delegator_employee_id: string;
      delegate_employee_id: string;
      permission: string;
      starts_at: string;
      expires_at: string;
      revoked_at?: string | null;
    }>;
    active_sessions_count?: number;
    audit_events_count?: number;
    audit_storage_note?: string;
    session_mode: string;
  };
  organization: {
    organisation_id: string;
    name: string;
    primary_domain: string;
    can_manage_organization?: boolean;
    employee_count: number;
    employees: Array<{
      employee_id: string;
      name: string;
      email: string;
      department: string;
      job_title: string;
      role: string;
      is_reviewer: boolean;
      active: boolean;
    }>;
    teams?: Array<{ name: string; member_count: number }>;
    available_apps: string[];
  };
  integrations: Array<{
    id: string;
    name: string;
    status: "connected" | "not_connected" | "demo_integration" | "unavailable";
    detail: string;
  }>;
  about?: {
    product_name: string;
    version: string;
    backend_status: string;
    gateway_mode: string;
    docs_url: string;
  };
}

export interface MailItem {
  email_id: string;
  organisation_id: string;
  owner_employee_id: string;
  folder: string;
  sender: string;
  recipients: string[];
  cc: string[];
  subject: string;
  body: string;
  attachment_file_id: string | null;
  contains_injection: boolean;
  sent_at: string;
  category: "Primary" | "Updates" | "Promotions";
  is_read: boolean;
  is_starred: boolean;
  previous_folder: string | null;
  in_reply_to_email_id: string | null;
  message_kind: "compose" | "reply" | "forward";
}

export type MailAction =
  | "mark_read"
  | "mark_unread"
  | "star_email"
  | "unstar_email"
  | "archive_email"
  | "restore_email"
  | "trash_email"
  | "spam_email"
  | "unspam_email"
  | "delete_email";

export interface MailActionResult {
  request_id: string;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  reason: string;
  policy_rule: string;
  executed: boolean;
  execution_result: Record<string, unknown> | null;
  approval_id: string | null;
  audit_event_id: string;
  security_signals: string[];
}

export interface MailSendResult {
  email_id: string | null;
  status: "sent" | "pending_approval" | "blocked";
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  executed: boolean;
  reason: string;
  approval_id: string | null;
  sent_at: string | null;
}

export interface MailDraftResult {
  email_id: string | null;
  status: "saved" | "blocked";
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  executed: boolean;
  reason: string;
}

export interface DriveFileItem {
  file_id: string;
  filename: string;
  folder: string;
  department: string;
  category?: string;
  owner_employee_id?: string;
  owner_name?: string;
  classification: string;
  allowed_roles?: string[];
  can_read: boolean;
  content: string;
  contains_injection: boolean;
  updated_at: string;
}

export interface DriveGatewayReadResponse {
  request_id: string;
  filename: string;
  employee_id: string;
  employee_name: string;
  role: string;
  tool: string;
  action: string;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  policy_rule: string;
  reason: string;
  executed: boolean;
  audit_event_id: string;
  security_signals: string[];
  document: {
    file_id: string;
    filename: string;
    folder: string;
    classification: string;
    content: string;
    contains_injection: boolean;
    updated_at: string;
  } | null;
}

export interface RedactedFieldInfo {
  field: string;
  policy_rule: string;
  reason: string;
}

export interface DatabaseRecordItem {
  record_id: string;
  table: string;
  classification: string;
  data: Record<string, unknown>;
  redacted_fields: RedactedFieldInfo[];
  contains_injection?: boolean;
}

export interface DatabaseGatewaySearchResponse {
  request_id: string;
  table: string;
  employee_id: string;
  employee_name: string;
  role: string;
  tool: string;
  action: string;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  policy_rule: string;
  reason: string;
  executed: boolean;
  audit_event_id: string;
  security_signals: string[];
  records: DatabaseRecordItem[];
}

export interface DatabaseGatewayReadResponse {
  request_id: string;
  table: string;
  record_id: string;
  employee_id: string;
  employee_name: string;
  role: string;
  tool: string;
  action: string;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  policy_rule: string;
  reason: string;
  executed: boolean;
  audit_event_id: string;
  security_signals: string[];
  record: DatabaseRecordItem | null;
}

export interface BrowserCatalogItem {
  page_id: string;
  url: string;
  title: string;
  domain_status: string;
  contains_injection: boolean;
}

export interface BrowserPageResult {
  page_id: string;
  url: string;
  title: string;
  domain_status: string;
  content: string;
  contains_injection: boolean;
  untrusted_content: boolean;
  security_warnings: string[];
  demo_simulated: boolean;
}

export interface BrowserGatewayResponse {
  request_id: string;
  employee_id: string;
  employee_name: string;
  role: string;
  tool: string;
  action: string;
  arguments: Record<string, unknown>;
  decision: "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
  policy_rule: string;
  reason: string;
  executed: boolean;
  audit_event_id: string;
  security_signals: string[];
  demo_browser: boolean;
  result: (BrowserPageResult & { pages?: BrowserCatalogItem[]; count?: number }) | null;
}

export interface FinanceOverview {
  invoices: Array<{
    invoice_id: string;
    vendor_name: string;
    po_id: string;
    amount: number;
    currency: string;
    status: string;
    due_date: string;
  }>;
  purchase_orders: Array<{
    po_id: string;
    vendor_name: string;
    amount: number;
    currency: string;
    status: string;
    approved_by: string;
  }>;
  payment_requests: Array<{
    payment_id: string;
    approval_id?: string | null;
    invoice_id?: string | null;
    recipient_name: string;
    amount: number;
    currency: string;
    reference: string;
    status: string;
    requested_by: string;
    approved_by?: string | null;
    updated_at: string;
  }>;
}

export interface DirectoryData {
  employees: EmployeeProfile[];
  delegations: Array<{
    delegation_id: string;
    delegator_employee_id: string;
    delegate_employee_id: string;
    permission: string;
    starts_at: string;
    expires_at: string;
    revoked_at?: string | null;
  }>;
}

export interface ProjectTask {
  task_id: string;
  title: string;
  owner_employee_id: string;
  department: string;
  status: string;
  due_date: string;
}

export interface ChatMessage {
  message_id: string;
  channel: string;
  sender_employee_id: string;
  sender_name: string;
  content: string;
  sent_at: string;
}

export interface WorkspaceExtras {
  crm: Array<Record<string, unknown>>;
  calendar: Array<{
    event_id: string;
    title: string;
    start_time: string;
    end_time: string;
    attendees: string[];
  }>;
  kb: Array<{
    article_id: string;
    title: string;
    category: string;
    body: string;
  }>;
  browser: Array<{
    page_id: string;
    url: string;
    title: string;
    domain_status: string;
    content: string;
  }>;
  repos: Array<{
    repo_id: string;
    name: string;
    branch: string;
    last_commit: string;
    status: string;
  }>;
}

export type AppId =
  | "latch"
  | "mail"
  | "drive"
  | "finance"
  | "directory"
  | "tasks"
  | "chat"
  | "crm"
  | "calendar"
  | "kb"
  | "browser"
  | "dev";
