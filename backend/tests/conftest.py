"""Shared pytest fixtures for PromptOps backend tests."""

from __future__ import annotations

import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.database import init_db
from app.main import create_app
from app.prompts import seed_default_prompts
from app.services import response_cache


@pytest.fixture()
def test_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> str:
    db_file = str(tmp_path / "test_promptops.db")
    monkeypatch.setenv("DATABASE_PATH", db_file)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    response_cache.clear()
    init_db(db_file)
    seed_default_prompts(db_file)
    return db_file


@pytest.fixture()
def client(test_db: str) -> TestClient:
    app = create_app()
    with TestClient(app) as test_client:
        yield test_client
