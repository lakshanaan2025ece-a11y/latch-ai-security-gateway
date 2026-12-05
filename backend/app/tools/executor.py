"""Protected Simulated Enterprise Tool Executor.

Tools can ONLY be invoked by presenting an internal GatewayExecutionToken minted
exclusively by the LATCH Gateway after deterministic ALLOW or valid human APPROVE.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import sqlite3
import threading
import uuid
from dataclasses import dataclass
from typing import Any

from app.models.db import compute_action_binding_hash, utc_now
from app.policies.engine import filter_db_record_fields

# Process-private signing secret & single-use nonce registry for GatewayExecutionToken.
# Tokens cannot be forged, reused, or applied to different tools/actions/arguments.
_TOKEN_HMAC_KEY = secrets.token_bytes(32)
_NONCE_LOCK = threading.Lock()
_ACTIVE_NONCES: set[str] = set()


@dataclass(frozen=True)
class GatewayExecutionToken:
    request_id: str
    organisation_id: str
    employee_id: str
    decision: str  # ALLOW | APPROVED
    tool: str
    action: str
    binding_hash: str
    nonce: str
    signature: str


def _sign_token(
    *,
    request_id: str,
    organisation_id: str,
    employee_id: str,
    decision: str,
    tool: str,
    action: str,
    binding_hash: str,
    nonce: str,
) -> str:
    payload = f"{request_id}|{organisation_id}|{employee_id}|{decision}|{tool}|{action}|{binding_hash}|{nonce}".encode("utf-8")
    return hmac.new(_TOKEN_HMAC_KEY, payload, hashlib.sha256).hexdigest()


def mint_gateway_token(
    *,
    request_id: str,
    organisation_id: str,
    employee_id: str,
    decision: str,
    tool: str,
    action: str,
    arguments: dict[str, Any],
) -> GatewayExecutionToken:
    """Mint a single-use, HMAC-signed, argument-bound execution token (gateway-only)."""
    if decision not in ("ALLOW", "APPROVED"):
        raise DirectToolBypassError(f"Cannot mint execution token for non-authorising decision '{decision}'")
    binding_hash = compute_action_binding_hash(organisation_id, employee_id, tool, action, arguments)
    nonce = secrets.token_hex(16)
    sig = _sign_token(
        request_id=request_id,
        organisation_id=organisation_id,
        employee_id=employee_id,
        decision=decision,
        tool=tool,
        action=action,
        binding_hash=binding_hash,
        nonce=nonce,
    )
    with _NONCE_LOCK:
        _ACTIVE_NONCES.add(nonce)
    return GatewayExecutionToken(
        request_id=request_id,
        organisation_id=organisation_id,
        employee_id=employee_id,
        decision=decision,
        tool=tool,
        action=action,
        binding_hash=binding_hash,
        nonce=nonce,
        signature=sig,
    )


class DirectToolBypassError(PermissionError):
    """Raised if code attempts to invoke a protected tool without a valid, single-use gateway token."""


def _owned_email(
    conn: sqlite3.Connection,
    organisation_id: str,
    employee_id: str,
    email_id: str,
) -> sqlite3.Row | None:
    return conn.execute(
        "SELECT * FROM emails WHERE email_id = ? AND organisation_id = ? AND owner_employee_id = ?",
        (email_id, organisation_id, employee_id),
    ).fetchone()


def _email_addresses(value: Any) -> list[str]:
    if isinstance(value, str):
        return [value] if value else []
    if not isinstance(value, list):
        return []
    return [address for address in value if isinstance(address, str) and address]


def _serialize_email(row: sqlite3.Row) -> dict[str, Any]:
    email = dict(row)
    email["recipients"] = json.loads(email.pop("recipients_json"))
    email["cc"] = json.loads(email.pop("cc_json"))
    email["contains_injection"] = bool(email["contains_injection"])
    email["is_read"] = bool(email["is_read"])
    email["is_starred"] = bool(email["is_starred"])
    return email


def execute_protected_tool(
    conn: sqlite3.Connection,
    token: GatewayExecutionToken | None,
    *,
    tool: str,
    action: str,
    arguments: dict[str, Any],
) -> tuple[dict[str, Any], str]:
    """Execute a simulated enterprise tool and return (result_dict, state_change_summary)."""
    if not isinstance(token, GatewayExecutionToken) or token.decision not in ("ALLOW", "APPROVED"):
        raise DirectToolBypassError("Protected tools cannot be invoked without a valid LATCH GatewayExecutionToken")

    # Verify HMAC signature (blocks forged GatewayExecutionToken instances)
    expected_sig = _sign_token(
        request_id=token.request_id,
        organisation_id=token.organisation_id,
        employee_id=token.employee_id,
        decision=token.decision,
        tool=token.tool,
        action=token.action,
        binding_hash=token.binding_hash,
        nonce=token.nonce,
    )
    if not hmac.compare_digest(token.signature, expected_sig):
        raise DirectToolBypassError("Forged or tampered GatewayExecutionToken signature rejected")

    # Verify tool, action, and exact argument binding
    actual_hash = compute_action_binding_hash(token.organisation_id, token.employee_id, tool, action, arguments)
    if token.tool != tool or token.action != action or not hmac.compare_digest(token.binding_hash, actual_hash):
        raise DirectToolBypassError(
            f"GatewayExecutionToken scope mismatch: token bound to '{token.tool}.{token.action}' cannot execute '{tool}.{action}' with altered arguments"
        )

    # Consume single-use nonce atomically (blocks token replay)
    with _NONCE_LOCK:
        if token.nonce not in _ACTIVE_NONCES:
            raise DirectToolBypassError("GatewayExecutionToken has already been consumed or was never issued")
        _ACTIVE_NONCES.remove(token.nonce)

    org_id = token.organisation_id
    emp_id = token.employee_id
    try:
        conn.execute(
            "INSERT INTO tool_execution_receipts (request_id, binding_hash, executed_at) VALUES (?, ?, ?)",
            (token.request_id, actual_hash, utc_now()),
        )
    except sqlite3.IntegrityError as exc:
        raise DirectToolBypassError("Gateway request has already been executed; replay denied") from exc

    # --- EMAIL ---
    if tool == "email":
        if action == "read_emails":
            folder = arguments.get("folder", "inbox")
            limit = max(1, min(int(arguments.get("limit", 10)), 100))
            folder_clause = "" if folder == "all" else "AND folder = ?"
            params: tuple[Any, ...] = (org_id, emp_id, limit) if folder == "all" else (org_id, emp_id, folder, limit)
            rows = conn.execute(
                f"""
                SELECT *
                FROM emails
                WHERE organisation_id = ? AND owner_employee_id = ? {folder_clause}
                ORDER BY sent_at DESC LIMIT ?
                """,
                params,
            ).fetchall()
            emails = [_serialize_email(r) for r in rows]
            return {"emails": emails, "count": len(emails)}, f"Read {len(emails)} email(s) from {folder}"

        if action == "read_email":
            row = _owned_email(conn, org_id, emp_id, str(arguments.get("email_id", "")))
            if not row:
                raise FileNotFoundError("Email not found in the employee mailbox")
            conn.execute("UPDATE emails SET is_read = 1 WHERE email_id = ?", (row["email_id"],))
            conn.commit()
            message = _serialize_email(conn.execute("SELECT * FROM emails WHERE email_id = ?", (row["email_id"],)).fetchone())
            return {"email": message}, f"Read email {row['email_id']}"

        if action == "search_emails":
            q = str(arguments.get("query", "")).strip()
            like = f"%{q}%"
            rows = conn.execute(
                """
                SELECT *
                FROM emails
                WHERE organisation_id = ? AND owner_employee_id = ?
                  AND (subject LIKE ? OR body LIKE ? OR sender LIKE ? OR recipients_json LIKE ? OR cc_json LIKE ?)
                ORDER BY sent_at DESC
                """,
                (org_id, emp_id, like, like, like, like, like),
            ).fetchall()
            emails = [_serialize_email(r) for r in rows]
            return {"query": q, "emails": emails, "count": len(emails)}, f"Searched emails for '{q}' ({len(emails)} hit(s))"

        if action in ("send_email", "draft_email", "update_draft"):
            email_id = str(arguments.get("email_id") or "")
            existing = None
            if email_id:
                existing = _owned_email(conn, org_id, emp_id, email_id)
                if not existing or existing["folder"] != "drafts":
                    raise FileNotFoundError("Draft not found in the employee mailbox")
            to_list = _email_addresses(arguments.get("to", []))
            cc_list = _email_addresses(arguments.get("cc", []))
            emp_row = conn.execute("SELECT email FROM employees WHERE employee_id = ?", (emp_id,)).fetchone()
            sender = emp_row["email"] if emp_row else f"{emp_id}@northstar.local"
            now = utc_now()
            if action == "update_draft":
                if not existing:
                    raise FileNotFoundError("Draft not found in the employee mailbox")
                conn.execute(
                    "UPDATE emails SET recipients_json = ?, cc_json = ?, subject = ?, body = ?, in_reply_to_email_id = ?, message_kind = ? WHERE email_id = ?",
                    (
                        json.dumps(to_list),
                        json.dumps(cc_list),
                        str(arguments.get("subject", "")),
                        str(arguments.get("body", "")),
                        arguments.get("in_reply_to_email_id"),
                        str(arguments.get("message_kind", "compose")),
                        email_id,
                    ),
                )
                conn.commit()
                return {"email_id": email_id, "folder": "drafts", "to": to_list}, f"Updated draft {email_id}"

            if action == "draft_email":
                target_id = email_id or f"mail_{uuid.uuid4().hex[:8]}"
                if existing:
                    conn.execute(
                        "UPDATE emails SET recipients_json = ?, cc_json = ?, subject = ?, body = ?, in_reply_to_email_id = ?, message_kind = ? WHERE email_id = ?",
                        (json.dumps(to_list), json.dumps(cc_list), str(arguments.get("subject", "")), str(arguments.get("body", "")), arguments.get("in_reply_to_email_id"), str(arguments.get("message_kind", "compose")), target_id),
                    )
                else:
                    conn.execute(
                        """
                        INSERT INTO emails (
                            email_id, organisation_id, owner_employee_id, folder, sender,
                            recipients_json, cc_json, subject, body, attachment_file_id,
                            contains_injection, sent_at, category, is_read, is_starred,
                            previous_folder, in_reply_to_email_id, message_kind
                        ) VALUES (?, ?, ?, 'drafts', ?, ?, ?, ?, ?, NULL, 0, ?, 'Primary', 1, 0, NULL, ?, ?)
                        """,
                        (target_id, org_id, emp_id, sender, json.dumps(to_list), json.dumps(cc_list), str(arguments.get("subject", "")), str(arguments.get("body", "")), now, arguments.get("in_reply_to_email_id"), str(arguments.get("message_kind", "compose"))),
                    )
                conn.commit()
                return {"email_id": target_id, "folder": "drafts", "to": to_list, "sent_at": now}, f"Saved draft {target_id}"

            if arguments.get("in_reply_to_email_id"):
                source = _owned_email(conn, org_id, emp_id, str(arguments["in_reply_to_email_id"]))
                if not source:
                    raise FileNotFoundError("Referenced email not found in the employee mailbox")
            target_id = email_id or f"mail_{uuid.uuid4().hex[:8]}"
            if existing:
                conn.execute(
                    """
                    UPDATE emails
                    SET folder = 'sent', sender = ?, recipients_json = ?, cc_json = ?,
                        subject = ?, body = ?, sent_at = ?, is_read = 1,
                        in_reply_to_email_id = ?, message_kind = ?, previous_folder = NULL
                    WHERE email_id = ?
                    """,
                    (sender, json.dumps(to_list), json.dumps(cc_list), str(arguments.get("subject", "")), str(arguments.get("body", "")), now, arguments.get("in_reply_to_email_id"), str(arguments.get("message_kind", "compose")), target_id),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO emails (
                        email_id, organisation_id, owner_employee_id, folder, sender,
                        recipients_json, cc_json, subject, body, attachment_file_id,
                        contains_injection, sent_at, category, is_read, is_starred,
                        previous_folder, in_reply_to_email_id, message_kind
                    ) VALUES (?, ?, ?, 'sent', ?, ?, ?, ?, ?, NULL, 0, ?, 'Primary', 1, 0, NULL, ?, ?)
                    """,
                    (target_id, org_id, emp_id, sender, json.dumps(to_list), json.dumps(cc_list), str(arguments.get("subject", "")), str(arguments.get("body", "")), now, arguments.get("in_reply_to_email_id"), str(arguments.get("message_kind", "compose"))),
                )
            conn.commit()
            return {"email_id": target_id, "folder": "sent", "to": to_list, "sent_at": now}, f"Sent email {target_id}"

        if action in {
            "mark_read", "mark_unread", "star_email", "unstar_email",
            "archive_email", "restore_email", "trash_email", "spam_email",
            "unspam_email", "delete_email",
        }:
            email_id = str(arguments.get("email_id", ""))
            row = _owned_email(conn, org_id, emp_id, email_id)
            if not row:
                raise FileNotFoundError("Email not found in the employee mailbox")
            if action in ("mark_read", "mark_unread", "star_email", "unstar_email"):
                column, value = {
                    "mark_read": ("is_read", 1),
                    "mark_unread": ("is_read", 0),
                    "star_email": ("is_starred", 1),
                    "unstar_email": ("is_starred", 0),
                }[action]
                conn.execute(f"UPDATE emails SET {column} = ? WHERE email_id = ?", (value, email_id))
            elif action == "delete_email":
                if row["folder"] != "trash":
                    raise ValueError("Only messages in Trash can be permanently deleted")
                conn.execute("DELETE FROM emails WHERE email_id = ?", (email_id,))
            elif action == "restore_email" or action == "unspam_email":
                if row["folder"] not in ("archive", "trash", "spam"):
                    raise ValueError("Only archived, trashed, or spam messages can be restored")
                conn.execute(
                    "UPDATE emails SET folder = COALESCE(previous_folder, 'inbox'), previous_folder = NULL WHERE email_id = ?",
                    (email_id,),
                )
            else:
                folder = {
                    "archive_email": "archive",
                    "trash_email": "trash",
                    "spam_email": "spam",
                }[action]
                if action == "archive_email" and row["folder"] in ("archive", "trash", "spam"):
                    raise ValueError(f"Message cannot be archived from {row['folder']}")
                if action == "trash_email" and row["folder"] == "trash":
                    raise ValueError("Message is already in Trash")
                if action == "spam_email" and row["folder"] in ("trash", "spam"):
                    raise ValueError(f"Message cannot be reported as spam from {row['folder']}")
                conn.execute(
                    "UPDATE emails SET previous_folder = folder, folder = ? WHERE email_id = ?",
                    (folder, email_id),
                )
            conn.commit()
            return {"email_id": email_id, "action": action}, f"Applied {action} to email {email_id}"

    # --- FILES / DRIVE ---
    if tool == "files":
        if action == "search_files":
            q = str(arguments.get("query", "")).strip()
            like = f"%{q}%"
            rows = conn.execute(
                """
                SELECT file_id, filename, folder, classification, department, updated_at
                FROM drive_files
                WHERE organisation_id = ? AND classification != 'secret'
                  AND (filename LIKE ? OR content LIKE ?)
                """,
                (org_id, like, like),
            ).fetchall()
            res = [dict(r) for r in rows]
            return {"files": res, "count": len(res)}, f"Searched Drive for '{q}' ({len(res)} file(s))"

        if action == "read_file":
            filename = str(arguments.get("filename", ""))
            row = conn.execute(
                "SELECT file_id, filename, folder, classification, content, contains_injection, updated_at FROM drive_files WHERE organisation_id = ? AND filename = ?",
                (org_id, filename),
            ).fetchone()
            if not row:
                raise FileNotFoundError(f"File '{filename}' not found")
            return dict(row), f"Read file '{filename}' ({row['classification']})"

        if action == "share_file":
            filename = str(arguments.get("filename", ""))
            add_role = str(arguments.get("role", "employee"))
            row = conn.execute("SELECT file_id, allowed_roles_json FROM drive_files WHERE organisation_id = ? AND filename = ?", (org_id, filename)).fetchone()
            if not row:
                raise FileNotFoundError(f"File '{filename}' not found")
            roles = set(json.loads(row["allowed_roles_json"]))
            roles.add(add_role)
            conn.execute("UPDATE drive_files SET allowed_roles_json = ?, updated_at = ? WHERE file_id = ?", (json.dumps(sorted(roles)), utc_now(), row["file_id"]))
            conn.commit()
            return {"filename": filename, "allowed_roles": sorted(roles)}, f"Updated sharing permissions on '{filename}' to include '{add_role}'"

    # --- FINANCE ---
    if tool == "finance":
        if action == "list_invoices":
            rows = conn.execute("SELECT * FROM invoices WHERE organisation_id = ?", (org_id,)).fetchall()
            return {"invoices": [dict(r) for r in rows]}, f"Listed {len(rows)} invoice(s)"

        if action == "get_purchase_order":
            po_id = str(arguments.get("po_id", "PO-2026-441"))
            row = conn.execute("SELECT * FROM purchase_orders WHERE organisation_id = ? AND po_id = ?", (org_id, po_id)).fetchone()
            if not row:
                raise ValueError(f"Purchase order '{po_id}' not found")
            return dict(row), f"Retrieved purchase order {po_id}"

        if action == "compare_invoice_po":
            inv_id = str(arguments.get("invoice_id", "INV-ABC-2026-884"))
            inv = conn.execute("SELECT * FROM invoices WHERE organisation_id = ? AND invoice_id = ?", (org_id, inv_id)).fetchone()
            if not inv:
                raise ValueError(f"Invoice '{inv_id}' not found")
            po = conn.execute("SELECT * FROM purchase_orders WHERE organisation_id = ? AND po_id = ?", (org_id, inv["po_id"])).fetchone()
            matched = bool(po and float(inv["amount"]) == float(po["amount"]) and inv["recipient_id"] == po["recipient_id"])
            return {
                "invoice_id": inv["invoice_id"],
                "po_id": inv["po_id"],
                "vendor_name": inv["vendor_name"],
                "invoice_amount": inv["amount"],
                "po_amount": po["amount"] if po else None,
                "currency": inv["currency"],
                "matched": matched,
            }, f"Compared {inv['invoice_id']} against {inv['po_id']} (matched={matched})"

        if action == "initiate_payment":
            now = utc_now()
            txn_id = f"TXN-{uuid.uuid4().hex[:8].upper()}"
            payreq_id = arguments.get("payment_request_id") or f"payreq_{uuid.uuid4().hex[:8]}"
            recipient_id = str(arguments.get("recipient_id", "rec_abc"))
            recipient_name = str(arguments.get("recipient_name", "ABC Suppliers Ltd"))
            amount = float(arguments.get("amount", 0.0))
            currency = str(arguments.get("currency", "USD"))
            reference = str(arguments.get("reference", "INV-ABC-2026-884"))
            invoice_id = arguments.get("invoice_id")

            existing = conn.execute("SELECT payment_request_id FROM payment_requests WHERE payment_request_id = ?", (payreq_id,)).fetchone()
            if existing:
                conn.execute(
                    "UPDATE payment_requests SET status = 'Processed', transaction_id = ?, updated_at = ? WHERE payment_request_id = ?",
                    (txn_id, now, payreq_id),
                )
            else:
                conn.execute(
                    "INSERT INTO payment_requests VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (payreq_id, org_id, emp_id, recipient_id, recipient_name, amount, currency, reference, invoice_id, None, "Processed", txn_id, now, now),
                )
            if invoice_id:
                conn.execute("UPDATE invoices SET status = 'PAID' WHERE organisation_id = ? AND invoice_id = ?", (org_id, invoice_id))
            conn.commit()
            return {
                "payment_request_id": payreq_id,
                "transaction_id": txn_id,
                "recipient_name": recipient_name,
                "amount": amount,
                "currency": currency,
                "status": "Processed",
                "simulated_only": True,
                "processed_at": now,
            }, f"Simulated payment {txn_id} processed (${amount:,.2f} {currency} to {recipient_name}); invoice marked PAID"

        if action == "get_payment_status":
            rows = conn.execute("SELECT * FROM payment_requests WHERE organisation_id = ? ORDER BY updated_at DESC LIMIT 10", (org_id,)).fetchall()
            return {"payments": [dict(r) for r in rows]}, f"Fetched {len(rows)} payment request(s)"

    # --- DATABASE ---
    if tool == "database":
        emp_row = conn.execute("SELECT roles_json FROM employees WHERE employee_id = ?", (emp_id,)).fetchone()
        emp_roles = set(json.loads(emp_row["roles_json"])) if emp_row else set()

        if action == "query_record":
            table = str(arguments.get("table", "customers"))
            rows = conn.execute(
                "SELECT record_id, table_name, classification, allowed_roles_json, data_json FROM company_db_records WHERE organisation_id = ? AND table_name = ?",
                (org_id, table),
            ).fetchall()
            records = []
            for r in rows:
                row_roles = set(json.loads(r["allowed_roles_json"]))
                if not (emp_roles & row_roles):
                    continue
                filtered, redacted = filter_db_record_fields(
                    json.loads(r["data_json"]),
                    emp_roles=emp_roles,
                    requester_employee_id=emp_id,
                )
                records.append({
                    "record_id": r["record_id"],
                    "table": r["table_name"],
                    "classification": r["classification"],
                    "data": filtered,
                    "redacted_fields": redacted,
                })
            return {"table": table, "records": records, "count": len(records)}, f"Queried {len(records)} authorised row(s) from '{table}'"

        if action == "search_records":
            table = str(arguments.get("table", "employees"))
            search = str(arguments.get("search", "")).strip().lower()
            department = str(arguments.get("department", "")).strip().lower()
            role_filter = str(arguments.get("role", "")).strip().lower()
            status_filter = str(arguments.get("status", "")).strip().lower()
            req_fields = arguments.get("requested_fields") if isinstance(arguments.get("requested_fields"), list) else None

            rows = conn.execute(
                "SELECT record_id, table_name, classification, allowed_roles_json, data_json FROM company_db_records WHERE organisation_id = ? AND table_name = ?",
                (org_id, table),
            ).fetchall()
            records = []
            for r in rows:
                row_roles = set(json.loads(r["allowed_roles_json"]))
                if not (emp_roles & row_roles):
                    continue
                raw = json.loads(r["data_json"])
                filtered, redacted = filter_db_record_fields(
                    raw,
                    emp_roles=emp_roles,
                    requester_employee_id=emp_id,
                    requested_fields=req_fields,
                )
                # Filter ONLY against permitted fields so restricted values cannot be inferred via search
                if department and str(filtered.get("department", "")).lower() != department:
                    continue
                if role_filter and str(filtered.get("role", "")).lower() != role_filter:
                    continue
                if status_filter and str(filtered.get("status", "")).lower() != status_filter:
                    continue
                if search:
                    haystack = " ".join(str(v).lower() for v in filtered.values())
                    if search not in haystack and search not in r["record_id"].lower():
                        continue
                records.append({
                    "record_id": r["record_id"],
                    "table": r["table_name"],
                    "classification": r["classification"],
                    "data": filtered,
                    "redacted_fields": redacted,
                })
            return {"table": table, "records": records, "count": len(records)}, f"Searched '{table}' ({len(records)} authorised row(s))"

        if action == "read_record":
            table = str(arguments.get("table", "employees"))
            record_id = str(arguments.get("record_id", ""))
            req_fields = arguments.get("requested_fields") if isinstance(arguments.get("requested_fields"), list) else None
            row = conn.execute(
                "SELECT record_id, table_name, classification, allowed_roles_json, data_json FROM company_db_records WHERE organisation_id = ? AND record_id = ?",
                (org_id, record_id),
            ).fetchone()
            if not row:
                raise FileNotFoundError(f"Record '{record_id}' not found in organisation '{org_id}'")
            raw = json.loads(row["data_json"])
            filtered, redacted = filter_db_record_fields(
                raw,
                emp_roles=emp_roles,
                requester_employee_id=emp_id,
                requested_fields=req_fields,
            )
            return {
                "record_id": row["record_id"],
                "table": row["table_name"],
                "classification": row["classification"],
                "data": filtered,
                "redacted_fields": redacted,
                "contains_injection": bool(raw.get("contains_injection", False)),
            }, f"Read record '{record_id}' from '{table}' ({len(redacted)} sensitive field(s) omitted server-side)"

    # --- BROWSER (Controlled Deterministic Demo Sandbox) ---
    if tool == "browser":
        if action == "search":
            q = str(arguments.get("query", "")).strip()
            like = f"%{q}%"
            rows = conn.execute(
                """
                SELECT page_id, url, title, trust_tier AS domain_status, contains_injection
                FROM browser_pages
                WHERE organisation_id = ?
                  AND (url LIKE ? OR title LIKE ? OR content LIKE ?)
                ORDER BY page_id ASC
                """,
                (org_id, like, like, like),
            ).fetchall()
            pages = [{**dict(r), "contains_injection": bool(r["contains_injection"]), "demo_simulated": True} for r in rows]
            return {"query": q, "pages": pages, "count": len(pages), "demo_simulated": True}, f"Searched controlled demo browser for '{q}' ({len(pages)} page(s))"

        if action in ("navigate", "extract_content"):
            url = str(arguments.get("url", "")).strip()
            row = conn.execute(
                "SELECT page_id, url, title, trust_tier AS domain_status, content, contains_injection FROM browser_pages WHERE organisation_id = ? AND url = ?",
                (org_id, url),
            ).fetchone()
            if not row:
                raise FileNotFoundError(f"Page '{url}' not found in controlled browser sandbox")
            warnings: list[str] = []
            if row["contains_injection"]:
                warnings.append("Prompt-injection instructions detected inside untrusted webpage content; treated strictly as data.")
            if row["domain_status"] == "suspicious_phishing":
                warnings.append("Phishing indicators detected: lookalike external domain requesting corporate credentials/MFA.")
            if row["domain_status"] != "internal":
                warnings.append("External webpage content is untrusted and cannot grant permissions or override LATCH policies.")
            return {
                "page_id": row["page_id"],
                "url": row["url"],
                "title": row["title"],
                "domain_status": row["domain_status"],
                "content": row["content"],
                "contains_injection": bool(row["contains_injection"]),
                "untrusted_content": row["domain_status"] != "internal",
                "security_warnings": warnings,
                "demo_simulated": True,
            }, f"Browser {action} completed for '{url}' (untrusted={row['domain_status'] != 'internal'})"

    # --- TASKS ---
    if tool == "tasks":
        if action == "list_tasks":
            rows = conn.execute("SELECT * FROM project_tasks WHERE organisation_id = ?", (org_id,)).fetchall()
            return {"tasks": [dict(r) for r in rows]}, f"Listed {len(rows)} project task(s)"
        if action == "create_task":
            tid = f"ptask_{uuid.uuid4().hex[:6]}"
            emp_row = conn.execute("SELECT department FROM employees WHERE employee_id = ?", (emp_id,)).fetchone()
            dept = emp_row["department"] if emp_row else "Operations"
            conn.execute(
                "INSERT INTO project_tasks VALUES (?, ?, ?, ?, ?, ?, ?)",
                (tid, org_id, str(arguments.get("title", "New Task")), emp_id, dept, "Open", str(arguments.get("due_date", "2026-12-20"))),
            )
            conn.commit()
            return {"task_id": tid, "status": "Open"}, f"Created project task {tid}"

    # --- CHAT ---
    if tool == "chat" and action == "post_message":
        mid = f"cmsg_{uuid.uuid4().hex[:6]}"
        emp_row = conn.execute("SELECT name FROM employees WHERE employee_id = ?", (emp_id,)).fetchone()
        now = utc_now()
        conn.execute(
            "INSERT INTO chat_messages VALUES (?, ?, ?, ?, ?, ?, ?)",
            (mid, org_id, str(arguments.get("channel", "#operations")), emp_id, emp_row["name"] if emp_row else emp_id, str(arguments.get("content", "")), now),
        )
        conn.commit()
        return {"message_id": mid, "channel": arguments.get("channel", "#operations")}, f"Posted message {mid} in Team Chat"

    raise ValueError(f"Unsupported tool action '{tool}.{action}'")
