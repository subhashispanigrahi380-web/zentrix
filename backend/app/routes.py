"""FastAPI API routes for PromptOps."""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.database import DuplicateKeyError, get_storage_backend

from app.prompts import (
    create_prompt,
    create_prompt_version,
    get_prompt,
    get_prompt_version,
    list_prompts,
    render_template,
    update_prompt,
)
from app.providers import GeminiProvider, MockProvider, ProviderError
from app.schemas import (
    BenchmarkAggregatedMetrics,
    BenchmarkCompareResponse,
    BenchmarkRunResponse,
    BenchmarkStartRequest,
    DashboardStatsResponse,
    ExperimentRequest,
    ExperimentResponse,
    GenerateRequest,
    GenerateResponse,
    PromptCreate,
    PromptResponse,
    PromptUpdate,
    PromptVersionCreate,
    RegressionRunRequest,
    RegressionRunResponse,
    TASK_OUTPUT_MODELS,
    get_task_json_schema,
)
from app.services import (
    REGRESSION_TEST_CASES,
    compare_benchmark_routing,
    generate_structured,
    get_benchmark_aggregated_metrics,
    get_benchmark_run,
    get_dashboard_stats,
    list_benchmark_runs,
    list_experiments,
    list_regression_runs,
    response_cache,
    route_model,
    run_benchmark,
    run_experiment,
    run_regression_suite,
)


router = APIRouter(prefix="/api", tags=["promptops"])


@router.get("/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "gemini_configured": GeminiProvider().is_configured(),
        "storage_backend": get_storage_backend(),
    }


@router.get("/models")
def list_models() -> dict[str, Any]:
    gemini_ready = GeminiProvider().is_configured()
    fast_gemini = os.getenv("GEMINI_FAST_MODEL", "gemini-3.5-flash-lite")
    quality_gemini = os.getenv("GEMINI_QUALITY_MODEL", "gemini-3.1-flash-lite")
    return {
        "gemini_configured": gemini_ready,
        "task_types": [
            {"id": "summary", "label": "Summary", "complexity": "simple"},
            {"id": "email_draft", "label": "Email Draft", "complexity": "simple"},
            {"id": "task_breakdown", "label": "Task Breakdown", "complexity": "complex"},
            {"id": "event_plan", "label": "Event Plan", "complexity": "complex"},
        ],
        "models": [
            {
                "id": "auto",
                "label": "Auto Router (Rule-Based)",
                "provider": "router",
                "available": True,
            },
            {
                "id": fast_gemini,
                "label": f"Gemini Fast ({fast_gemini})",
                "provider": "gemini",
                "available": gemini_ready,
            },
            {
                "id": quality_gemini,
                "label": f"Gemini Quality ({quality_gemini})",
                "provider": "gemini",
                "available": gemini_ready,
            },
            {
                "id": "mock-fast",
                "label": "Mock Fast",
                "provider": "mock",
                "available": True,
            },
            {
                "id": "mock-pro",
                "label": "Mock Pro",
                "provider": "mock",
                "available": True,
            },
        ],
    }


@router.get("/schemas/{task_type}")
def get_schema_for_task(task_type: str) -> dict[str, Any]:
    if task_type not in TASK_OUTPUT_MODELS:
        raise HTTPException(status_code=404, detail=f"Unknown task_type: {task_type}")
    return get_task_json_schema(task_type)


@router.get("/dashboard", response_model=DashboardStatsResponse)
def dashboard() -> DashboardStatsResponse:
    return get_dashboard_stats()


@router.post("/generate", response_model=GenerateResponse)
def generate(request: GenerateRequest) -> GenerateResponse:
    try:
        return generate_structured(request)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/generate/stream")
def generate_stream(request: GenerateRequest) -> StreamingResponse:
    """Stream plain-text generation chunks for interactive previews."""
    rendered_prompt = f"User Instructions: {request.instructions}"
    if request.prompt_version_id is not None:
        pv = get_prompt_version(request.prompt_version_id)
        if pv is None:
            raise HTTPException(
                status_code=404, detail=f"Prompt version {request.prompt_version_id} not found."
            )
        rendered_prompt = render_template(pv["template"], request.instructions, request.variables)

    gemini = GeminiProvider()
    mock = MockProvider()
    provider_name, chosen_model, _ = route_model(request.task_type, request.model, gemini)

    def event_stream():
        try:
            provider = gemini if provider_name == "gemini" else mock
            for chunk in provider.stream_generate(rendered_prompt, chosen_model):
                yield chunk
        except ProviderError:
            for chunk in mock.stream_generate(rendered_prompt, "mock-fallback"):
                yield chunk

    return StreamingResponse(event_stream(), media_type="text/plain")


@router.get("/prompts", response_model=list[PromptResponse])
def get_prompts() -> list[PromptResponse]:
    return list_prompts()


@router.post("/prompts", response_model=PromptResponse, status_code=201)
def create_new_prompt(payload: PromptCreate) -> PromptResponse:
    try:
        return create_prompt(payload)
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=409, detail=f"A prompt named '{payload.name}' already exists."
        ) from exc


@router.get("/prompts/{prompt_id}", response_model=PromptResponse)
def get_single_prompt(prompt_id: int) -> PromptResponse:
    prompt = get_prompt(prompt_id)
    if prompt is None:
        raise HTTPException(status_code=404, detail=f"Prompt {prompt_id} not found.")
    return prompt


@router.put("/prompts/{prompt_id}", response_model=PromptResponse)
def update_existing_prompt(prompt_id: int, payload: PromptUpdate) -> PromptResponse:
    try:
        updated = update_prompt(prompt_id, payload)
    except DuplicateKeyError as exc:
        raise HTTPException(
            status_code=409, detail=f"A prompt named '{payload.name}' already exists."
        ) from exc
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Prompt {prompt_id} not found.")
    return updated


@router.post("/prompts/{prompt_id}/versions", response_model=PromptResponse, status_code=201)
def add_prompt_version(prompt_id: int, payload: PromptVersionCreate) -> PromptResponse:
    updated = create_prompt_version(prompt_id, payload)
    if updated is None:
        raise HTTPException(status_code=404, detail=f"Prompt {prompt_id} not found.")
    return updated


@router.get("/experiments")
def get_experiments() -> list[dict[str, Any]]:
    return list_experiments()


@router.post("/experiments", response_model=ExperimentResponse, status_code=201)
def create_experiment(request: ExperimentRequest) -> ExperimentResponse:
    try:
        return run_experiment(request)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/regression/cases")
def get_regression_cases() -> list[dict[str, Any]]:
    return REGRESSION_TEST_CASES


@router.get("/regression/runs", response_model=list[RegressionRunResponse])
def get_regression_runs() -> list[RegressionRunResponse]:
    return list_regression_runs()


@router.post("/regression/run", response_model=RegressionRunResponse, status_code=201)
def execute_regression(request: RegressionRunRequest) -> RegressionRunResponse:
    try:
        return run_regression_suite(request)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/cache/stats")
def cache_stats() -> dict[str, Any]:
    return response_cache.stats()


@router.post("/cache/clear")
def clear_cache() -> dict[str, str]:
    response_cache.clear()
    return {"status": "cleared"}


# ---------------------------------------------------------------------------
# Benchmarking Endpoints
# ---------------------------------------------------------------------------


@router.post("/benchmarks/run", response_model=BenchmarkRunResponse, status_code=201)
def start_benchmark_run(request: BenchmarkStartRequest) -> BenchmarkRunResponse:
    try:
        return run_benchmark(request)
    except ValueError as exc:
        detail = str(exc)
        status_code = 400 if "GEMINI_API_KEY" in detail else 404
        raise HTTPException(status_code=status_code, detail=detail) from exc


@router.get("/benchmarks", response_model=list[BenchmarkRunResponse])
def get_benchmark_history() -> list[BenchmarkRunResponse]:
    return list_benchmark_runs()


@router.get("/benchmarks/metrics", response_model=BenchmarkAggregatedMetrics)
def get_benchmark_metrics() -> BenchmarkAggregatedMetrics:
    return get_benchmark_aggregated_metrics()


@router.get("/benchmarks/compare", response_model=BenchmarkCompareResponse)
def get_benchmark_comparison(run_id: int | None = None) -> BenchmarkCompareResponse:
    try:
        return compare_benchmark_routing(run_id=run_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/benchmarks/{run_id}", response_model=BenchmarkRunResponse)
def get_benchmark_details(run_id: int) -> BenchmarkRunResponse:
    run = get_benchmark_run(run_id)
    if run is None:
        raise HTTPException(status_code=404, detail=f"Benchmark run {run_id} not found.")
    return run
