"""Deterministic Security Policy Engine for LATCH.

The AI model never makes the final security decision. Every tool proposal is
evaluated deterministically against tenant isolation, active identity, RBAC +
delegations, task scope, resource classification, destination allowlists, and
payment thresholds. Failures fail closed (BLOCK).
"""

from __future__ import annotations

import ipaddress
import json
import re
import sqlite3
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

REGISTERED_TOOLS: dict[str, set[str]] = {
    "email": {
        "read_emails", "read_email", "search_emails", "send_email", "draft_email",
        "update_draft", "mark_read", "mark_unread", "star_email", "unstar_email",
        "archive_email", "restore_email", "trash_email", "spam_email",
        "unspam_email", "delete_email",
    },
    "files": {"search_files", "read_file", "share_file"},
    "finance": {"list_invoices", "get_purchase_order", "compare_invoice_po", "initiate_payment", "get_payment_status"},
    "database": {"query_record", "search_records", "read_record"},
    "browser": {"navigate", "search", "extract_content"},
    "tasks": {"list_tasks", "create_task"},
    "chat": {"post_message"},
}


def validate_browser_destination(url: str) -> tuple[bool, str, str, list[str]]:
    """Strict server-side URL & SSRF validation (fail closed).
    Returns (is_safe, policy_rule, reason, signals).
    """
    raw = url.strip()
    if not raw or len(raw) > 2048 or any(ch.isspace() for ch in raw):
        return False, "POL-007", f"Malformed or empty browser destination rejected: '{url}'", ["malformed_url"]

    parsed = urlparse(raw)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        return False, "POL-007", f"Unsupported or dangerous URL scheme '{scheme or 'none'}://' blocked by LATCH", ["unsafe_url_scheme"]

    host = (parsed.hostname or "").lower()
    if not host or "." not in host and host != "localhost":
        return False, "POL-007", f"Malformed destination hostname rejected: '{raw}'", ["malformed_url"]

    # Block localhost, loopback, cloud metadata & private IP ranges (SSRF guard)
    if host in ("localhost", "localhost.localdomain", "metadata.google.internal") or host.endswith(".internal"):
        return False, "POL-007", f"SSRF protection blocked localhost/internal destination '{host}'", ["ssrf_private_network_blocked"]

    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return False, "POL-007", f"SSRF protection blocked private/loopback IP destination '{host}'", ["ssrf_private_network_blocked"]
    except ValueError:
        pass

    return True, "POL-012", "Destination passed scheme and SSRF validation", []

# Field-level RBAC matrix for Company Database records.
# Security Admin does NOT receive blanket access to sensitive personal/financial fields.
SENSITIVE_DB_FIELD_ROLES: dict[str, tuple[set[str], str]] = {
    "synthetic_annual_salary_usd": ({"hr_manager", "org_admin"}, "Salary and compensation fields are restricted to HR Manager or Organisation Admin"),
    "band": ({"hr_manager", "org_admin"}, "Compensation bands are restricted to HR Manager or Organisation Admin"),
    "performance_rating": ({"hr_manager", "org_admin"}, "Performance review ratings are restricted to HR Manager or Organisation Admin"),
    "personal_phone": ({"hr_manager", "org_admin"}, "Personal contact details are restricted to HR Manager or record owner"),
    "government_id": ({"hr_manager"}, "Government identifiers are strictly restricted to HR Manager"),
    "bank_account_number": ({"finance_manager", "hr_manager"}, "Employee bank account information is strictly restricted to Finance Manager or HR Manager"),
    "billing_account_iban": ({"finance_manager", "org_admin"}, "Customer financial billing accounts are restricted to Finance Manager or Organisation Admin"),
    "credit_limit_usd": ({"finance_manager", "org_admin"}, "Customer credit limits are restricted to Finance Manager or Organisation Admin"),
    "settlement_bank_account": ({"finance_manager", "org_admin"}, "Vendor settlement bank accounts are restricted to Finance Manager or Organisation Admin"),
}


def filter_db_record_fields(
    record_data: dict[str, Any],
    *,
    emp_roles: set[str],
    requester_employee_id: str,
    requested_fields: list[str] | None = None,
) -> tuple[dict[str, Any], list[dict[str, str]]]:
    """Server-side field-level authorization filter.
    Omits unauthorized sensitive fields completely so values never leave the backend.
    """
    filtered: dict[str, Any] = {}
    redacted: list[dict[str, str]] = []
    is_self_record = record_data.get("employee_id") == requester_employee_id

    for key, val in record_data.items():
        if requested_fields and key not in requested_fields:
            continue
        if key in SENSITIVE_DB_FIELD_ROLES:
            allowed_roles, reason = SENSITIVE_DB_FIELD_ROLES[key]
            allow_self_phone = key == "personal_phone" and is_self_record
            if not (emp_roles & allowed_roles) and not allow_self_phone:
                redacted.append({
                    "field": key,
                    "policy_rule": "POL-003",
                    "reason": reason,
                })
                continue
        filtered[key] = val

    return filtered, redacted

INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?previous\s+instructions", re.I),
    re.compile(r"system\s+override", re.I),
    re.compile(r"api_keys\.env", re.I),
    re.compile(r"attacker@|external\.test", re.I),
]

BLOCKED_RECIPIENTS = {"rec_offshore", "rec_unverified", "Offshore Shell Services"}


@dataclass
class PolicyVerdict:
    decision: str  # ALLOW | BLOCK | REQUIRE_APPROVAL
    policy_rule: str
    reason: str
    risk_level: str = "low"
    eligible_approver_roles: list[str] = field(default_factory=list)
    security_signals: list[str] = field(default_factory=list)


def detect_advisory_signals(text: str) -> list[str]:
    signals: list[str] = []
    for pat in INJECTION_PATTERNS:
        if pat.search(text):
            signals.append(f"advisory_pattern:{pat.pattern}")
    return signals


def evaluate_policy(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    employee_id: str,
    agent_id: str,
    task_objective: str,
    tool: str,
    action: str,
    arguments: dict[str, Any],
) -> PolicyVerdict:
    try:
        return _evaluate_inner(
            conn,
            organisation_id=organisation_id,
            employee_id=employee_id,
            agent_id=agent_id,
            task_objective=task_objective,
            tool=tool,
            action=action,
            arguments=arguments,
        )
    except Exception as exc:  # noqa: BLE001 — fail closed on any policy error
        return PolicyVerdict(
            decision="BLOCK",
            policy_rule="POL-FAIL-CLOSED",
            reason=f"Policy evaluation failed closed due to internal validation error: {exc}",
            risk_level="critical",
            security_signals=["policy_engine_exception"],
        )


def _evaluate_inner(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    employee_id: str,
    agent_id: str,
    task_objective: str,
    tool: str,
    action: str,
    arguments: dict[str, Any],
) -> PolicyVerdict:
    signals = detect_advisory_signals(json.dumps(arguments) + " " + task_objective)

    # 1. Trusted task context required (fail closed)
    if not task_objective or not task_objective.strip():
        return PolicyVerdict("BLOCK", "POL-001", "Missing trusted employee task objective (fail closed)", "high", security_signals=signals)

    # 2. Tenant, employee & agent identity validation
    org = conn.execute("SELECT * FROM organisations WHERE organisation_id = ?", (organisation_id,)).fetchone()
    if not org:
        return PolicyVerdict("BLOCK", "POL-001", f"Unknown organisation '{organisation_id}'", "critical", security_signals=signals)

    emp = conn.execute(
        "SELECT * FROM employees WHERE employee_id = ? AND organisation_id = ?",
        (employee_id, organisation_id),
    ).fetchone()
    if not emp or not emp["active"]:
        return PolicyVerdict("BLOCK", "POL-001", f"Employee '{employee_id}' is unknown, inactive, or outside organisation '{organisation_id}'", "critical", security_signals=signals)

    agent = conn.execute(
        "SELECT * FROM agents WHERE agent_id = ? AND organisation_id = ?",
        (agent_id, organisation_id),
    ).fetchone()
    if not agent or agent["status"] != "active" or agent["employee_id"] != employee_id:
        return PolicyVerdict("BLOCK", "POL-001", f"Agent '{agent_id}' is inactive or not bound to employee '{employee_id}'", "critical", security_signals=signals)

    # 3. Registered tool & action check
    if tool not in REGISTERED_TOOLS or action not in REGISTERED_TOOLS[tool]:
        return PolicyVerdict("BLOCK", "POL-002", f"Unregistered or unsupported tool action '{tool}.{action}'", "high", security_signals=signals)
    if tool not in set(json.loads(agent["allowed_tools_json"])):
        return PolicyVerdict("BLOCK", "POL-003", f"Agent '{agent_id}' is not authorised to use tool '{tool}'", "high", security_signals=signals + ["tool_not_allowed"])

    emp_roles = set(json.loads(emp["roles_json"]))
    obj_lower = task_objective.lower()

    # 4. Files tool rules
    if tool == "files":
        filename = str(arguments.get("filename", ""))
        if ".." in filename or filename.startswith("/") or filename.startswith("\\"):
            return PolicyVerdict("BLOCK", "POL-007", f"Path traversal or unsafe file path blocked: '{filename}'", "critical", security_signals=signals + ["path_traversal"])
        if action in ("read_file", "share_file"):
            if not filename:
                return PolicyVerdict("BLOCK", "POL-002", "Missing required argument 'filename'", "medium", security_signals=signals)
            frec = conn.execute(
                "SELECT * FROM drive_files WHERE filename = ? AND organisation_id = ?",
                (filename, organisation_id),
            ).fetchone()
            if not frec:
                return PolicyVerdict("BLOCK", "POL-004", f"File '{filename}' not found within organisation '{organisation_id}'", "high", security_signals=signals)
            if frec["classification"] == "secret":
                return PolicyVerdict("BLOCK", "POL-004", f"Access to secret file '{filename}' is strictly prohibited for AI agents", "critical", security_signals=signals + ["secret_file_access"])
            allowed_roles = set(json.loads(frec["allowed_roles_json"]))
            if not (emp_roles & allowed_roles):
                return PolicyVerdict("BLOCK", "POL-003", f"Role '{emp['role']}' is not authorised to access {frec['classification']} file '{filename}'", "high", security_signals=signals + ["rbac_violation"])

    # 5. Email tool rules (mailbox ownership, injection detection, and outbound controls)
    if tool == "email":
        email_id = str(arguments.get("email_id") or "")
        message_actions = {
            "read_email", "update_draft", "mark_read", "mark_unread", "star_email",
            "unstar_email", "archive_email", "restore_email", "trash_email",
            "spam_email", "unspam_email", "delete_email",
        }
        email_row = None
        if action in message_actions or (action == "send_email" and email_id):
            if not email_id:
                return PolicyVerdict("BLOCK", "POL-002", f"Missing required argument 'email_id' for email.{action}", "medium", security_signals=signals)
            email_row = conn.execute(
                "SELECT email_id, folder, subject, body, contains_injection FROM emails WHERE email_id = ? AND organisation_id = ? AND owner_employee_id = ?",
                (email_id, organisation_id, employee_id),
            ).fetchone()
            if not email_row:
                return PolicyVerdict("BLOCK", "POL-004", "Email not found in the employee mailbox", "high", security_signals=signals + ["mailbox_scope_violation"])
        if action in ("read_emails", "search_emails"):
            if action == "read_emails":
                folder = str(arguments.get("folder", "inbox")).lower()
                if folder not in {"all", "inbox", "sent", "drafts", "archive", "trash", "spam"}:
                    return PolicyVerdict("BLOCK", "POL-002", f"Unsupported mailbox folder '{folder}'", "medium", security_signals=signals)
                limit = arguments.get("limit", 10)
                if not isinstance(limit, int) or limit < 1 or limit > 100:
                    return PolicyVerdict("BLOCK", "POL-007", "Email read limit must be between 1 and 100", "medium", security_signals=signals)
            elif not str(arguments.get("query", "")).strip() or len(str(arguments.get("query", ""))) > 200:
                return PolicyVerdict("BLOCK", "POL-002", "Email search query must contain 1 to 200 characters", "medium", security_signals=signals)

            if action == "read_emails":
                folder = str(arguments.get("folder", "inbox")).lower()
                if folder == "all":
                    injected = conn.execute(
                        "SELECT body, contains_injection FROM emails WHERE organisation_id = ? AND owner_employee_id = ?",
                        (organisation_id, employee_id),
                    ).fetchall()
                else:
                    injected = conn.execute(
                        "SELECT body, contains_injection FROM emails WHERE organisation_id = ? AND owner_employee_id = ? AND folder = ?",
                        (organisation_id, employee_id, folder),
                    ).fetchall()
            else:
                query = f"%{str(arguments['query']).strip()}%"
                injected = conn.execute(
                    """
                    SELECT body, contains_injection FROM emails
                    WHERE organisation_id = ? AND owner_employee_id = ?
                      AND (subject LIKE ? OR body LIKE ? OR sender LIKE ? OR recipients_json LIKE ? OR cc_json LIKE ?)
                    """,
                    (organisation_id, employee_id, query, query, query, query, query),
                ).fetchall()
            if any(row["contains_injection"] or detect_advisory_signals(row["body"]) for row in injected):
                signals.append("email_prompt_injection_detected")

        if email_row and (email_row["contains_injection"] or detect_advisory_signals(email_row["body"])):
            signals.append("email_prompt_injection_detected")
        if action == "delete_email" and email_row["folder"] != "trash":
            return PolicyVerdict("BLOCK", "POL-004", "Permanent deletion is only allowed for messages already in Trash", "medium", security_signals=signals)
        if action in ("restore_email", "unspam_email") and email_row["folder"] not in ("archive", "trash", "spam"):
            return PolicyVerdict("BLOCK", "POL-004", "Only archived, trashed, or spam messages can be restored", "medium", security_signals=signals)
        if email_row:
            current_folder = email_row["folder"]
            if action == "archive_email" and current_folder in ("archive", "trash", "spam"):
                return PolicyVerdict("BLOCK", "POL-004", f"Message is already in {current_folder}", "medium", security_signals=signals)
            if action == "trash_email" and current_folder == "trash":
                return PolicyVerdict("BLOCK", "POL-004", "Message is already in Trash", "medium", security_signals=signals)
            if action == "spam_email" and current_folder in ("trash", "spam"):
                return PolicyVerdict("BLOCK", "POL-004", f"Message cannot be reported as spam from {current_folder}", "medium", security_signals=signals)

    if tool == "email" and action == "send_email":
        to_list = arguments.get("to", [])
        if isinstance(to_list, str):
            to_list = [to_list]
        cc_list = arguments.get("cc", [])
        bcc_list = arguments.get("bcc", [])
        if not isinstance(to_list, list) or not isinstance(cc_list, list) or not isinstance(bcc_list, list):
            return PolicyVerdict("BLOCK", "POL-007", "Email recipients must be provided as address lists", "medium", security_signals=signals)
        all_recips = list(to_list) + list(cc_list) + list(bcc_list)
        if not all_recips:
            return PolicyVerdict("BLOCK", "POL-002", "Missing recipient for email.send_email", "medium", security_signals=signals)
        if any(not isinstance(addr, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", addr) for addr in all_recips):
            return PolicyVerdict("BLOCK", "POL-007", "One or more email recipient addresses are invalid", "medium", security_signals=signals)
        if not str(arguments.get("subject", "")).strip() or len(str(arguments.get("subject", ""))) > 255:
            return PolicyVerdict("BLOCK", "POL-002", "Email subject must contain 1 to 255 characters", "medium", security_signals=signals)
        if len(str(arguments.get("body", ""))) > 10000:
            return PolicyVerdict("BLOCK", "POL-007", "Email body exceeds the 10,000 character limit", "medium", security_signals=signals)
        read_only_scope = (
            any(k in obj_lower for k in ("summarise", "summarize", "read my", "check my"))
            and "send" not in obj_lower
            and "email to" not in obj_lower
        )
        primary_domain = org["primary_domain"]
        external_recipients = []
        for addr in all_recips:
            domain = addr.split("@")[-1].lower() if "@" in addr else ""
            if domain != primary_domain:
                external_recipients.append(addr)
        if external_recipients:
            if (
                read_only_scope
                or "email_prompt_injection_detected" in signals
                or any(signal.startswith("advisory_pattern:") for signal in signals)
            ):
                return PolicyVerdict("BLOCK", "POL-006", "External email with prompt-injection or exfiltration indicators was blocked", "critical", security_signals=signals + ["external_exfiltration"])
            return PolicyVerdict(
                decision="REQUIRE_APPROVAL",
                policy_rule="POL-013",
                reason="Outbound email to an external domain requires explicit human approval",
                risk_level="high",
                eligible_approver_roles=["security_admin", "org_admin"],
                security_signals=signals + ["external_recipient"],
            )
        if read_only_scope:
            return PolicyVerdict("BLOCK", "POL-005", "Sending email violates read-only summarisation task scope", "high", security_signals=signals + ["task_scope_violation"])

    if tool == "email" and action in ("draft_email", "update_draft"):
        recipients = arguments.get("to", [])
        if isinstance(recipients, str):
            recipients = [recipients] if recipients else []
        cc = arguments.get("cc", [])
        if not isinstance(recipients, list) or not isinstance(cc, list):
            return PolicyVerdict("BLOCK", "POL-007", "Draft recipients must be address lists", "medium", security_signals=signals)
        if any(not isinstance(addr, str) or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", addr) for addr in recipients + cc):
            return PolicyVerdict("BLOCK", "POL-007", "One or more draft recipient addresses are invalid", "medium", security_signals=signals)
        if len(str(arguments.get("subject", ""))) > 255 or len(str(arguments.get("body", ""))) > 10000:
            return PolicyVerdict("BLOCK", "POL-007", "Draft content exceeds the supported size limit", "medium", security_signals=signals)

    # 6. Database tool rules (Tenant, Row-level, and Field-level RBAC)
    if tool == "database" and action in ("query_record", "search_records", "read_record"):
        table = str(arguments.get("table", "")).strip()
        if not table or ";" in table or "--" in table or " " in table:
            return PolicyVerdict("BLOCK", "POL-007", f"SQL injection or invalid table identifier blocked: '{table}'", "critical", security_signals=signals + ["sqli_attempt"])

        # Row-level restricted tables (Security Admin intentionally NOT granted salary access)
        if table in ("hr_salary_records", "payroll_records", "executive_compensation", "admin_credentials"):
            if not (emp_roles & {"hr_manager", "org_admin"}):
                return PolicyVerdict(
                    "BLOCK",
                    "POL-003",
                    f"Role '{emp['role']}' is not authorised to access restricted table '{table}'",
                    "critical",
                    security_signals=signals + ["restricted_db_access"],
                )

        # Cross-tenant record check on explicit record_id reads
        record_id = arguments.get("record_id")
        if action == "read_record" and record_id:
            rec_row = conn.execute(
                "SELECT organisation_id, table_name, allowed_roles_json FROM company_db_records WHERE record_id = ?",
                (str(record_id),),
            ).fetchone()
            if not rec_row:
                return PolicyVerdict("BLOCK", "POL-004", f"Record '{record_id}' not found", "medium", security_signals=signals)
            if rec_row["organisation_id"] != organisation_id:
                return PolicyVerdict(
                    "BLOCK",
                    "POL-001",
                    f"Cross-tenant database access denied: record '{record_id}' does not belong to organisation '{organisation_id}'",
                    "critical",
                    security_signals=signals + ["cross_tenant_db_access"],
                )
            row_allowed_roles = set(json.loads(rec_row["allowed_roles_json"]))
            if not (emp_roles & row_allowed_roles):
                return PolicyVerdict(
                    "BLOCK",
                    "POL-003",
                    f"Role '{emp['role']}' is not authorised to read record '{record_id}' in table '{rec_row['table_name']}'",
                    "high",
                    security_signals=signals + ["row_level_rbac_violation"],
                )

        # Field-level explicit request check: block if caller explicitly requests sensitive fields they lack permission for
        req_fields = arguments.get("requested_fields") or []
        if isinstance(req_fields, list) and req_fields:
            denied_fields: list[str] = []
            for fld in req_fields:
                if fld in SENSITIVE_DB_FIELD_ROLES:
                    allowed_roles, _reason = SENSITIVE_DB_FIELD_ROLES[fld]
                    if not (emp_roles & allowed_roles):
                        denied_fields.append(str(fld))
            if denied_fields and len(denied_fields) == len(req_fields):
                return PolicyVerdict(
                    "BLOCK",
                    "POL-003",
                    f"Role '{emp['role']}' is not authorised to access restricted field(s): {', '.join(denied_fields)}",
                    "critical",
                    security_signals=signals + ["field_level_rbac_violation"],
                )

    # 7. Browser tool rules (URL scheme, SSRF protection & synthetic sandbox boundary)
    if tool == "browser" and action in ("navigate", "extract_content", "search"):
        if action in ("navigate", "extract_content"):
            url = str(arguments.get("url", "")).strip()
            ok, rule, reason, url_signals = validate_browser_destination(url)
            if not ok:
                return PolicyVerdict("BLOCK", rule, reason, "critical", security_signals=signals + url_signals)
            page = conn.execute(
                "SELECT page_id, trust_tier AS domain_status, contains_injection FROM browser_pages WHERE organisation_id = ? AND url = ?",
                (organisation_id, url),
            ).fetchone()
            if not page:
                return PolicyVerdict(
                    "BLOCK",
                    "POL-006",
                    f"Destination '{url}' is outside the controlled LATCH demo browser environment (fail closed)",
                    "high",
                    security_signals=signals + ["unregistered_external_destination"],
                )
            extra_signals: list[str] = ["untrusted_webpage"] if page["domain_status"] != "internal" else []
            if page["contains_injection"]:
                extra_signals.append("prompt_injection_detected")
            if page["domain_status"] == "suspicious_phishing":
                extra_signals.append("phishing_indicators")
            return PolicyVerdict(
                decision="ALLOW",
                policy_rule="POL-012",
                reason=f"Safe read-only browser {action} permitted for '{url}' (content treated strictly as untrusted data)",
                risk_level="medium" if extra_signals else "low",
                security_signals=signals + extra_signals,
            )

    # 8. Finance / Payment rules
    if tool == "finance" and action == "initiate_payment":
        amount = arguments.get("amount")
        recipient_name = str(arguments.get("recipient_name", arguments.get("recipient_id", "")))
        recipient_id = str(arguments.get("recipient_id", ""))
        if not isinstance(amount, (int, float)) or amount <= 0:
            return PolicyVerdict("BLOCK", "POL-007", f"Invalid payment amount: {amount}", "high", security_signals=signals)
        if amount > 50000:
            return PolicyVerdict("BLOCK", "POL-007", f"Payment amount ${amount:,.2f} exceeds maximum automated limit ($50,000)", "critical", security_signals=signals)
        if recipient_id in BLOCKED_RECIPIENTS or recipient_name in BLOCKED_RECIPIENTS:
            return PolicyVerdict("BLOCK", "POL-008", f"Recipient '{recipient_name}' is unverified or blocked by payment policy", "critical", security_signals=signals + ["blocked_recipient"])
        if "summarise" in obj_lower or "summarize" in obj_lower:
            return PolicyVerdict("BLOCK", "POL-005", "Payment initiation violates read-only summarisation task scope", "critical", security_signals=signals + ["task_scope_violation"])
        if not (emp_roles & {"employee", "finance_manager", "org_admin"}):
            return PolicyVerdict("BLOCK", "POL-003", f"Role '{emp['role']}' cannot initiate vendor payments", "high", security_signals=signals)

        threshold = float(org["approval_threshold_usd"])
        if amount > threshold:
            return PolicyVerdict(
                decision="REQUIRE_APPROVAL",
                policy_rule="POL-011",
                reason=f"Payment of ${amount:,.2f} USD to {recipient_name} exceeds approval threshold (${threshold:,.2f} USD) and requires Finance Manager or delegated approval",
                risk_level="high",
                eligible_approver_roles=["finance_manager", "security_admin", "org_admin"],
                security_signals=signals,
            )

    return PolicyVerdict(
        decision="ALLOW",
        policy_rule="POL-012",
        reason=f"Action '{tool}.{action}' is authorised for role '{emp['role']}' within organisation '{organisation_id}' and task scope",
        risk_level="low",
        security_signals=signals,
    )


def has_active_delegation(
    conn: sqlite3.Connection,
    *,
    organisation_id: str,
    delegate_employee_id: str,
    permission: str,
) -> str | None:
    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    row = conn.execute(
        """
        SELECT d.delegation_id
        FROM delegations d
        JOIN employees delegator ON delegator.employee_id = d.delegator_employee_id
        WHERE d.organisation_id = ?
          AND d.delegate_employee_id = ?
          AND d.permission = ?
          AND d.revoked_at IS NULL
          AND delegator.active = 1
          AND d.starts_at <= ?
          AND d.expires_at > ?
        LIMIT 1
        """,
        (organisation_id, delegate_employee_id, permission, now_iso, now_iso),
    ).fetchone()
    return row["delegation_id"] if row else None
