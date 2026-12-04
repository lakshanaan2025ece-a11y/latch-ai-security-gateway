# LATCH — AI Security Gateway

## What is LATCH?

**LATCH** is a deterministic AI Security Gateway built for enterprise AI agents. It mediates every tool call proposed by an AI agent—validating identity, permissions, original task scope, and security policies—before any enterprise tool is allowed to execute.

## Problem Statement

Enterprise AI agents powered by LLMs with tool calling can read emails, inspect files, query databases, and initiate financial transactions. However, LLMs are vulnerable to indirect prompt injection, scope drift, and unintended privilege misuse. Relying on an LLM alone to police itself is non-deterministic and unsafe.

## Core Product Concept

LATCH enforces a **non-bypassable security boundary** between AI agents and enterprise tools:

```text
Employee → AI Agent → LATCH Gateway → Identity & Permission Check → Task Scope Check
→ Deterministic Policy Engine → ALLOW / BLOCK / REQUIRE_APPROVAL
→ Tool Execution (only when authorised) → Audit Log
```

- **ALLOW:** Executes the permitted tool action and logs the event.
- **BLOCK:** Rejects unauthorised or out-of-scope actions without ever calling the tool.
- **REQUIRE_APPROVAL:** Halts sensitive actions (such as payments) and creates a pending human approval request.

## Technology Stack

- **Frontend:** React, TypeScript, Vite
- **Backend:** Python, FastAPI, Pydantic
- **Storage:** SQLite
- **AI:** LLM API with function/tool calling (security policy engine remains strictly deterministic)

## Project Structure

```text
latch-ai-security-gateway/
├── frontend/
│   └── src/
│       ├── components/
│       ├── pages/
│       ├── services/
│       ├── hooks/
│       ├── types/
│       └── styles/
├── backend/
│   ├── app/
│   │   ├── agent/
│   │   ├── gateway/
│   │   ├── policies/
│   │   ├── tools/
│   │   ├── approvals/
│   │   ├── audit/
│   │   ├── models/
│   │   ├── schemas/
│   │   └── main.py
│   └── requirements.txt
├── tests/
├── docs/
│   ├── architecture.md
│   ├── api-contract.md
│   ├── task-assignments.md
│   └── demo-scenarios.md
├── .env.example
├── .gitignore
└── README.md
```

## Documentation

- [Architecture](docs/architecture.md)
- [Shared API Contract](docs/api-contract.md)
- [Team Task Assignments](docs/task-assignments.md)
- [Demo Scenarios](docs/demo-scenarios.md)

## Local Setup

### Prerequisites
- Python 3.11+
- Node.js 20+ and npm

### 1. Environment Variables
Copy `.env.example` to `.env` and fill in your local values:

```bash
cp .env.example .env
```

### 2. Backend Setup

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate
pip install -r requirements.txt
```

### 3. Frontend Setup

```bash
cd frontend
npm install
```

## Running the Application

### Run Backend (FastAPI)

From the `backend/` directory (with virtual environment activated):

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Verify the health endpoint:

```bash
curl http://127.0.0.1:8000/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "latch-backend"
}
```

### Run Frontend (Vite)

From the `frontend/` directory:

```bash
npm run dev
```

Open `http://localhost:5173` in your browser.

### Browser interface status

The React frontend provides a browser-style interface preview with interactive
tabs, address/search handling, session bookmarks and recents, and a site
information panel. It is not a desktop browser: this repository has no
Electron/Chromium runtime, and website links open in the user's existing
browser. Site security is shown as **Not assessed**. The only implemented
backend endpoint is `GET /health`; it reports service availability and does
not assess websites.

For a real desktop browser, the proposed next step is a separately approved
Electron + Chromium host with a sandboxed renderer (`contextIsolation: true`,
`nodeIntegration: false`, and Chromium sandboxing enabled). Navigation must
remain blocked until an explicitly designed, fail-closed LATCH website-policy
API can evaluate the destination. Do not reuse the agent tool-execution
endpoint for website navigation: it is not a URL assessment contract. Electron
and Chromium have not been added to this project.

## Current Development Status

**Phase: Foundation + Browser Interface Preview**

- Modular frontend and backend directory structure created.
- React/TypeScript browser-style interface preview implemented; website content
  is handed off to the existing browser and is not rendered inside LATCH.
- Site-security decisions and native Electron/Chromium browsing remain
  unimplemented.
- Minimal FastAPI backend initialized with `GET /health`.
- Shared API contract, architecture, team ownership, and demo scenarios documented.
- Product features (gateway logic, policy engine, simulated tools, approval workflow, audit logging, and security dashboard) remain unimplemented.
