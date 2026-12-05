"""Vercel serverless entrypoint exposing the FastAPI application."""

from __future__ import annotations

import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

if os.getenv("VERCEL") and not os.getenv("DATABASE_PATH"):
    os.environ["DATABASE_PATH"] = "/tmp/promptops.db"

from app.database import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.prompts import seed_default_prompts  # noqa: E402

init_db()
seed_default_prompts()
