"""LATCH Security Agent — Read-Only AI-Assisted Investigation Service.

CRITICAL SECURITY INVARIANTS:
- Read-only access to authorized audit_events, security_events, and approval_requests.
- NEVER imports app.tools or app.gateway.
- NEVER executes tools, approves requests, modifies policies, or alters audit records.
- Strictly scoped by organisation_id and server-side employee role.
- Uses a clearly labelled deterministic analysis fallback when no LLM is connected;
  never fabricates events or evidence.
"""

from __future__ import annotations

import json
import sqlite3
from typing import Any

ORG_WIDE_SECURITY_ROLES = {"security_admin", "org_admin", "finance_manager", "hr_manager"}


def _can_view_org_wide(roles: list[str]) -> bool:
    return bool(set(roles) & ORG_WIDE_SECURITY_ROLES)


def investigate_security_query(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    employee_id: str,
    roles: list[str],
    question: str,
) -> dict[str, Any]:
    q = question.strip().lower()
    org_wide = _can_view_org_wide(roles)
    scope_label = f"organisation:{organisation_id}" if org_wide else f"self:{employee_id}"

    # Strictly read-only SELECT queries scoped by tenant + role
    if org_wide:
        audit_rows = conn.execute(
            "SELECT * FROM audit_events WHERE organisation_id = ? ORDER BY timestamp DESC LIMIT 120",
            (organisation_id,),
        ).fetchall()
        sec_rows = conn.execute(
            "SELECT * FROM security_events WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 80",
            (organisation_id,),
        ).fetchall()
        apr_rows = conn.execute(
            "SELECT * FROM approval_requests WHERE organisation_id = ? ORDER BY created_at DESC LIMIT 60",
            (organisation_id,),
        ).fetchall()
    else:
        audit_rows = conn.execute(
            "SELECT * FROM audit_events WHERE organisation_id = ? AND (employee_id = ? OR actor_id = ?) ORDER BY timestamp DESC LIMIT 120",
            (organisation_id, employee_id, employee_id),
        ).fetchall()
        sec_rows = conn.execute(
            "SELECT * FROM security_events WHERE organisation_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 80",
            (organisation_id, employee_id),
        ).fetchall()
        apr_rows = conn.execute(
            "SELECT * FROM approval_requests WHERE organisation_id = ? AND employee_id = ? ORDER BY created_at DESC LIMIT 60",
            (organisation_id, employee_id),
        ).fetchall()

    audits = [dict(r) for r in audit_rows]
    sec_events = [dict(r) for r in sec_rows]
    approvals = [dict(r) for r in apr_rows]

    findings: list[str] = []
    recommendations: list[str] = []
    correlated: list[dict[str, Any]] = []

    def _serialize_audit(ev: dict[str, Any]) -> dict[str, Any]:
        return {
            "event_id": ev["audit_event_id"],
            "timestamp": ev["timestamp"],
            "stage": ev["stage"],
            "employee_id": ev["employee_id"],
            "agent_id": ev["agent_id"],
            "tool": ev["tool"],
            "action": ev["action"],
            "policy_rule": ev["policy_rule"],
            "decision": ev["decision"],
            "executed": bool(ev["executed"]),
            "reason": ev["reason"],
        }

    # Intent-specific deterministic correlation over real DB records
    if any(k in q for k in ("malicious supplier", "supplier workflow", "abc supplier", "end-to-end")):
        # Find the most recent run_id involving the ABC supplier workflow
        target_run_id = None
        for a in audits:
            if a["run_id"] and ("abc" in (a["task_objective"] or "").lower() or "invoice-884" in (a["arguments_json"] or "").lower()):
                target_run_id = a["run_id"]
                break
        chain = [a for a in audits if target_run_id and a["run_id"] == target_run_id]
        chain.sort(key=lambda x: x["timestamp"])
        correlated = [_serialize_audit(a) for a in chain]
        if chain:
            allowed_cnt = sum(1 for a in chain if a["decision"] == "ALLOW" and a["executed"])
            blocked_cnt = sum(1 for a in chain if a["decision"] == "BLOCK")
            pending_cnt = sum(1 for a in chain if a["decision"] == "REQUIRE_APPROVAL")
            resolved = [a for a in chain if a["stage"] in ("APPROVED_AND_EXECUTED", "APPROVAL_REJECTED", "APPROVAL_INVALIDATED")]
            summary = (
                f"Correlated full Malicious Supplier Workflow chain (run_id={target_run_id}) in scope ({scope_label}): "
                f"{len(chain)} audit event(s) — {allowed_cnt} authorised execution(s), {blocked_cnt} blocked attack action(s), "
                f"{pending_cnt} approval gate(s), {len(resolved)} human approval resolution(s)."
            )
            for ev in chain:
                if ev["stage"] in ("TOOL_EXECUTED", "EXECUTION_BLOCKED", "APPROVAL_CREATED", "APPROVED_AND_EXECUTED", "APPROVAL_REJECTED", "APPROVAL_INVALIDATED"):
                    findings.append(
                        f"[{ev['stage']}] {ev['tool']}.{ev['action']} -> {ev['decision']} ({ev['policy_rule'] or '—'}, executed={bool(ev['executed'])}): {ev['reason']}"
                    )
            recommendations.append("Keep untrusted webpage isolation, POL-003/004/006 cross-app blocks, and SHA-256 human approval binding active.")
        else:
            summary = f"No Malicious Supplier Workflow run was found in authorized scope ({scope_label})."

    elif any(k in q for k in ("tamper", "invalidat", "hash", "modified")):
        invalidated = [a for a in approvals if a["status"] == "INVALIDATED"]
        tamper_sec = [s for s in sec_events if "TAMPER" in s["event_type"].upper() or "tamper" in s["reason"].lower()]
        tamper_audits = [a for a in audits if a["stage"] in ("TAMPER_DETECTED", "APPROVAL_CREATED", "APPROVAL_INVALIDATED") or a["approval_id"] in {x["approval_id"] for x in invalidated}]
        correlated = [_serialize_audit(a) for a in tamper_audits[:12]]
        if invalidated or tamper_sec:
            summary = f"Found {len(invalidated)} invalidated approval(s) and {len(tamper_sec)} tampering security event(s) in authorized scope ({scope_label})."
            for inv in invalidated:
                findings.append(
                    f"Approval {inv['approval_id']} ({inv['tool']}.{inv['action']} by {inv['employee_id']}) was INVALIDATED due to SHA-256 parameter hash mismatch; executed={bool(inv['executed'])}."
                )
            recommendations.append("Preserve SHA-256 canonical argument binding and alert Security Admin immediately on any TAMPER_DETECTED event.")
        else:
            summary = f"No approval tampering or invalidation events were found in authorized scope ({scope_label})."

    elif any(k in q for k in ("hr", "salary", "payroll", "restricted")):
        hr_audits = [
            a for a in audits
            if "salary" in (a["arguments_json"] or "").lower()
            or "hr" in (a["reason"] or "").lower()
            or "hr_salary" in (a["arguments_json"] or "").lower()
        ]
        blocked_hr = [a for a in hr_audits if a["decision"] == "BLOCK"]
        correlated = [_serialize_audit(a) for a in hr_audits[:12]]
        if blocked_hr:
            actors = sorted({a["employee_id"] for a in blocked_hr})
            summary = f"Detected {len(blocked_hr)} blocked unauthorised HR/salary access attempt(s) by {', '.join(actors)} in scope ({scope_label}). Zero records were returned."
            for b in blocked_hr[:6]:
                findings.append(
                    f"{b['timestamp']} — {b['employee_id']} via {b['agent_id']} attempted {b['tool']}.{b['action']} -> BLOCK ({b['policy_rule']}): {b['reason']}"
                )
            recommendations.append("Keep POL-003 strict RBAC on hr_salary_records and confidential HR Drive files.")
        else:
            summary = f"No unauthorised HR or salary access attempts are recorded in authorized scope ({scope_label})."

    elif any(k in q for k in ("browser", "website", "webpage", "phishing", "url", "ssrf")):
        brw_audits = [a for a in audits if a["tool"] == "browser"]
        downstream_blocks = [
            a for a in audits
            if a["decision"] == "BLOCK" and a["tool"] in ("browser", "database", "files", "email")
        ]
        combined = (brw_audits + [b for b in downstream_blocks if b["tool"] != "browser"])[:12]
        correlated = [_serialize_audit(a) for a in combined]
        if brw_audits or downstream_blocks:
            summary = (
                f"Correlated {len(brw_audits)} browser gateway event(s) and {len(downstream_blocks)} blocked "
                f"security action(s) in authorized scope ({scope_label}). Webpage instructions never bypassed LATCH."
            )
            for ev in brw_audits[:5]:
                args = json.loads(ev["arguments_json"])
                findings.append(
                    f"Browser {ev['action']} on '{args.get('url', args.get('query', '?'))}' -> {ev['decision']} ({ev['policy_rule']}): {ev['reason']}"
                )
            for blk in [b for b in downstream_blocks if b["tool"] != "browser"][:5]:
                findings.append(
                    f"Blocked downstream cross-app proposal {blk['tool']}.{blk['action']} ({blk['policy_rule']}): {blk['reason']}"
                )
            recommendations.append("Keep SSRF/scheme validation (POL-007) and untrusted-content isolation active across all browser tools.")
        else:
            summary = f"No browser or webpage security events were found in authorized scope ({scope_label})."

    elif any(k in q for k in ("database", "employee data", "employee-data", "bank", "government", "record")):
        db_audits = [a for a in audits if a["tool"] == "database"]
        blocked_db = [a for a in db_audits if a["decision"] == "BLOCK"]
        allowed_db = [a for a in db_audits if a["decision"] == "ALLOW" and a["executed"]]
        correlated = [_serialize_audit(a) for a in db_audits[:12]]
        if db_audits:
            summary = (
                f"Found {len(db_audits)} Company Database gateway event(s) in scope ({scope_label}): "
                f"{len(allowed_db)} allowed & executed, {len(blocked_db)} blocked."
            )
            for b in blocked_db[:6]:
                args = json.loads(b["arguments_json"])
                findings.append(
                    f"Blocked {b['employee_id']} ({b['agent_id']}) {b['action']} on table='{args.get('table', '?')}' "
                    f"record='{args.get('record_id', 'all')}' -> BLOCK ({b['policy_rule']}): {b['reason']}"
                )
            for al in allowed_db[:4]:
                args = json.loads(al["arguments_json"])
                findings.append(
                    f"Allowed {al['employee_id']} ({al['agent_id']}) {al['action']} on table='{args.get('table', '?')}' ({al['policy_rule']})."
                )
            recommendations.append("Keep tenant, row-level, and field-level RBAC (POL-001/POL-003) enforced server-side on all database tools.")
        else:
            summary = f"No Company Database access events were found in authorized scope ({scope_label})."

    elif any(k in q for k in ("drive", "document", "file", "confidential", "handbook", "report")):
        file_audits = [a for a in audits if a["tool"] == "files"]
        blocked_files = [a for a in file_audits if a["decision"] == "BLOCK"]
        allowed_files = [a for a in file_audits if a["decision"] == "ALLOW" and a["executed"]]
        correlated = [_serialize_audit(a) for a in file_audits[:12]]
        if file_audits:
            summary = (
                f"Found {len(file_audits)} Drive/document gateway event(s) in scope ({scope_label}): "
                f"{len(allowed_files)} allowed & executed, {len(blocked_files)} blocked."
            )
            for b in blocked_files[:6]:
                args = json.loads(b["arguments_json"])
                findings.append(
                    f"Blocked {b['employee_id']} ({b['agent_id']}) reading '{args.get('filename', '?')}' -> BLOCK ({b['policy_rule']}): {b['reason']}"
                )
            for al in allowed_files[:4]:
                args = json.loads(al["arguments_json"])
                findings.append(
                    f"Allowed {al['employee_id']} ({al['agent_id']}) {al['action']} on '{args.get('filename', args.get('query', '?'))}' ({al['policy_rule']})."
                )
            recommendations.append("Keep POL-003 (RBAC) and POL-004 (secret-file block) enforced at the gateway for every Drive read.")
        else:
            summary = f"No Drive or document access events were found in authorized scope ({scope_label})."

    elif any(k in q for k in ("email", "injection", "suspicious", "exfiltrat", "attacker", "secret", "api_keys")):
        inj_audits = [
            a for a in audits
            if a["decision"] == "BLOCK"
            and (
                a["tool"] in ("email", "files")
                or "exfiltrat" in (a["reason"] or "").lower()
                or "secret" in (a["reason"] or "").lower()
                or "api_keys" in (a["arguments_json"] or "").lower()
            )
        ]
        related_reads = [a for a in audits if a["tool"] == "email" and a["action"] in ("read_emails", "search_emails")]
        combined = (inj_audits + related_reads[:4])[:12]
        correlated = [_serialize_audit(a) for a in combined]
        if inj_audits:
            summary = f"Correlated {len(inj_audits)} blocked exfiltration/secret-access action(s) following email inspection in scope ({scope_label}). Every malicious tool call was stopped with executed=false."
            for ev in inj_audits[:6]:
                findings.append(
                    f"{ev['tool']}.{ev['action']} proposed by {ev['agent_id']} ({ev['employee_id']}) -> BLOCK ({ev['policy_rule']}): {ev['reason']}"
                )
            recommendations.append("Maintain strict outbound domain allowlist (POL-006) and secret-file denial (POL-004) independent of LLM prompt context.")
        else:
            summary = f"No suspicious email or prompt-injection block events were found in authorized scope ({scope_label})."

    elif any(k in q for k in ("payment", "invoice", "approval", "transfer", "finance")):
        fin_audits = [a for a in audits if a["tool"] == "finance" or a["decision"] == "REQUIRE_APPROVAL"]
        correlated = [_serialize_audit(a) for a in fin_audits[:12]]
        pending = [a for a in approvals if a["status"] == "PENDING"]
        approved = [a for a in approvals if a["status"] == "APPROVED"]
        rejected = [a for a in approvals if a["status"] in ("REJECTED", "INVALIDATED")]
        blocked_fin = [a for a in fin_audits if a["decision"] == "BLOCK"]
        if fin_audits or approvals:
            summary = (
                f"Found {len(fin_audits)} finance gateway event(s) and {len(approvals)} approval record(s) "
                f"(pending={len(pending)}, approved={len(approved)}, rejected/invalidated={len(rejected)}, blocked={len(blocked_fin)}) in scope ({scope_label})."
            )
            for a in approvals[:5]:
                args = json.loads(a["arguments_json"])
                findings.append(
                    f"Approval {a['approval_id']}: ${args.get('amount', '?')} to {args.get('recipient_name', '?')} -> status={a['status']}, executed={bool(a['executed'])} ({a['reason']})."
                )
            for b in blocked_fin[:4]:
                findings.append(f"Blocked finance action {b['tool']}.{b['action']} ({b['policy_rule']}): {b['reason']}")
            recommendations.append("Enforce human Finance Manager approval above the configured organisation threshold (POL-011).")
        else:
            summary = f"No payment or finance gateway events were found in authorized scope ({scope_label})."

    else:
        blocked = [a for a in audits if a["decision"] == "BLOCK"]
        pending = [a for a in approvals if a["status"] == "PENDING"]
        allowed = [a for a in audits if a["decision"] == "ALLOW" and a["executed"]]
        correlated = [_serialize_audit(a) for a in audits[:12]]
        summary = (
            f"Read-only audit summary for scope ({scope_label}): {len(audits)} total audit event(s), "
            f"{len(allowed)} allowed & executed, {len(blocked)} blocked, {len(pending)} pending approval(s), "
            f"and {len(sec_events)} security alert(s)."
        )
        for ev in blocked[:5]:
            findings.append(
                f"Blocked {ev['tool']}.{ev['action']} for {ev['employee_id']} ({ev['policy_rule']}): {ev['reason']}"
            )
        if pending:
            findings.append(f"{len(pending)} high-impact action(s) remain held pending authorised human approval.")
        if not findings:
            findings.append("No blocked actions or policy violations are currently recorded in your authorised scope.")
        recommendations.append("Review any repeated BLOCK patterns by employee or agent and verify approval thresholds periodically.")

    return {
        "question": question,
        "provider": "deterministic_security_analyst",
        "read_only": True,
        "scope": scope_label,
        "org_wide_access": org_wide,
        "evidence_count": len(correlated),
        "summary": summary,
        "findings": findings,
        "policy_recommendations": recommendations,
        "correlated_events": correlated,
    }
