"""Database connection, schema initialization, and SQLite/PostgreSQL compatibility layer."""

from __future__ import annotations

import os
import re
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator


class DuplicateKeyError(Exception):
    """Raised when a unique constraint is violated on SQLite or PostgreSQL."""


def get_database_url(db_path: str | None = None) -> str:
    """Return PostgreSQL connection URL if configured and no explicit SQLite db_path is passed."""
    if db_path is not None:
        return ""
    for key in (
        "DATABASE_URL",
        "POSTGRES_URL",
        "POSTGRES_URL_NON_POOLING",
        "DATABASE_URL_UNPOOLED",
        "NEON_DATABASE_URL",
    ):
        val = os.getenv(key, "").strip()
        if val.startswith("postgres://") or val.startswith("postgresql://"):
            return val
    for key, val in os.environ.items():
        if key.endswith(("_DATABASE_URL", "_POSTGRES_URL")):
            clean = val.strip()
            if clean.startswith("postgres://") or clean.startswith("postgresql://"):
                return clean
    return ""


def is_postgres_enabled(db_path: str | None = None) -> bool:
    """Return True when PostgreSQL persistence is active."""
    url = get_database_url(db_path)
    return url.startswith("postgres://") or url.startswith("postgresql://")


def get_storage_backend(db_path: str | None = None) -> str:
    """Return active storage backend name ('postgres' or 'sqlite')."""
    return "postgres" if is_postgres_enabled(db_path) else "sqlite"


def get_db_path() -> str:
    """Return the configured SQLite database file path."""
    configured = os.getenv("DATABASE_PATH")
    if configured:
        return configured
    if os.getenv("VERCEL"):
        return "/tmp/promptops.db"
    return "./promptops.db"


class _CursorWrapper:
    """Normalizes lastrowid and fetch methods across sqlite3 and psycopg."""

    def __init__(self, cursor: Any, lastrowid: int | None = None) -> None:
        self._cursor = cursor
        self.lastrowid = lastrowid if lastrowid is not None else getattr(cursor, "lastrowid", None)

    def fetchone(self) -> Any:
        return self._cursor.fetchone()

    def fetchall(self) -> list[Any]:
        return self._cursor.fetchall()


class _PostgresConnectionWrapper:
    """Thin adapter translating SQLite '?' placeholders and datetime('now') to PostgreSQL."""

    def __init__(self, conn: Any) -> None:
        self._conn = conn

    @staticmethod
    def _translate_sql(sql: str) -> tuple[str, bool]:
        translated = sql.replace("datetime('now')", "CURRENT_TIMESTAMP")
        translated = translated.replace("?", "%s")
        is_insert = bool(re.match(r"^\s*INSERT\s+INTO\s+", translated, re.IGNORECASE))
        has_returning = bool(re.search(r"\bRETURNING\b", translated, re.IGNORECASE))
        needs_returning_id = (
            is_insert
            and not has_returning
            and "cache_entries" not in translated.lower()
        )
        if needs_returning_id:
            translated = translated.rstrip().rstrip(";") + " RETURNING id"
        return translated, needs_returning_id

    def execute(self, sql: str, params: tuple[Any, ...] | list[Any] = ()) -> _CursorWrapper:
        translated, needs_returning_id = self._translate_sql(sql)
        cursor = self._conn.execute(translated, params)
        lastrowid = None
        if needs_returning_id:
            row = cursor.fetchone()
            if row is not None:
                lastrowid = row["id"]
        return _CursorWrapper(cursor, lastrowid=lastrowid)


@contextmanager
def get_connection(db_path: str | None = None) -> Iterator[Any]:
    """Yield a SQLite or PostgreSQL connection with dict-like row access."""
    pg_url = get_database_url(db_path)
    if pg_url.startswith("postgres://") or pg_url.startswith("postgresql://"):
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(pg_url, row_factory=dict_row)
        wrapper = _PostgresConnectionWrapper(conn)
        try:
            yield wrapper
            conn.commit()
        except psycopg.IntegrityError as exc:
            conn.rollback()
            raise DuplicateKeyError(str(exc)) from exc
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
        return

    target = db_path or get_db_path()
    if target != ":memory:":
        Path(target).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(target, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    try:
        yield conn
        conn.commit()
    except sqlite3.IntegrityError as exc:
        conn.rollback()
        raise DuplicateKeyError(str(exc)) from exc
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db(db_path: str | None = None) -> None:
    """Create application tables if they do not exist."""
    if is_postgres_enabled(db_path):
        statements = [
            """
            CREATE TABLE IF NOT EXISTS prompts (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                task_type TEXT NOT NULL DEFAULT 'summary',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS prompt_versions (
                id SERIAL PRIMARY KEY,
                prompt_id INTEGER NOT NULL REFERENCES prompts(id) ON DELETE CASCADE,
                version INTEGER NOT NULL,
                template TEXT NOT NULL,
                variables_json TEXT NOT NULL DEFAULT '[]',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                change_note TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(prompt_id, version)
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS generations (
                id SERIAL PRIMARY KEY,
                prompt_id INTEGER REFERENCES prompts(id) ON DELETE SET NULL,
                prompt_version_id INTEGER REFERENCES prompt_versions(id) ON DELETE SET NULL,
                prompt_name TEXT NOT NULL DEFAULT 'Direct Prompt',
                prompt_version INTEGER,
                task_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                routing_reason TEXT NOT NULL DEFAULT '',
                instructions TEXT NOT NULL,
                rendered_prompt TEXT NOT NULL,
                raw_output TEXT NOT NULL DEFAULT '',
                output_json TEXT,
                validation_status TEXT NOT NULL,
                validation_error TEXT,
                repaired INTEGER NOT NULL DEFAULT 0,
                retry_count INTEGER NOT NULL DEFAULT 0,
                fallback_used INTEGER NOT NULL DEFAULT 0,
                cache_hit INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0.0,
                estimated_cost DOUBLE PRECISION NOT NULL DEFAULT 0.0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS experiments (
                id SERIAL PRIMARY KEY,
                task_type TEXT NOT NULL,
                model TEXT NOT NULL,
                instructions TEXT NOT NULL,
                version_a_id INTEGER NOT NULL,
                version_b_id INTEGER NOT NULL,
                result_a_json TEXT NOT NULL,
                result_b_json TEXT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS regression_runs (
                id SERIAL PRIMARY KEY,
                prompt_version_id INTEGER NOT NULL,
                prompt_name TEXT NOT NULL,
                prompt_version INTEGER NOT NULL,
                model TEXT NOT NULL,
                total_cases INTEGER NOT NULL,
                passed_cases INTEGER NOT NULL,
                pass_rate DOUBLE PRECISION NOT NULL,
                avg_latency_ms DOUBLE PRECISION NOT NULL,
                total_cost DOUBLE PRECISION NOT NULL,
                results_json TEXT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS cache_entries (
                cache_key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                expires_at DOUBLE PRECISION NOT NULL
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS benchmark_runs (
                id SERIAL PRIMARY KEY,
                name TEXT NOT NULL,
                mode TEXT NOT NULL,
                provider_mode TEXT NOT NULL,
                requested_requests INTEGER NOT NULL,
                non_routed_model TEXT NOT NULL,
                use_cache INTEGER NOT NULL DEFAULT 0,
                routed_summary_json TEXT,
                non_routed_summary_json TEXT,
                comparison_json TEXT,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS benchmark_results (
                id SERIAL PRIMARY KEY,
                benchmark_run_id INTEGER NOT NULL REFERENCES benchmark_runs(id) ON DELETE CASCADE,
                request_index INTEGER NOT NULL,
                routing_enabled INTEGER NOT NULL,
                case_id TEXT NOT NULL,
                task_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                is_mock_measurement INTEGER NOT NULL DEFAULT 1,
                validation_status TEXT NOT NULL,
                validation_error TEXT,
                repaired INTEGER NOT NULL DEFAULT 0,
                retry_count INTEGER NOT NULL DEFAULT 0,
                fallback_used INTEGER NOT NULL DEFAULT 0,
                cache_hit INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0.0,
                estimated_cost DOUBLE PRECISION NOT NULL DEFAULT 0.0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """,
        ]
        with get_connection(db_path) as conn:
            for stmt in statements:
                conn.execute(stmt)
        return

    with get_connection(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS prompts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL DEFAULT '',
                task_type TEXT NOT NULL DEFAULT 'summary',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                updated_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS prompt_versions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                prompt_id INTEGER NOT NULL,
                version INTEGER NOT NULL,
                template TEXT NOT NULL,
                variables_json TEXT NOT NULL DEFAULT '[]',
                metadata_json TEXT NOT NULL DEFAULT '{}',
                change_note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                UNIQUE(prompt_id, version),
                FOREIGN KEY (prompt_id) REFERENCES prompts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS generations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                prompt_id INTEGER,
                prompt_version_id INTEGER,
                prompt_name TEXT NOT NULL DEFAULT 'Direct Prompt',
                prompt_version INTEGER,
                task_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                routing_reason TEXT NOT NULL DEFAULT '',
                instructions TEXT NOT NULL,
                rendered_prompt TEXT NOT NULL,
                raw_output TEXT NOT NULL DEFAULT '',
                output_json TEXT,
                validation_status TEXT NOT NULL,
                validation_error TEXT,
                repaired INTEGER NOT NULL DEFAULT 0,
                retry_count INTEGER NOT NULL DEFAULT 0,
                fallback_used INTEGER NOT NULL DEFAULT 0,
                cache_hit INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms REAL NOT NULL DEFAULT 0.0,
                estimated_cost REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (prompt_id) REFERENCES prompts(id) ON DELETE SET NULL,
                FOREIGN KEY (prompt_version_id) REFERENCES prompt_versions(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS experiments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_type TEXT NOT NULL,
                model TEXT NOT NULL,
                instructions TEXT NOT NULL,
                version_a_id INTEGER NOT NULL,
                version_b_id INTEGER NOT NULL,
                result_a_json TEXT NOT NULL,
                result_b_json TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS regression_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                prompt_version_id INTEGER NOT NULL,
                prompt_name TEXT NOT NULL,
                prompt_version INTEGER NOT NULL,
                model TEXT NOT NULL,
                total_cases INTEGER NOT NULL,
                passed_cases INTEGER NOT NULL,
                pass_rate REAL NOT NULL,
                avg_latency_ms REAL NOT NULL,
                total_cost REAL NOT NULL,
                results_json TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS cache_entries (
                cache_key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                expires_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS benchmark_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                mode TEXT NOT NULL,
                provider_mode TEXT NOT NULL,
                requested_requests INTEGER NOT NULL,
                non_routed_model TEXT NOT NULL,
                use_cache INTEGER NOT NULL DEFAULT 0,
                routed_summary_json TEXT,
                non_routed_summary_json TEXT,
                comparison_json TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );

            CREATE TABLE IF NOT EXISTS benchmark_results (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                benchmark_run_id INTEGER NOT NULL,
                request_index INTEGER NOT NULL,
                routing_enabled INTEGER NOT NULL,
                case_id TEXT NOT NULL,
                task_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                is_mock_measurement INTEGER NOT NULL DEFAULT 1,
                validation_status TEXT NOT NULL,
                validation_error TEXT,
                repaired INTEGER NOT NULL DEFAULT 0,
                retry_count INTEGER NOT NULL DEFAULT 0,
                fallback_used INTEGER NOT NULL DEFAULT 0,
                cache_hit INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms REAL NOT NULL DEFAULT 0.0,
                estimated_cost REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (benchmark_run_id) REFERENCES benchmark_runs(id) ON DELETE CASCADE
            );
            """
        )
