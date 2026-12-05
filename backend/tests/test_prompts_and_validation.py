"""Unit tests for prompt versioning, variables, TTL cache, and JSON repair."""

from __future__ import annotations

import time

from app.prompts import (
    create_prompt,
    create_prompt_version,
    extract_variables,
    get_prompt,
    render_template,
)
from app.schemas import GenerateRequest, PromptCreate, PromptVersionCreate
from app.services import TTLCache, generate_structured


def test_prompt_version_history_and_variable_rendering(test_db: str) -> None:
    created = create_prompt(
        PromptCreate(
            name="Release Notes Formatter",
            description="Formats changelog items",
            task_type="summary",
            template="Write notes for {{audience}} in {{tone}} tone.\n\nUser Instructions: {{instructions}}",
            change_note="Initial draft",
        ),
        db_path=test_db,
    )
    assert created.latest_version == 1
    assert created.variables == ["audience", "tone"]

    updated = create_prompt_version(
        created.id,
        PromptVersionCreate(
            template="Audience: {{audience}}. Channel: {{channel}}.\n\nUser Instructions: {{instructions}}",
            change_note="Replaced tone with channel variable",
        ),
        db_path=test_db,
    )
    assert updated is not None
    assert updated.latest_version == 2
    assert len(updated.versions) == 2
    assert updated.versions[0].version == 2
    assert updated.versions[1].version == 1
    assert extract_variables(updated.template) == ["audience", "channel"]

    fetched = get_prompt(created.id, db_path=test_db)
    assert fetched is not None
    rendered = render_template(
        fetched.template,
        "Shipped caching and retries",
        {"audience": "developers", "channel": "Slack"},
    )
    assert "developers" in rendered
    assert "Slack" in rendered
    assert "Shipped caching and retries" in rendered


def test_automatic_json_repair_and_unrepairable_failure(test_db: str) -> None:
    repaired_res = generate_structured(
        GenerateRequest(
            instructions="Summarize the onboarding improvements",
            task_type="summary",
            model="mock-broken",
            use_cache=False,
        ),
        db_path=test_db,
    )
    assert repaired_res.validation_status == "repaired"
    assert repaired_res.repaired is True
    assert repaired_res.output is not None
    assert repaired_res.validation_error is None

    failed_res = generate_structured(
        GenerateRequest(
            instructions="Summarize the onboarding improvements",
            task_type="summary",
            model="mock-unrepairable",
            use_cache=False,
        ),
        db_path=test_db,
    )
    assert failed_res.validation_status == "failed"
    assert failed_res.output is None
    assert failed_res.validation_error is not None
    assert "Repair failed" in failed_res.validation_error


def test_ttl_cache_hits_misses_and_expiration(test_db: str) -> None:
    local_cache = TTLCache(default_ttl_seconds=1)
    req = GenerateRequest(
        instructions="Draft an email confirming tomorrow's design review.",
        task_type="email_draft",
        model="mock-fast",
        use_cache=True,
    )

    first = generate_structured(req, db_path=test_db, cache=local_cache)
    assert first.cache_hit is False
    assert first.estimated_cost > 0

    second = generate_structured(req, db_path=test_db, cache=local_cache)
    assert second.cache_hit is True
    assert second.estimated_cost == 0.0
    assert local_cache.stats()["hits"] == 1
    assert local_cache.stats()["misses"] == 1

    # Force expiration
    for key in list(local_cache._store.keys()):
        _, val = local_cache._store[key]
        local_cache._store[key] = (time.monotonic() - 1.0, val)

    third = generate_structured(req, db_path=test_db, cache=local_cache)
    assert third.cache_hit is False
