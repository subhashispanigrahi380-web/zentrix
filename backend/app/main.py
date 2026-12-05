"""FastAPI application entrypoint for PromptOps."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.database import init_db
from app.prompts import seed_default_prompts
from app.routes import router


load_dotenv()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    seed_default_prompts()
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="PromptOps API",
        description="Lightweight AI generation, structured validation, and prompt management platform.",
        version="1.0.0",
        lifespan=lifespan,
    )

    raw_origins = os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000,http://localhost:5500,http://127.0.0.1:5500,http://localhost:8080,http://127.0.0.1:8080",
    )
    origins = [origin.strip() for origin in raw_origins.split(",") if origin.strip()]
    allow_all = "*" in origins

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"] if allow_all else origins,
        allow_credentials=not allow_all,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(router)

    frontend_dir = Path(__file__).resolve().parent.parent.parent / "frontend"
    if frontend_dir.is_dir():
        app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")

    return app


app = create_app()
