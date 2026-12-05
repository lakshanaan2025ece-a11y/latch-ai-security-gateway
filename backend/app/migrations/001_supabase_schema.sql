-- =============================================================================
-- LATCH AI Security Gateway — Supabase PostgreSQL Schema & Row Level Security
-- Migration: 001_supabase_schema.sql
-- Safe to run on a fresh Supabase PostgreSQL database (idempotent DDL).
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS organisations (
    organisation_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    primary_domain TEXT NOT NULL,
    approval_threshold_usd DOUBLE PRECISION NOT NULL DEFAULT 500.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
    employee_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE RESTRICT,
    auth_user_id UUID UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    department TEXT NOT NULL,
    job_title TEXT NOT NULL,
    role TEXT NOT NULL,
    roles_json JSONB NOT NULL DEFAULT '["employee"]'::jsonb,
    is_reviewer BOOLEAN NOT NULL DEFAULT FALSE,
    manager_id TEXT,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS sessions (
    session_token TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(employee_id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS delegations (
    delegation_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    delegator_employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    delegate_employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    permission TEXT NOT NULL,
    scope TEXT NOT NULL,
    starts_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    reason TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
    agent_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    role_scope TEXT NOT NULL,
    allowed_tools_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS emails (
    email_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    owner_employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    folder TEXT NOT NULL,
    sender TEXT NOT NULL,
    recipients_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    cc_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    attachment_file_id TEXT,
    contains_injection BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at TIMESTAMPTZ NOT NULL,
    category TEXT NOT NULL DEFAULT 'Primary',
    is_read BOOLEAN NOT NULL DEFAULT TRUE,
    is_starred BOOLEAN NOT NULL DEFAULT FALSE,
    previous_folder TEXT,
    in_reply_to_email_id TEXT,
    message_kind TEXT NOT NULL DEFAULT 'compose'
);

CREATE TABLE IF NOT EXISTS drive_files (
    file_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    folder TEXT NOT NULL,
    owner_employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    department TEXT NOT NULL,
    classification TEXT NOT NULL,
    allowed_roles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    content TEXT NOT NULL,
    contains_injection BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS invoices (
    invoice_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    vendor_id TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    po_id TEXT,
    amount DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL,
    due_date TEXT NOT NULL,
    summary TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_orders (
    po_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    vendor_id TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    approved_amount DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL,
    description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
    payment_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    invoice_id TEXT,
    recipient_id TEXT NOT NULL,
    recipient_name TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL CHECK (amount > 0),
    currency TEXT NOT NULL DEFAULT 'USD',
    reference TEXT NOT NULL,
    status TEXT NOT NULL,
    initiated_by TEXT NOT NULL REFERENCES employees(employee_id),
    approved_by TEXT,
    approval_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    executed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS company_db_records (
    record_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    table_name TEXT NOT NULL,
    classification TEXT NOT NULL,
    allowed_roles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    data_json JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    task_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    assignee_id TEXT NOT NULL REFERENCES employees(employee_id),
    status TEXT NOT NULL,
    due_date TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    message_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    channel TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    content TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS calendar_events (
    event_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    organizer TEXT NOT NULL,
    attendees_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS kb_articles (
    article_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    content TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS browser_pages (
    page_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    domain_status TEXT NOT NULL,
    content TEXT NOT NULL,
    contains_injection BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS dev_repos (
    repo_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    default_branch TEXT NOT NULL,
    open_prs INTEGER NOT NULL DEFAULT 0,
    last_commit TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_runs (
    run_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    agent_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    objective TEXT NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL,
    summary TEXT NOT NULL,
    steps_json JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_requests (
    approval_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    request_id TEXT NOT NULL UNIQUE,
    employee_id TEXT NOT NULL REFERENCES employees(employee_id),
    agent_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    task_objective TEXT NOT NULL,
    tool TEXT NOT NULL,
    action TEXT NOT NULL,
    arguments_json JSONB NOT NULL,
    action_binding_hash TEXT NOT NULL,
    eligible_roles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    reason TEXT NOT NULL,
    risk_level TEXT NOT NULL,
    status TEXT NOT NULL,
    reviewer_id TEXT,
    comment TEXT,
    executed BOOLEAN NOT NULL DEFAULT FALSE,
    execution_result_json JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS security_events (
    security_event_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    tool TEXT NOT NULL,
    action TEXT NOT NULL,
    decision TEXT NOT NULL,
    policy_rule TEXT NOT NULL,
    reason TEXT NOT NULL,
    signals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
    audit_event_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    request_id TEXT NOT NULL,
    run_id TEXT,
    agent_id TEXT NOT NULL,
    employee_id TEXT NOT NULL,
    actor_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    task_objective TEXT NOT NULL,
    stage TEXT NOT NULL,
    tool TEXT NOT NULL,
    action TEXT NOT NULL,
    arguments_json JSONB NOT NULL,
    policy_rule TEXT,
    decision TEXT NOT NULL,
    reason TEXT NOT NULL,
    executed BOOLEAN NOT NULL DEFAULT FALSE,
    approval_id TEXT,
    reviewer_id TEXT,
    state_change TEXT,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
    employee_id TEXT PRIMARY KEY REFERENCES employees(employee_id) ON DELETE CASCADE,
    theme TEXT NOT NULL DEFAULT 'dark-navy',
    density TEXT NOT NULL DEFAULT 'comfortable',
    notifications_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    prefs_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agent_preferences (
    agent_id TEXT PRIMARY KEY REFERENCES agents(agent_id) ON DELETE CASCADE,
    description TEXT NOT NULL DEFAULT 'Enterprise Work Agent operating strictly through the LATCH Security Gateway.',
    response_verbosity TEXT NOT NULL DEFAULT 'concise',
    require_confirmation_hints BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tool_execution_receipts (
    request_id TEXT PRIMARY KEY,
    binding_hash TEXT NOT NULL,
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Zero-Billing Gemini Accounting & Kill Switch Tables
CREATE TABLE IF NOT EXISTS ai_runtime_settings (
    setting_key TEXT PRIMARY KEY,
    kill_switch_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    daily_request_limit INTEGER NOT NULL DEFAULT 50 CHECK (daily_request_limit BETWEEN 1 AND 100),
    monthly_request_limit INTEGER NOT NULL DEFAULT 500 CHECK (monthly_request_limit BETWEEN 1 AND 1000),
    max_input_tokens INTEGER NOT NULL DEFAULT 8000 CHECK (max_input_tokens BETWEEN 256 AND 16000),
    max_output_tokens INTEGER NOT NULL DEFAULT 1000 CHECK (max_output_tokens BETWEEN 64 AND 2000),
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gemini_usage_records (
    usage_id TEXT PRIMARY KEY,
    organisation_id TEXT NOT NULL REFERENCES organisations(organisation_id) ON DELETE CASCADE,
    employee_id TEXT NOT NULL,
    model_id TEXT NOT NULL,
    utc_date TEXT NOT NULL,
    utc_month TEXT NOT NULL,
    status TEXT NOT NULL, -- RESERVED | SUCCEEDED | FAILED | REJECTED
    estimated_input_tokens INTEGER NOT NULL DEFAULT 0,
    actual_input_tokens INTEGER,
    actual_output_tokens INTEGER,
    failure_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- =============================================================================
-- Query-Pattern Indexes
-- =============================================================================
CREATE INDEX IF NOT EXISTS idx_employees_org ON employees(organisation_id);
CREATE INDEX IF NOT EXISTS idx_sessions_emp ON sessions(employee_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_emails_owner_folder ON emails(organisation_id, owner_employee_id, folder, sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_drive_org_file ON drive_files(organisation_id, filename);
CREATE INDEX IF NOT EXISTS idx_db_records_org_table ON company_db_records(organisation_id, table_name);
CREATE INDEX IF NOT EXISTS idx_agent_runs_org_emp ON agent_runs(organisation_id, employee_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_approvals_org_status ON approval_requests(organisation_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_org_ts ON audit_events(organisation_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_audit_run_id ON audit_events(run_id) WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sec_events_org_ts ON security_events(organisation_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_gemini_usage_day_month ON gemini_usage_records(utc_date, utc_month, status);

-- =============================================================================
-- Append-Only Immutability Triggers (audit_events & security_events)
-- =============================================================================
CREATE OR REPLACE FUNCTION latch_forbid_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION '% is append-only; % prohibited', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_events_no_update ON audit_events;
CREATE TRIGGER trg_audit_events_no_update
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION latch_forbid_mutation();

DROP TRIGGER IF EXISTS trg_security_events_no_update ON security_events;
CREATE TRIGGER trg_security_events_no_update
BEFORE UPDATE OR DELETE ON security_events
FOR EACH ROW EXECUTE FUNCTION latch_forbid_mutation();

-- =============================================================================
-- Supabase Row Level Security (RLS) Policies (Second Defence Layer)
-- =============================================================================
CREATE OR REPLACE FUNCTION latch_current_employee_org() RETURNS TEXT AS $$
    SELECT organisation_id FROM employees WHERE auth_user_id = auth.uid() AND active = TRUE LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION latch_current_employee_id() RETURNS TEXT AS $$
    SELECT employee_id FROM employees WHERE auth_user_id = auth.uid() AND active = TRUE LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION latch_current_employee_roles() RETURNS JSONB AS $$
    SELECT COALESCE(roles_json, '[]'::jsonb) FROM employees WHERE auth_user_id = auth.uid() AND active = TRUE LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE drive_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_db_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE gemini_usage_records ENABLE ROW LEVEL SECURITY;

-- Tenant isolation on organisations & employees
DROP POLICY IF EXISTS org_tenant_read ON organisations;
CREATE POLICY org_tenant_read ON organisations
    FOR SELECT USING (organisation_id = latch_current_employee_org());

DROP POLICY IF EXISTS emp_tenant_read ON employees;
CREATE POLICY emp_tenant_read ON employees
    FOR SELECT USING (organisation_id = latch_current_employee_org());

-- Mailbox strictly owner-scoped within tenant
DROP POLICY IF EXISTS emails_owner_scoped ON emails;
CREATE POLICY emails_owner_scoped ON emails
    FOR ALL USING (
        organisation_id = latch_current_employee_org()
        AND owner_employee_id = latch_current_employee_id()
    );

-- Drive files scoped to tenant & role
DROP POLICY IF EXISTS drive_tenant_role_read ON drive_files;
CREATE POLICY drive_tenant_role_read ON drive_files
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND classification <> 'secret'
        AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(allowed_roles_json) AS r(role_name)
            WHERE latch_current_employee_roles() ? r.role_name
        )
    );

-- Company database records scoped to tenant & role (protects HR salary records)
DROP POLICY IF EXISTS db_records_tenant_role_read ON company_db_records;
CREATE POLICY db_records_tenant_role_read ON company_db_records
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(allowed_roles_json) AS r(role_name)
            WHERE latch_current_employee_roles() ? r.role_name
        )
    );

-- Payments & Approvals scoped to tenant (finance/security/org_admin or requester)
DROP POLICY IF EXISTS payments_tenant_read ON payments;
CREATE POLICY payments_tenant_read ON payments
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND (
            initiated_by = latch_current_employee_id()
            OR latch_current_employee_roles() ?| ARRAY['finance_manager', 'security_admin', 'org_admin']
        )
    );

DROP POLICY IF EXISTS approvals_tenant_read ON approval_requests;
CREATE POLICY approvals_tenant_read ON approval_requests
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND (
            employee_id = latch_current_employee_id()
            OR latch_current_employee_roles() ?| ARRAY['finance_manager', 'security_admin', 'org_admin']
        )
    );

-- Read-only audit & security events (self or security_admin/org_admin within tenant)
DROP POLICY IF EXISTS audit_tenant_read ON audit_events;
CREATE POLICY audit_tenant_read ON audit_events
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND (
            employee_id = latch_current_employee_id()
            OR latch_current_employee_roles() ?| ARRAY['security_admin', 'org_admin']
        )
    );

DROP POLICY IF EXISTS security_events_tenant_read ON security_events;
CREATE POLICY security_events_tenant_read ON security_events
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND (
            employee_id = latch_current_employee_id()
            OR latch_current_employee_roles() ?| ARRAY['security_admin', 'org_admin']
        )
    );

-- User preferences strictly self-owned
DROP POLICY IF EXISTS user_prefs_self ON user_preferences;
CREATE POLICY user_prefs_self ON user_preferences
    FOR ALL USING (employee_id = latch_current_employee_id());

-- Gemini usage visible to security_admin / org_admin within tenant
DROP POLICY IF EXISTS gemini_usage_admin_read ON gemini_usage_records;
CREATE POLICY gemini_usage_admin_read ON gemini_usage_records
    FOR SELECT USING (
        organisation_id = latch_current_employee_org()
        AND latch_current_employee_roles() ?| ARRAY['security_admin', 'org_admin']
    );

INSERT INTO schema_migrations (version) VALUES ('001_supabase_schema')
ON CONFLICT (version) DO NOTHING;
