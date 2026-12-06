"""Prompt registry and version management backed by SQLite."""

from __future__ import annotations

import json
import re
from typing import Any

from app.database import get_connection
from app.schemas import (
    PromptCreate,
    PromptResponse,
    PromptUpdate,
    PromptVersionCreate,
    PromptVersionResponse,
)


VARIABLE_PATTERN = re.compile(r"\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}")


def extract_variables(template: str) -> list[str]:
    """Extract unique {{variable}} names in order of appearance (excluding {{instructions}})."""
    seen: set[str] = set()
    ordered: list[str] = []
    for match in VARIABLE_PATTERN.findall(template):
        if match != "instructions" and match not in seen:
            seen.add(match)
            ordered.append(match)
    return ordered


def render_template(template: str, instructions: str, variables: dict[str, str] | None = None) -> str:
    """Substitute {{variables}} and {{instructions}} into a prompt template safely."""
    values = {"instructions": instructions, **(variables or {})}

    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in values and values[key] != "":
            return str(values[key])
        return f"[{key}]"

    rendered = VARIABLE_PATTERN.sub(_replace, template)
    if "{{instructions}}" not in template and instructions not in rendered:
        rendered = f"{rendered}\n\nUser Instructions: {instructions}"
    return rendered


def _format_ts(value: Any) -> str:
    if hasattr(value, "strftime"):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    return str(value)


def _row_to_version(row: Any) -> PromptVersionResponse:
    return PromptVersionResponse(
        id=row["id"],
        prompt_id=row["prompt_id"],
        version=row["version"],
        template=row["template"],
        variables=json.loads(row["variables_json"]),
        metadata=json.loads(row["metadata_json"]),
        change_note=row["change_note"],
        created_at=_format_ts(row["created_at"]),
    )


def _merge_variables(explicit_vars: list[str], template: str) -> list[str]:
    merged: list[str] = []
    for var in [*explicit_vars, *extract_variables(template)]:
        clean = var.strip()
        if clean and clean != "instructions" and clean not in merged:
            merged.append(clean)
    return merged


def list_prompts(db_path: str | None = None) -> list[PromptResponse]:
    """List all prompts along with their latest version and version history."""
    with get_connection(db_path) as conn:
        prompt_rows = conn.execute(
            "SELECT * FROM prompts ORDER BY updated_at DESC, id DESC"
        ).fetchall()
        results: list[PromptResponse] = []
        for p in prompt_rows:
            ver_rows = conn.execute(
                "SELECT * FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC",
                (p["id"],),
            ).fetchall()
            if not ver_rows:
                continue
            versions = [_row_to_version(v) for v in ver_rows]
            latest = versions[0]
            results.append(
                PromptResponse(
                    id=p["id"],
                    name=p["name"],
                    description=p["description"],
                    task_type=p["task_type"],
                    metadata=json.loads(p["metadata_json"]),
                    latest_version=latest.version,
                    latest_version_id=latest.id,
                    variables=latest.variables,
                    template=latest.template,
                    created_at=_format_ts(p["created_at"]),
                    updated_at=_format_ts(p["updated_at"]),
                    versions=versions,
                )
            )
        return results


def get_prompt(prompt_id: int, db_path: str | None = None) -> PromptResponse | None:
    """Fetch a single prompt and its complete version history."""
    with get_connection(db_path) as conn:
        p = conn.execute("SELECT * FROM prompts WHERE id = ?", (prompt_id,)).fetchone()
        if p is None:
            return None
        ver_rows = conn.execute(
            "SELECT * FROM prompt_versions WHERE prompt_id = ? ORDER BY version DESC",
            (prompt_id,),
        ).fetchall()
        versions = [_row_to_version(v) for v in ver_rows]
        latest = versions[0]
        return PromptResponse(
            id=p["id"],
            name=p["name"],
            description=p["description"],
            task_type=p["task_type"],
            metadata=json.loads(p["metadata_json"]),
            latest_version=latest.version,
            latest_version_id=latest.id,
            variables=latest.variables,
            template=latest.template,
            created_at=_format_ts(p["created_at"]),
            updated_at=_format_ts(p["updated_at"]),
            versions=versions,
        )


def get_prompt_version(version_id: int, db_path: str | None = None) -> dict[str, Any] | None:
    """Fetch a prompt version joined with its parent prompt metadata."""
    with get_connection(db_path) as conn:
        row = conn.execute(
            """
            SELECT pv.*, p.name AS prompt_name, p.task_type AS prompt_task_type
            FROM prompt_versions pv
            JOIN prompts p ON p.id = pv.prompt_id
            WHERE pv.id = ?
            """,
            (version_id,),
        ).fetchone()
        if row is None:
            return None
        return {
            "id": row["id"],
            "prompt_id": row["prompt_id"],
            "prompt_name": row["prompt_name"],
            "task_type": row["prompt_task_type"],
            "version": row["version"],
            "template": row["template"],
            "variables": json.loads(row["variables_json"]),
            "metadata": json.loads(row["metadata_json"]),
            "change_note": row["change_note"],
            "created_at": _format_ts(row["created_at"]),
        }


def create_prompt(payload: PromptCreate, db_path: str | None = None) -> PromptResponse:
    """Create a new prompt and its initial version (v1)."""
    variables = _merge_variables(payload.variables, payload.template)
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO prompts (name, description, task_type, metadata_json)
            VALUES (?, ?, ?, ?)
            """,
            (
                payload.name.strip(),
                payload.description.strip(),
                payload.task_type,
                json.dumps(payload.metadata),
            ),
        )
        prompt_id = cursor.lastrowid
        conn.execute(
            """
            INSERT INTO prompt_versions (
                prompt_id, version, template, variables_json, metadata_json, change_note
            )
            VALUES (?, 1, ?, ?, ?, ?)
            """,
            (
                prompt_id,
                payload.template,
                json.dumps(variables),
                json.dumps(payload.metadata),
                payload.change_note.strip() or "Initial version",
            ),
        )
    created = get_prompt(int(prompt_id), db_path=db_path)
    assert created is not None
    return created


def update_prompt(
    prompt_id: int, payload: PromptUpdate, db_path: str | None = None
) -> PromptResponse | None:
    """Update top-level prompt metadata (name, description, task_type, metadata)."""
    with get_connection(db_path) as conn:
        existing = conn.execute("SELECT * FROM prompts WHERE id = ?", (prompt_id,)).fetchone()
        if existing is None:
            return None
        conn.execute(
            """
            UPDATE prompts
            SET name = ?, description = ?, task_type = ?, metadata_json = ?, updated_at = datetime('now')
            WHERE id = ?
            """,
            (
                payload.name.strip() if payload.name is not None else existing["name"],
                payload.description.strip()
                if payload.description is not None
                else existing["description"],
                payload.task_type if payload.task_type is not None else existing["task_type"],
                json.dumps(payload.metadata)
                if payload.metadata is not None
                else existing["metadata_json"],
                prompt_id,
            ),
        )
    return get_prompt(prompt_id, db_path=db_path)


def create_prompt_version(
    prompt_id: int, payload: PromptVersionCreate, db_path: str | None = None
) -> PromptResponse | None:
    """Create a new versioned snapshot for an existing prompt."""
    variables = _merge_variables(payload.variables, payload.template)
    with get_connection(db_path) as conn:
        existing = conn.execute("SELECT id FROM prompts WHERE id = ?", (prompt_id,)).fetchone()
        if existing is None:
            return None
        row = conn.execute(
            "SELECT COALESCE(MAX(version), 0) AS max_ver FROM prompt_versions WHERE prompt_id = ?",
            (prompt_id,),
        ).fetchone()
        next_version = int(row["max_ver"]) + 1
        conn.execute(
            """
            INSERT INTO prompt_versions (
                prompt_id, version, template, variables_json, metadata_json, change_note
            )
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                prompt_id,
                next_version,
                payload.template,
                json.dumps(variables),
                json.dumps(payload.metadata),
                payload.change_note.strip(),
            ),
        )
        conn.execute(
            "UPDATE prompts SET updated_at = datetime('now') WHERE id = ?",
            (prompt_id,),
        )
    return get_prompt(prompt_id, db_path=db_path)


def seed_default_prompts(db_path: str | None = None) -> None:
    """Seed realistic starter prompts and multiple versions if the registry is empty."""
    with get_connection(db_path) as conn:
        count = conn.execute("SELECT COUNT(*) AS cnt FROM prompts").fetchone()["cnt"]
        if count > 0:
            return

    event_prompt = create_prompt(
        PromptCreate(
            name="Event Brief Converter",
            description="Turns messy event notes into a schedule, task list, and announcement.",
            task_type="event_plan",
            template=(
                "You are an operations coordinator for {{audience}}.\n"
                "Convert the event brief below into a structured plan with a realistic schedule, "
                "prioritized tasks, and a crisp announcement in a {{tone}} tone.\n\n"
                "User Instructions: {{instructions}}"
            ),
            variables=["audience", "tone"],
            metadata={"owner": "platform-team", "tier": "production"},
            change_note="Initial structured event plan prompt",
        ),
        db_path=db_path,
    )
    create_prompt_version(
        event_prompt.id,
        PromptVersionCreate(
            template=(
                "Role: Senior Event Producer targeting {{audience}}.\n"
                "Tone: {{tone}}.\n"
                "Transform the raw notes into: (1) concise summary, (2) chronological schedule "
                "with realistic time blocks, (3) owner-assigned tasks with priorities, and "
                "(4) a ready-to-send announcement.\n\n"
                "User Instructions: {{instructions}}"
            ),
            variables=["audience", "tone"],
            metadata={"owner": "platform-team", "tier": "production", "focus": "clarity"},
            change_note="v2: Added explicit section guidance and owner priority clarity",
        ),
        db_path=db_path,
    )

    summary_prompt = create_prompt(
        PromptCreate(
            name="Executive Brief Summarizer",
            description="Distills raw updates or meeting notes into key points and action items.",
            task_type="summary",
            template=(
                "Summarize the following update for {{audience}} using a {{tone}} style.\n"
                "Focus on measurable outcomes, blockers, and concrete next steps.\n\n"
                "User Instructions: {{instructions}}"
            ),
            variables=["audience", "tone"],
            metadata={"owner": "core-ai", "tier": "production"},
            change_note="Initial executive summary template",
        ),
        db_path=db_path,
    )
    create_prompt_version(
        summary_prompt.id,
        PromptVersionCreate(
            template=(
                "You are an engineering chief of staff writing for {{audience}} ({{tone}} tone).\n"
                "Produce a punchy headline, 2-4 factual key points, and owner-ready action items.\n\n"
                "User Instructions: {{instructions}}"
            ),
            variables=["audience", "tone"],
            metadata={"owner": "core-ai", "tier": "experiment"},
            change_note="v2: Tightened headline and action-item specificity",
        ),
        db_path=db_path,
    )

    create_prompt(
        PromptCreate(
            name="Feature Task Decomposer",
            description="Breaks feature specs into prioritized engineering tasks and risks.",
            task_type="task_breakdown",
            template=(
                "Break down the requested deliverable for a {{team_size}} engineering team.\n"
                "Include clear task titles, realistic time estimates, priorities, and key risks.\n\n"
                "User Instructions: {{instructions}}"
            ),
            variables=["team_size"],
            metadata={"owner": "eng-ops", "tier": "production"},
            change_note="Initial task decomposition prompt",
        ),
        db_path=db_path,
    )
