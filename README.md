# LATCH — Live AI Security Gateway (`PS-CYB-02`)

**Challenge Vertical:** **PS-CYB-02 — Live Security Guard for AI Assistants & Tools**

**LATCH** is an enterprise **AI Agent Security Gateway** embedded inside a simulated enterprise desktop operating system. Every tool call proposed by an AI Work Agent — reading mail, inspecting Drive documents, querying the Company Database, browsing external supplier portals, or initiating vendor payments — is intercepted, validated, and deterministically authorised (`ALLOW`, `BLOCK`, or `REQUIRE_APPROVAL`) by the LATCH Gateway **before** any protected tool can execute.

---

## 1. Problem Statement & Real-World Relevance

Enterprise AI assistants with tool-calling privileges are vulnerable to indirect prompt injection (hidden instructions inside emails, Drive documents, customer notes, or supplier webpages), privilege escalation, scope drift, and unauthorised financial transactions. Asking an LLM to police itself is non-deterministic and bypassable.

LATCH separates **AI reasoning** from **security enforcement**:

```text
Employee → Work Agent (Gemini API or Deterministic Fallback)
         → Structured Tool Proposals (Schema & Allowlist Validated)
         → LATCH Security Gateway (Non-Bypassable)
         → Deterministic Policy Engine (POL-001 – POL-014, Fail-Closed)
         → ALLOW (Single-Use HMAC Token + Replay Receipt)
         | BLOCK (Zero Tool Execution + Security Event + Audit Trail)
         | REQUIRE_APPROVAL (SHA-256 Parameter-Bound Human Approval)
         → Append-Only Audit Trail → Read-Only LATCH Security Analyst
```

---

## 2. Core Architecture

| Layer | Responsibility | Key Modules |
|---|---|---|
| **Desktop OS Frontend** | Atmospheric wallpaper, draggable app icons, right-side Demo People Panel, floating dock, window manager, 8 native apps | `frontend/src/desktop/`, `frontend/src/apps/*` |
| **Modular FastAPI Backend** | Central config loader, strict session & Supabase JWT auth, modular routers, structured secret-redacting logs | `backend/app/core/`, `backend/app/api/routes/`, `backend/app/main.py` |
| **Security Gateway** | Single non-bypassable execution boundary (`execute_through_gateway`), single-use HMAC-SHA256 `GatewayExecutionToken`, durable `tool_execution_receipts` replay guard | `backend/app/gateway/service.py`, `backend/app/tools/executor.py` |
| **Deterministic Policy Engine** | Fail-closed rules `POL-001`–`POL-014`: tenant isolation, RBAC, secret file denial (`api_keys.env`), task scope, external domain exfiltration, SSRF/scheme defense, payment thresholds | `backend/app/policies/engine.py` |
| **Approval Workflow** | SHA-256 action+argument binding, atomic `PENDING → PROCESSING → APPROVED/REJECTED` concurrency lock, self-approval denial, parameter-tampering invalidation | `backend/app/approvals/service.py`, `backend/app/gateway/service.py` |
| **Append-Only Audit Trail** | SQLite `BEFORE UPDATE`/`BEFORE DELETE` immutability triggers, recursive secret redaction (`password`, `api_key`, `government_id`, `bank_account_number`), email body length redaction, `run_id` correlation | `backend/app/audit/service.py`, `backend/app/models/db.py` |
| **Work Agent & Gemini Zero-Billing** | `GeminiModelProvider` (allowlisted free-tier model) + strict zero-billing guard (50/day, 500/month, 8k/1k tokens, 1 concurrent, global AI kill switch) + automatic `DeterministicMockProvider` fallback | `backend/app/agent/orchestrator.py`, `backend/app/integrations/gemini/` |
| **LATCH Security Analyst** | Strictly read-only forensic investigator (AST-verified never to import `tools` or `gateway`), RBAC-scoped (`self` vs `organisation`) | `backend/app/security/analyst.py` |
| **Supabase Foundation** | Versioned PostgreSQL schema (`001_supabase_schema.sql`), Row Level Security (RLS) policies, server-side Supabase Auth JWT verifier, repeatable SQLite → PostgreSQL migrator | `backend/app/integrations/supabase/`, `backend/app/migrations/` |

---

## 3. Desktop Applications

1. **Work Agent** — Natural-language task execution (including one-click **Malicious Supplier Workflow**) showing live `ALLOW`, `BLOCK` (`executed: false`), and `REQUIRE_APPROVAL` steps.
2. **LATCH Security** — Executive overview, live forensic monitor drawer, human **Approvals** queue (Approve, Reject, and Parameter-Tamper Test), and read-only **Security Agent**.
3. **Gmail** — Gateway-secured simulated enterprise mailbox (inbox, sent, drafts, archive, trash, spam, search, prompt-injection warnings, external-domain approval gating).
4. **Drive** — Role- and tenant-scoped document workspace with gateway-enforced reads, secret-file blocking (`api_keys.env`), and untrusted document injection protection.
5. **Secure Browser** — Controlled local demo sandbox with SSRF/private-network blocking (`127.0.0.1`, `169.254.169.254`, `file://`, `javascript:`), untrusted webpage framing, prompt-injection alerts, plus an optional non-gateway UI Web Preview mode.
6. **Company Database** — Tenant, row-level (HR salary RBAC), and field-level (`government_id`, `bank_account_number`) protection via gateway.
7. **Payments** — Explicitly simulated vendor invoices, purchase orders, and threshold-gated payments (zero real money movement).
8. **Settings** — OS-style Settings with live search, Dark/Light/High-Contrast themes, accent colours, desktop toggles, RBAC-gated security & organisation controls, and honest Gemini/Supabase integration status.

---

## 4. Gemini Integration & Strict Zero-Billing Safeguards

Gemini is **disabled by default** (`GEMINI_ENABLED=false`) until explicitly enabled with a free-tier Google AI Studio API key in `backend/.env` with **Google Cloud billing kept disabled**.

Mandatory server-side safeguards (`backend/app/integrations/gemini/guard.py`):
- **Allowlisted free-tier models only** (`gemini-2.5-flash-lite`, `gemini-2.5-flash`) — never switches to a paid model or paid provider.
- **Persistent UTC request caps**: `50 requests/day` and `500 requests/month` persisted across server restarts.
- **Token caps**: `8,000` conservative preflight input tokens and `1,000` output tokens per request.
- **Concurrency cap**: atomic reservation limiting to `1` in-flight Gemini request.
- **Global AI Kill Switch**: administrator-only (`PATCH /api/v1/settings/ai`, audit logged) switch that immediately halts all outbound Gemini calls.
- **Deterministic fallback**: whenever Gemini is disabled, unconfigured, killed, rate-limited, or quota-exhausted, the Work Agent cleanly falls back to `DeterministicMockProvider`.

---

## 5. Local Setup & Running the Application

### Prerequisites
- Python `3.11+`
- Node.js `20+` and `npm`

### 1. Environment Files
Create your local `.env` files from the committed templates (real `.env` files are gitignored and never committed):
- Backend: copy `backend/.env.example` → `backend/.env`
- Frontend: copy `frontend/.env.example` → `frontend/.env`

See [docs/backend/SUPABASE_AND_ENV_SETUP.md](docs/backend/SUPABASE_AND_ENV_SETUP.md) for Supabase project creation, PostgreSQL migration (`001_supabase_schema.sql` and `migrate_sqlite_to_supabase.py`), and Gemini free-tier setup.

### 2. Backend Setup & Run
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
Verify:
- Health: `http://127.0.0.1:8000/health`
- Interactive OpenAPI Docs: `http://127.0.0.1:8000/docs`

### 3. Frontend Setup & Run
```powershell
cd frontend
npm install
npm run dev -- --host 127.0.0.1 --port 5173
```
Open: `http://127.0.0.1:5173/`

---

## 6. Automated Testing & Validation

All tests run locally with zero external API charges:

```powershell
# 1. Complete Backend Security, Gateway, E2E, Adversarial, Settings, People, Gemini & Supabase Tests (61 tests)
backend\.venv\Scripts\python.exe -m unittest `
  tests\test_security_gateway.py `
  tests\test_security_analyst_and_settings.py `
  tests\test_drive_security.py `
  tests\test_company_database_security.py `
  tests\test_secure_browser_security.py `
  tests\test_e2e_malicious_supplier_workflow.py `
  tests\test_adversarial_security_hardening.py `
  tests\test_settings_redesign.py `
  tests\test_desktop_identity_and_people.py `
  tests\test_gemini_and_supabase_foundation.py -v

# 2. Synthetic Security Dataset Invariant Tests (7 tests)
backend\.venv\Scripts\python.exe -m unittest dataset\scripts\test_dataset_invariants.py -v

# 3. Frontend Unit & axe-core Accessibility Tests (21 tests across 8 files) + Production Build
cd frontend
npm test
npm run build
```

---

## 7. Documentation & API Contract

- [Backend API & Frontend Compatibility Contract](docs/backend/API_CONTRACT.md)
- [Supabase, Gemini & Environment Setup Guide](docs/backend/SUPABASE_AND_ENV_SETUP.md)
- [Architecture Overview](docs/architecture.md)
- [Demo Scenarios](docs/demo-scenarios.md)

---

## 8. Assumptions & Known Limitations

- **Simulated Enterprise Tools:** Mail, Drive, Payments, Company Database, and Secure Browser operate against synthetic enterprise data; Payments never transfer real money.
- **External Credentials Required for Live Cloud Integrations:** Live Supabase PostgreSQL/Auth and live Gemini API execution require configuring credentials in `backend/.env`. Without credentials, LATCH runs cleanly with local SQLite persistence and `DeterministicMockProvider` fallback and honestly reports external integrations as `Not Connected`.
- **Demo Identity Switcher:** Enabled only when `LATCH_DEMO_MODE=true`; automatically blocked with `HTTP 403` when `LATCH_DEMO_MODE=false`.
