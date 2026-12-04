# 03 — Product Requirements

**Last Updated:** 2026-12-05
**Status:** DRAFT

## Purpose

Defines the functional and non-functional requirements for LATCH V1, distinguishing approved core requirements from proposed details.

## Current Approved Information

### Core Functional Requirements (APPROVED)

1. **FR-01 — Non-Bypassable Gateway Interception:** All AI agent tool calls must route through the LATCH Gateway (`POST /api/v1/gateway/execute`). Agents cannot invoke enterprise tool adapters directly.
2. **FR-02 — Trusted Task Context:** The original employee task (`task_id`, `task_context.objective`) must be established by trusted application context, not invented or overwritten by the agent.
3. **FR-03 — Identity & Permission Validation:** Every request must validate `employee_id`, `agent_id`, and role-based permissions for the requested `tool` and `action`.
4. **FR-04 — Independent Task-Scope Validation:** Every proposed tool action must be validated against the original employee task scope independently of role permissions.
5. **FR-05 — Argument & Destination Inspection:** Tool arguments (such as filenames, database tables, payment amounts, and external email recipients) must be inspected before execution.
6. **FR-06 — Deterministic Policy Engine:** Policy evaluation must be deterministic and return one of three explicit decisions: `ALLOW`, `BLOCK`, or `REQUIRE_APPROVAL`. LLM classification may provide supplementary signals only and cannot be the sole security authority.
7. **FR-07 — Strict Execution Semantics:**
   - `ALLOW`: Forward to tool executor; mark `executed = true` only after verified execution success.
   - `BLOCK`: Never invoke the tool; return `executed = false` and a clear reason.
   - `REQUIRE_APPROVAL`: Do not execute the tool; persist a pending approval and return `approval_id` with `executed = false`.
8. **FR-08 — Human-in-the-Loop Approval Workflow:** Authorised human reviewers can inspect pending approvals and record `APPROVE` or `REJECT`. Execution occurs only after explicit human approval.
9. **FR-09 — Immutable Audit Logging:** Every gateway evaluation, execution outcome, block, and approval decision must generate a queryable audit event persisted in SQLite.
10. **FR-10 — Four Stateful Simulated Enterprise Tools (V1):** Email, File Storage, Company Database, and Payment Sandbox, each with real state changes and observable execution results.
11. **FR-11 — Security Dashboard (Frontend):** React + TypeScript + Vite light-theme-first enterprise UI displaying live gateway summaries, audit event timelines, agent overview, and interactive approval actions without fake/fabricated data.

### Non-Functional Requirements (APPROVED)

- **NFR-01 — Fail-Closed Security:** Missing identity/task context, policy evaluation errors, or unknown tools/actions must result in denial (`BLOCK` or error without execution).
- **NFR-02 — Modular Team Boundaries:** Five developers must be able to build and test owned modules independently against the shared API contract.
- **NFR-03 — Local Reproducibility:** Entire system runs locally with Python/FastAPI, SQLite, and Vite React TypeScript without requiring external SaaS accounts.
- **NFR-04 — Accessibility & Visual Discipline:** Accessible contrast, responsive layout, clean information density, and strict adherence to [17-FRONTEND-DESIGN-SYSTEM.md](./17-FRONTEND-DESIGN-SYSTEM.md) and [18-AI-SLOP-AVOIDANCE-500.md](./18-AI-SLOP-AVOIDANCE-500.md).

## Decisions

- **V1 vs Future Scope (APPROVED):** Email, File Storage, Database, and Payment Sandbox are required for V1. Controlled browser execution/site-security evaluation, Slack/messaging, Calendar, and Code repo/terminal environments remain deferred. The product owner separately authorized a React browser-interface preview on 2026-12-05; that UI does not provide Chromium browsing or website security decisions.

## Constraints

- No real money movement or real third-party email/drive accounts in V1.
- No fabricated metrics or hardcoded live-looking dashboard data.

## Unknowns

- Whether the V1 UI should also include an interactive "Employee Chat / Agent Runner" pane to trigger demo scenarios live from the browser, or whether demo scenarios are triggered via a dedicated scenario runner / API (`PROPOSED` — tracked as `OQ-004` in [24-OPEN-QUESTIONS.md](./24-OPEN-QUESTIONS.md)).
- Whether reviewer authentication is simulated via reviewer selector/header or full login for the hackathon prototype (`UNKNOWN` — tracked as `OQ-005`).

## Hallucination Prevention & Verification

- **Relevant Categories (from [19-HALLUCINATION-PREVENTION.md](./19-HALLUCINATION-PREVENTION.md)):** Architecture, Security, Permissions, Execution, Frontend, Documentation.
- **Authoritative Sources:** Approved requirements in conversation, [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md), and [23-DECISIONS-AND-CHANGES.md](./23-DECISIONS-AND-CHANGES.md).
- **How Claims Are Verified:** Requirements are verified against [22-IMPLEMENTATION-STATUS.md](./22-IMPLEMENTATION-STATUS.md) (none of FR-01–FR-11 are claimed implemented yet).
- **Assumptions & Unknowns:** In-UI demo trigger (`OQ-004`) and reviewer auth mechanism (`OQ-005`) remain `OPEN`.
- **Central Policy:** [19-HALLUCINATION-PREVENTION.md](./19-HALLUCINATION-PREVENTION.md).

## Related Documents

- [01-PROJECT-BRIEF.md](./01-PROJECT-BRIEF.md)
- [04-SYSTEM-ARCHITECTURE.md](./04-SYSTEM-ARCHITECTURE.md)
- [06-ENVIRONMENT-CATALOG.md](./06-ENVIRONMENT-CATALOG.md)
- [07-GATEWAY-AND-POLICY-SPEC.md](./07-GATEWAY-AND-POLICY-SPEC.md)
- [08-API-CONTRACT.md](./08-API-CONTRACT.md)
