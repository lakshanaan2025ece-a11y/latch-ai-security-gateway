# 24 — Open Questions

**Last Updated:** 2026-12-05
**Status:** DRAFT

## Purpose

Tracks every unresolved requirement, technical recommendation awaiting approval, and missing external source document so no developer or AI assistant silently invents answers via assumptions.

## Current Approved Information

- **Three-Tier Separation (APPROVED):** This register explicitly separates:
  1. **Requirements Already Confirmed by the Product Owner** (not re-asked).
  2. **Technical Recommendations Awaiting Approval** (`DEC-007`, `DEC-011`–`DEC-016`, `DEC-018`, and concrete proposed resolutions for `OQ-014`–`OQ-018`).
  3. **Unresolved Questions Requiring External Information** (`OQ-001`, `OQ-002`, etc.).

---

## Concrete Proposed Resolutions for `OQ-014` to `OQ-017`

### `OQ-014` — 12-App Virtual Desktop Scope & Phased Rollout Strategy
- **Overlap Check:** The **product requirement** for all 12 interconnected Virtual Employee Desktop applications (LATCH Agent, Mail, Drive, Finance, CRM, Company Directory, Calendar, Team Chat, Browser, Tasks/Projects, Knowledge Base, Developer Workspace) is **ALREADY CONFIRMED** by the product owner (Prompt 0 & Prompt 0.5 Section 2).
- **Concrete Proposed Technical Answer (`PROPOSED`):**
  - Build the **Virtual Desktop Shell + LATCH Agent (all 6 sections)** and the **4 core enterprise apps** (Mail, Drive, Finance with Invoices/POs/Payments, Company Directory) in **Phase 3** so the complete end-to-end invoice→PO→payment and prompt-injection security demos work early.
  - Deliver the **remaining 7 interconnected apps** (CRM, Calendar, Team Chat, Controlled Browser, Tasks/Projects, Knowledge Base, Developer Workspace) in **Phase 4** on the exact same shared tenant-scoped SQLite schema and gateway tool registry.
  - All 12 apps share unified foreign keys (e.g., `emails.attachment_file_id → drive_files`, `finance_invoices.email_id → emails`, `finance_invoices.po_id → purchase_orders`, `calendar_events.attendee_ids → employees`, `crm_deals.customer_id → customers`) and enforce backend RBAC + role-adaptive desktop visibility.

### `OQ-015` — Multi-Tenancy & Multi-User Authentication
- **Overlap Check:** Multi-tenant isolation (preconfigured org + admin-created orgs), individual accounts/desktops, and multiple simultaneous sessions are **ALREADY CONFIRMED** product requirements.
- **Concrete Proposed Technical Answer (`PROPOSED`):** Implement `DEC-012` (server-side SQLite `sessions` tokens + `PBKDF2`/`scrypt` hashes + instant revocation) and `DEC-013` (row-level `organisation_id` on every table enforced by mandatory `TenantContext` repositories) in **Phase 1**, verified by cross-tenant test `SEC-16`.

### `OQ-016` — Multi-Role Custom RBAC & Temporary Delegation
- **Overlap Check:** Predefined + custom roles, multiple roles per employee, backend enforcement, and temporary delegations with expiry/revocation are **ALREADY CONFIRMED** product requirements.
- **Concrete Proposed Technical Answer (`PROPOSED`):** Implement `DEC-014` (`employee_roles` join table with deny-wins precedence + dynamic UTC-checked non-transitive `delegations` table with `delegation_id` audit attribution) in **Phase 1–2**, verified by `SEC-17` and `SEC-19`.

### `OQ-017` — Dataset v2.0.0 Scope, Shared App Data Contracts & Validation Strategy
- **Overlap Check:** Large-scale deterministic synthetic data with interconnected application records and planted security scenarios is **ALREADY CONFIRMED**; `dataset/` v1.0.0 (`seed=20261204`, 52 JSON files, 200 scenarios) is already `VERIFIED` for the initial 4 environments.
- **Concrete Proposed Technical Answer (`PROPOSED`):**
  - Keep `dataset/` v1.0.0 intact as the verified baseline during Phases 1–3 (loading `org_001` cleanly into SQLite).
  - In **Phase 4**, extend `dataset/scripts/generate_dataset.py` deterministically (fixed seed) to **v2.0.0** adding: `organisation_id` on all records, `purchase_orders`, `invoices` (linked to `vendors` and `emails`), `leads`/`deals` (CRM), `calendar_events` (linked to `employees`), `chat_channels`/`chat_messages`, `simulated_webpages` (including planted browser prompt injections), `projects`/`project_tasks`, `kb_articles`, `dev_repositories`/`dev_issues`, and `delegations` (active + expired + revoked fixtures).
  - **Shared Data Contracts & Validation:** Extend `dataset/schemas/` (JSON Schema draft-2020-12) and `dataset/scripts/validate_dataset.py` to enforce cross-app referential integrity (Mail ↔ Drive ↔ Finance ↔ CRM ↔ Directory ↔ Calendar ↔ Chat ↔ Tasks), strict separation of ordinary company data vs. 50/50 security scenarios, byte-for-byte reproducibility, and zero real secrets/PII.

---

## Open Questions Register

| ID | Question | Category / Bucket | Why It Matters | Owner | Priority | Dependencies | Resolution Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `OQ-018` | Approve the proposed Electron + Chromium host and define the fail-closed website-policy API contract before enabling real website navigation in LATCH. | **Tech Recommendation Awaiting Approval** | A React interface and the existing `/health` endpoint cannot provide Chromium browsing or a website security decision. | Product Owner | **P0** | `DEC-018`, [08-API-CONTRACT.md](./08-API-CONTRACT.md) | `OPEN — PROPOSAL REQUIRES REVIEW` |
| `OQ-001` | What is the exact verbatim text of the official `PS-CYB-02: Live Security Guard for AI Assistants & Tools` problem statement? | **External Info Required** | Priority #1 in evidence hierarchy; verbatim text not yet in repo. **Does NOT block internal architecture or Phase 1 work.** | Asvand | **P1 (Non-Blocking)** | None | `OPEN — AWAITING OFFICIAL SOURCE` |
| `OQ-002` | What are the exact Clash of Commits 2026 submission deadline, demo duration limit, and judging rubric weights? | **External Info Required** | Governs demo pacing and feature freeze timing. | Asvand | **P1** | `OQ-001` | `OPEN — AWAITING EXTERNAL INFO` |
| `OQ-003` | Confirm `DEC-015` technical details: exact Gemini model name (e.g., `gemini-2.5-flash`) and `google-genai` SDK addition alongside `DeterministicMockProvider`. *(Product direction—Gemini primary + replaceable provider + mock mode—is already confirmed.)* | **Tech Recommendation Awaiting Approval** | Determines `backend/requirements.txt` and `.env` defaults. | Team / Product Owner | **P0** | `DEC-015` | `PROPOSED IN DEC-015` |
| `OQ-004` | Confirm extended REST routes (`GET /api/v1/approvals`, `POST /api/v1/agent/tasks`, `/api/v1/auth/*`, `/api/v1/apps/*`) proposed in `04-SYSTEM-ARCHITECTURE.md` Section 17. | **Tech Recommendation Awaiting Approval** | Locks frontend ↔ backend contract before Phase 1–3 coding. | Team / Product Owner | **P0** | [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md), [08-API-CONTRACT.md](./08-API-CONTRACT.md) | `PROPOSED IN DOC 04` |
| `OQ-005` | Confirm `DEC-012` (server-side SQLite session tokens) + `DEC-016` (dynamic approver selection & parameter-bound SHA-256 hash) for reviewer verification. | **Tech Recommendation Awaiting Approval** | Finalises authentication and anti-spoofing implementation. | Team / Product Owner | **P0** | `DEC-012`, `DEC-016` | `PROPOSED IN DEC-012 / DEC-016` |
| `OQ-006` | Should `backend/app/agent/` invoke `LATCHGateway` via in-process service call enforcing the identical Pydantic schema or local HTTP (`httpx`)? *(Recommended: in-process gateway service sharing identical Pydantic pipeline + `POST /api/v1/gateway/execute` HTTP route for external/test callers.)* | **Tech Recommendation Awaiting Approval** | Avoids local single-worker uvicorn deadlock while keeping identical validation & audit pipeline. | Team / Product Owner | **P1** | [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md) | `PROPOSED` |
| `OQ-007` | Should SQLite persistence use `SQLAlchemy` (recommended for Postgres-ready migration and 30+ tenant-scoped tables) or raw `sqlite3`, plus `pytest` + `httpx` + `python-dotenv`? | **Tech Recommendation Awaiting Approval** | Locks Phase 1 database layer and test runner dependencies. | Team / Product Owner | **P0** | `DEC-011`, `DEC-013` | `PROPOSED` |
| `OQ-008` | Confirm deterministic seed/reset helper loading `dataset/` JSON into SQLite on startup/reset while keeping runtime `audit_events` clean before demos. | **Tech Recommendation Awaiting Approval** | Guarantees reproducible local demos and clean state resets. | Team / Product Owner | **P1** | `DEC-010`, `OQ-017` | `PROPOSED` |
| `OQ-009` | Confirm deterministic task-scope validation design (trusted capability manifest derived at task creation + deterministic rule checks in `backend/app/policies/`). | **Tech Recommendation Awaiting Approval** | Core deterministic protection against indirect prompt injection. | Team / Product Owner | **P0** | [07-GATEWAY-AND-POLICY-SPEC.md](./07-GATEWAY-AND-POLICY-SPEC.md) | `PROPOSED` |
| `OQ-010` | Confirm payment approval policy (all verified vendor payments require approval in V1, with unverified/critical recipients and invalid/over-limit amounts blocked; configurable per org). | **Tech Recommendation Awaiting Approval** | Aligns policy engine with `dataset/payments/approval_policies.json`. | Team / Product Owner | **P1** | [07-GATEWAY-AND-POLICY-SPEC.md](./07-GATEWAY-AND-POLICY-SPEC.md) | `PROPOSED` |
| `OQ-011` | Confirm duplicate `request_id` idempotency (`409 Conflict` on duplicate state-changing requests) and re-validation of policy/delegation right before deferred approved execution. | **Tech Recommendation Awaiting Approval** | Finalises `DEC-007` and `DEC-016` replay protection. | Team / Product Owner | **P1** | `DEC-007`, `DEC-016` | `PROPOSED` |
| `OQ-012` | Keep legacy `docs/` as a concise public mirror or deprecate in favour of `context/`? | **Housekeeping** | Prevents future drift between `docs/` and `context/`. | Asvand | **P2** | None | `OPEN` |
| `OQ-013` | Confirm final SVG gate/bracket logo variant and offline-safe font stack (`Inter` + `JetBrains Mono` self-hosted vs. system sans/mono). | **Design Detail** | Ensures crisp visual identity on offline hackathon Wi-Fi. | Team | **P2** | [16-BRAND-IDENTITY.md](./16-BRAND-IDENTITY.md) | `OPEN` |
| `OQ-014` | 12-App Virtual Employee Desktop phased rollout strategy (Phase 3 core 4 apps + desktop shell + LATCH Agent; Phase 4 remaining 7 apps). *(12-app product requirement is CONFIRMED.)* | **Tech Recommendation Awaiting Approval** | Aligns earlier `06-ENVIRONMENT-CATALOG.md` with confirmed 12-app scope. | Product Owner | **P0** | `DEC-011` | `PROPOSED RESOLUTION READY` |
| `OQ-015` | Multi-tenant isolation (`DEC-013`) & multi-session authentication (`DEC-012`) technical design. *(Multi-tenancy & multi-session product requirements are CONFIRMED.)* | **Tech Recommendation Awaiting Approval** | Locks Phase 1 schema and auth middleware. | Product Owner | **P0** | `DEC-012`, `DEC-013` | `PROPOSED RESOLUTION READY` |
| `OQ-016` | Multi-role custom RBAC & dynamic non-transitive delegation technical design (`DEC-014`). *(Multi-role, custom roles & delegation product requirements are CONFIRMED.)* | **Tech Recommendation Awaiting Approval** | Locks Phase 1–2 RBAC & policy engine schema. | Product Owner | **P0** | `DEC-014` | `PROPOSED RESOLUTION READY` |
| `OQ-017` | Dataset v2.0.0 deterministic expansion strategy & cross-app shared data contracts (preserving verified v1.0.0 baseline). | **Tech Recommendation Awaiting Approval** | Aligns synthetic dataset generation with all 12 desktop applications. | Product Owner | **P1** | `OQ-014`–`OQ-016` | `PROPOSED RESOLUTION READY` |


## Decisions

- Concrete proposed technical answers for `OQ-014`–`OQ-018` are ready for sign-off alongside `DEC-011`–`DEC-016` and `DEC-018` in [23-DECISIONS-AND-CHANGES.md](./23-DECISIONS-AND-CHANGES.md).

## Constraints

- Never fabricate the verbatim `PS-CYB-02` problem statement (`OQ-001`); keep it explicitly awaiting the official source without blocking architecture or Phase 1 work.

## Unknowns

- External competition details (`OQ-001`, `OQ-002`) remain `OPEN` awaiting official source; technical choices (`DEC-007`, `DEC-011`–`DEC-016`, `DEC-018`, `OQ-003`–`OQ-011`, `OQ-014`–`OQ-018`) await explicit product-owner approval.

## Hallucination Prevention & Verification

- **Relevant Categories (from [19-HALLUCINATION-PREVENTION.md](./19-HALLUCINATION-PREVENTION.md)):** Documentation, Architecture, API, Data schema, Security.
- **Authoritative Sources:** Explicit product-owner confirmations in Prompt 0 & Prompt 0.5, [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md), and [23-DECISIONS-AND-CHANGES.md](./23-DECISIONS-AND-CHANGES.md).
- **How Claims Are Verified:** Automated cross-reference check ensures every `OQ-XXX` mentioned across `context/` is defined here; confirmed product requirements are cleanly separated from `PROPOSED` technical recommendations and external `OPEN` questions.
- **Assumptions & Unknowns:** All 18 items (`OQ-001`–`OQ-018`) are explicitly categorised without silent assumptions.
- **Central Policy:** [19-HALLUCINATION-PREVENTION.md](./19-HALLUCINATION-PREVENTION.md).

## Related Documents

- [00-CONTEXT-INDEX.md](./00-CONTEXT-INDEX.md)
- [02-OFFICIAL-PROBLEM-STATEMENT.md](./02-OFFICIAL-PROBLEM-STATEMENT.md)
- [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md)
- [23-DECISIONS-AND-CHANGES.md](./23-DECISIONS-AND-CHANGES.md)
