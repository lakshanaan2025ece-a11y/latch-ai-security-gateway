"""Safe, repeatable SQLite -> Supabase PostgreSQL migration utility.

Features:
- Applies versioned SQL migrations (`001_supabase_schema.sql`) idempotently.
- Migrates all tables in foreign-key-safe order using `ON CONFLICT DO NOTHING`.
- Verifies migrated record counts for every table against SQLite source.
- Never deletes or mutates the source SQLite database.

Usage:
  cd backend
  python -m app.migrations.migrate_sqlite_to_supabase --dry-run
  python -m app.migrations.migrate_sqlite_to_supabase
"""

from __future__ import annotations

import argparse
import sqlite3
import sys
from pathlib import Path
from typing import Any

from app.core.config import get_settings_config
from app.models.db import DB_PATH, get_connection

MIGRATION_SQL_PATH = Path(__file__).resolve().parent / "001_supabase_schema.sql"

# Strict FK-ordered table list for safe repeatable migration
ORDERED_TABLES: tuple[str, ...] = (
    "organisations",
    "employees",
    "sessions",
    "delegations",
    "agents",
    "emails",
    "drive_files",
    "invoices",
    "purchase_orders",
    "payments",
    "company_db_records",
    "tasks",
    "chat_messages",
    "calendar_events",
    "kb_articles",
    "browser_pages",
    "dev_repos",
    "agent_runs",
    "approval_requests",
    "security_events",
    "audit_events",
    "user_preferences",
    "agent_preferences",
    "tool_execution_receipts",
    "ai_runtime_settings",
    "gemini_usage_records",
)

BOOL_COLUMNS = {
    "is_reviewer",
    "active",
    "contains_injection",
    "is_read",
    "is_starred",
    "executed",
    "notifications_enabled",
    "require_confirmation_hints",
    "kill_switch_enabled",
}


def inspect_sqlite_counts(sqlite_path: Path = DB_PATH) -> dict[str, int]:
    """Return row counts per table from the source SQLite database."""
    conn = get_connection(sqlite_path)
    try:
        existing = {
            r[0]
            for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        counts: dict[str, int] = {}
        for table in ORDERED_TABLES:
            if table in existing:
                counts[table] = int(conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])
            else:
                counts[table] = 0
        return counts
    finally:
        conn.close()


def _convert_row_values(columns: list[str], row: sqlite3.Row) -> list[Any]:
    converted: list[Any] = []
    for col in columns:
        val = row[col]
        if col in BOOL_COLUMNS and val is not None:
            converted.append(bool(val))
        else:
            converted.append(val)
    return converted


def migrate_sqlite_to_postgres(
    *,
    sqlite_path: Path = DB_PATH,
    postgres_url: str | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Migrate SQLite data into Supabase PostgreSQL safely and verify counts."""
    source_counts = inspect_sqlite_counts(sqlite_path)
    if dry_run:
        return {
            "mode": "dry_run",
            "sqlite_path": str(sqlite_path),
            "migration_sql": str(MIGRATION_SQL_PATH),
            "source_counts": source_counts,
            "verified": True,
        }

    cfg = get_settings_config()
    target_url = postgres_url or cfg.supabase_db_url
    if not target_url:
        raise RuntimeError(
            "SUPABASE_DB_URL is not configured. Set SUPABASE_DB_URL in backend/.env before migrating."
        )

    try:
        import psycopg  # type: ignore[import-not-found]
    except ImportError as exc:
        raise RuntimeError(
            "psycopg is required for live PostgreSQL migration. Install with: pip install 'psycopg[binary]>=3.2'"
        ) from exc

    ddl = MIGRATION_SQL_PATH.read_text(encoding="utf-8")
    src = get_connection(sqlite_path)
    try:
        existing_src = {
            r[0]
            for r in src.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        with psycopg.connect(target_url) as pg_conn:
            with pg_conn.cursor() as cur:
                cur.execute(ddl)
                for table in ORDERED_TABLES:
                    if table not in existing_src:
                        continue
                    rows = src.execute(f"SELECT * FROM {table}").fetchall()
                    if not rows:
                        continue
                    columns = list(rows[0].keys())
                    col_sql = ", ".join(columns)
                    placeholders = ", ".join(["%s"] * len(columns))
                    insert_sql = f"INSERT INTO {table} ({col_sql}) VALUES ({placeholders}) ON CONFLICT DO NOTHING"
                    for row in rows:
                        cur.execute(insert_sql, _convert_row_values(columns, row))

                target_counts: dict[str, int] = {}
                for table in ORDERED_TABLES:
                    cur.execute(f"SELECT COUNT(*) FROM {table}")
                    target_counts[table] = int(cur.fetchone()[0])
            pg_conn.commit()

        mismatches = {
            t: {"source": source_counts[t], "target": target_counts[t]}
            for t in ORDERED_TABLES
            if target_counts[t] < source_counts[t]
        }
        return {
            "mode": "live",
            "source_counts": source_counts,
            "target_counts": target_counts,
            "mismatches": mismatches,
            "verified": len(mismatches) == 0,
        }
    finally:
        src.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Migrate LATCH SQLite database to Supabase PostgreSQL.")
    parser.add_argument("--dry-run", action="store_true", help="Inspect SQLite source counts without connecting to Postgres.")
    args = parser.parse_args()
    result = migrate_sqlite_to_postgres(dry_run=args.dry_run)
    print(result)
    return 0 if result["verified"] else 1


if __name__ == "__main__":
    sys.exit(main())
