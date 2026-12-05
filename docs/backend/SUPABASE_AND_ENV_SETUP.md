# LATCH — Supabase, Gemini & Environment Setup Guide

## 1. Exact Environment File Locations

LATCH uses two clearly separated environment files (both ignored by `.gitignore` — **never commit them**):

1. **Backend (all secrets live here):** `backend/.env`  
   Template: [backend/.env.example](../../backend/.env.example)
2. **Frontend (non-secret public config only):** `frontend/.env`  
   Template: [frontend/.env.example](../../frontend/.env.example)

> **Security Rule:** Never place `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_DB_URL` in `frontend/.env`.

---

## 2. Backend Environment Variables (`backend/.env`)

| Variable | Required | Default | Description |
|---|---|---|---|
| `LATCH_ENV` | No | `development` | Runtime environment (`development` / `production`) |
| `LATCH_DEMO_MODE` | No | `true` | Enables Demo People Panel switching & `/api/v1/demo/reset`. Set `false` in production. |
| `LATCH_SESSION_TTL_HOURS` | No | `24` | Server-issued session token expiration (1–168 hours). |
| `LATCH_CORS_ORIGINS` | No | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed frontend origins. |
| `SUPABASE_URL` | For Supabase | *(empty)* | Your Supabase project URL (`https://<ref>.supabase.co`). |
| `SUPABASE_ANON_KEY` | For Supabase | *(empty)* | Supabase project anon key (used for server-side JWT verification). |
| `SUPABASE_SERVICE_ROLE_KEY` | For Supabase | *(empty)* | Backend-only Supabase service-role key. Never expose to browser. |
| `SUPABASE_DB_URL` | For Supabase Migration | *(empty)* | PostgreSQL connection string (`postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres`). |
| `GEMINI_ENABLED` | For Gemini | `false` | Must be explicitly set `true` to enable outbound Gemini calls. |
| `GEMINI_API_KEY` | For Gemini | *(empty)* | Free-tier Google AI Studio API key (keep Google Cloud billing DISABLED). |
| `GEMINI_MODEL` | For Gemini | `gemini-2.5-flash-lite` | Allowlisted free-tier Gemini model ID. |
| `GEMINI_DAILY_REQUEST_LIMIT` | No | `50` | Max UTC daily Gemini requests (hard upper bound: `100`). |
| `GEMINI_MONTHLY_REQUEST_LIMIT` | No | `500` | Max UTC monthly Gemini requests (hard upper bound: `1000`). |
| `GEMINI_MAX_INPUT_TOKENS` | No | `8000` | Max conservative preflight input tokens per request. |
| `GEMINI_MAX_OUTPUT_TOKENS` | No | `1000` | Max output tokens per request. |
| `GEMINI_MAX_CONCURRENCY` | No | `1` | Max simultaneous in-flight Gemini requests (locked to `1`). |

---

## 3. Setting Up Supabase PostgreSQL & Row Level Security

1. Create a free Supabase project at `https://supabase.com/dashboard`.
2. Open **Project Settings → API** and **Project Settings → Database** and copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_DB_URL` into `backend/.env`.
3. Apply the versioned PostgreSQL schema + RLS policies (`backend/app/migrations/001_supabase_schema.sql`) either via the Supabase SQL Editor or automatically via the migration CLI:
   ```powershell
   cd backend
   .\.venv\Scripts\Activate.ps1
   # Dry run first (verifies local SQLite counts without touching Postgres)
   python -m app.migrations.migrate_sqlite_to_supabase --dry-run

   # Install psycopg driver for live Postgres migration
   pip install "psycopg[binary]>=3.2"

   # Run idempotent migration + record-count verification
   python -m app.migrations.migrate_sqlite_to_supabase
   ```
4. The migration never deletes your local SQLite file and uses `ON CONFLICT DO NOTHING` so repeated executions are safe.

---

## 4. Setting Up Gemini with Strict Zero-Billing Protection

1. Go to Google AI Studio (`https://aistudio.google.com/`) and create an API key on a project with **Google Cloud Billing DISABLED**.
2. Verify in your AI Studio Dashboard that `gemini-2.5-flash-lite` (or your chosen allowlisted model) is eligible for the Free Tier in your region.
3. Add `GEMINI_API_KEY=<your-key>` and `GEMINI_ENABLED=true` to `backend/.env`.
4. Restart the backend (`uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`).
5. Verify via `GET /health` (`gemini_ready: true`) or `GET /api/v1/settings/ai`.
6. To immediately halt all outbound Gemini calls at any time without restarting, an administrator can toggle the global kill switch:
   ```powershell
   # Requires Security Admin or Org Admin X-Session-Token
   Invoke-RestMethod -Method Patch http://127.0.0.1:8000/api/v1/settings/ai `
     -Headers @{ "X-Session-Token" = "<admin_token>" } `
     -ContentType "application/json" `
     -Body '{"kill_switch_enabled": true}'
   ```
