# LATCH Backend API & Frontend Compatibility Contract

**Base URL (Local):** `http://127.0.0.1:8000`  
**Authentication:** All authenticated endpoints require either:
- `X-Session-Token: <server-issued-token>` (validated against `sessions` with TTL & revocation), or
- `Authorization: Bearer <supabase-jwt>` (verified server-side against Supabase Auth `/auth/v1/user` and mapped to trusted database employee/role records).

Spoofable `X-Employee-Id` header-only authentication is **rejected with `HTTP 401`** on all authenticated routes.

---

## Endpoint Classification Matrix

| Method & Path | Auth | Roles / Tenant Scope | Gateway Enforced | Demo-Only | Notes |
|---|---|---|---|---|---|
| `GET /health` | Public | N/A | No | No | Returns `status`, `database`, `supabase_configured`, `gemini_ready`, `gemini_kill_switch`, `demo_mode` (zero secrets). |
| `GET /api/v1/auth/employees` | Public (Demo) | `org_001` active employees | No | Yes (`403` if `LATCH_DEMO_MODE=false`) | Returns People Panel directory with real DB-derived `presence` & `current_activity`. |
| `POST /api/v1/auth/switch` | Public (Demo) | `org_001` active employee only | No | Yes (`403` if `LATCH_DEMO_MODE=false`) | Issues server-side `session_token`; rejects invalid/cross-tenant IDs with `404`. |
| `GET /api/v1/auth/me` | Session / JWT | Self | No | No | Returns server-verified employee profile (never returns `session_token`). |
| `POST /api/v1/auth/logout` | Session / JWT | Self | No | No | Revokes current `session_token` (`revoked_at` set). |
| `POST /api/v1/gateway/execute` | Strict Session / JWT | Exact `employee_id` & `organisation_id` match | **Yes** | No | Core deterministic gateway (`ALLOW` / `BLOCK` / `REQUIRE_APPROVAL`). |
| `POST /api/v1/agent/chat` | Session / JWT | Tenant + Self | **Yes** (every step) | No | Work Agent planner (Gemini under zero-billing guard or `DeterministicMockProvider`). |
| `GET /api/v1/agent/runs` | Session / JWT | `self` or `organisation` (`security_admin`/`org_admin`) | No (read-only) | No | Lists correlated agent run history. |
| `GET /api/v1/approvals` | Session / JWT | `self` or `organisation` (reviewers/admins) | No (read-only) | No | Lists pending/decided approvals. |
| `POST /api/v1/approvals/{id}/decision` | Strict Session / JWT | Eligible approver role / active delegation; no self-approval | **Yes** (atomic lock + HMAC token) | No | Executes approved action at most once; verifies SHA-256 binding hash. |
| `POST /api/v1/approvals/{id}/tamper-test` | Strict Session / JWT | Eligible approver role | **Yes** | Yes | Demonstrates SHA-256 parameter tampering invalidation (`INVALIDATED_TAMPERED`). |
| `GET /api/v1/audit/events` | Session / JWT | `self` or `organisation` (`security_admin`/`org_admin`) | No (read-only) | No | Append-only audit events with redacted arguments. |
| `GET /api/v1/security/events` | Session / JWT | `self` or `organisation` (`security_admin`/`org_admin`) | No (read-only) | No | High-risk security alerts and policy blocks. |
| `POST /api/v1/security/investigate` | Session / JWT | `self` or `organisation` (`security_admin`/`org_admin`) | Read-only (no tools) | No | Read-only Security Analyst forensic correlation. |
| `GET /api/v1/agents` | Session / JWT | Tenant | No | No | Lists agents bound to employees in the tenant. |
| `GET /api/v1/dashboard/summary` | Session / JWT | `self` or `organisation` | No | No | Security summary metrics. |
| `GET /api/v1/apps/mail`, `/{id}` | Session / JWT | Owner-scoped within tenant | **Yes** | No | Reads mailbox via `email.read_emails` / `email.read_email`. |
| `POST /api/v1/apps/mail/send`, `/drafts`, `/{id}/actions` | Session / JWT | Owner-scoped within tenant | **Yes** | No | Enforces `POL-006` / `POL-013` external recipient policy & replay receipts. |
| `GET /api/v1/apps/drive` | Session / JWT | Tenant metadata (restricted content withheld) | Metadata only | No | Lists Drive metadata; restricted content omitted until gateway read. |
| `POST /api/v1/apps/drive/read` | Session / JWT | Tenant + RBAC | **Yes** | No | Enforces `POL-003` & `POL-004` (`api_keys.env` blocked). |
| `POST /api/v1/apps/database/search`, `/read` | Session / JWT | Tenant + Row RBAC + Field redaction | **Yes** | No | Enforces HR salary table RBAC & sensitive field omission. |
| `GET /api/v1/apps/browser/catalog` | Session / JWT | Tenant | Metadata only | Demo | Returns controlled demo browser catalog. |
| `POST /api/v1/apps/browser/navigate`, `/extract`, `/search` | Session / JWT | Tenant + SSRF/scheme guard | **Yes** | Demo | Blocks private IPs, metadata IPs, `file://`, `javascript:`. |
| `GET /api/v1/apps/finance`, `/directory`, `/tasks`, `/chat`, `/workspace-extras` | Session / JWT | Tenant | Read-only | No | Scoped strictly to authenticated `organisation_id`. |
| `POST /api/v1/apps/tasks`, `POST /api/v1/apps/chat` | Session / JWT | Tenant | **Yes** | No | Routes task creation & chat posting through `execute_through_gateway()`. |
| `POST /api/v1/demo/reset` | Session / JWT | Authenticated demo user | No | Yes (`403` if `LATCH_DEMO_MODE=false`) | Resets synthetic demo database. |
| `GET /api/v1/settings` | Session / JWT | Self + Tenant | No | No | Returns `personal`, `system`, `agent`, `security`, `organization`, `integrations`, `ai_safeguards`, `about`. |
| `PATCH /api/v1/settings/personal`, `/system`, `/agent` | Session / JWT | Self (`extra="forbid"`) | No | No | Persists user/system/agent preferences. |
| `PATCH /api/v1/settings/security` | Strict Session / JWT | `security_admin` or `org_admin` | Audit logged | No | Updates payment approval threshold (`50`–`50,000 USD`). |
| `PATCH /api/v1/settings/organization` | Strict Session / JWT | `org_admin` only | Audit logged | No | Updates organisation display name. |
| `GET /api/v1/settings/ai` | Session / JWT | Self (`can_manage_ai` for admins) | No | No | Returns non-secret Gemini zero-billing quota counters & kill-switch state. |
| `PATCH /api/v1/settings/ai` | Strict Session / JWT | `security_admin` or `org_admin` | Audit logged | No | Toggles global AI kill switch and updates bounded zero-billing caps. |

---

## Frontend Integration Notes for Next Phase

1. **AI Zero-Billing Panel in Settings:** `GET /api/v1/settings` now returns `ai_safeguards` (and `GET/PATCH /api/v1/settings/ai` is live). Wire a dedicated Gemini Quota & Kill Switch card in `AgentSettings.tsx` / `SecuritySettings.tsx`.
2. **Logout Button:** `POST /api/v1/auth/logout` is live; wire a Sign Out action in the Desktop Top Bar / People Panel.
3. **Supabase Auth Login View:** When `LATCH_DEMO_MODE=false`, show a standard email/password Supabase Auth login screen that passes `Authorization: Bearer <access_token>` to all API calls.
4. **Bundle Optimization:** Lazy-load the 8 desktop applications in `appRegistry.ts` via `React.lazy()` to reduce the initial Vite chunk below 500 kB.
