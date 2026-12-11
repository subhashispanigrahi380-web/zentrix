"""Unit and integration tests for benchmarking engine, metric calculations, persistence, and fallback."""

from __future__ import annotations

import json
from types import SimpleNamespace

from fastapi.testclient import TestClient

from app.providers import GeminiProvider
from app.schemas import BenchmarkRequestResult, BenchmarkStartRequest
from app.services import (
    _compute_benchmark_comparison,
    _compute_mode_metrics,
    _percentile,
    run_benchmark,
)


def test_percentile_and_metric_calculations() -> None:
    vals = [10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0, 90.0, 100.0]
    assert _percentile(vals, 50.0) == 55.0
    assert _percentile(vals, 95.0) == 95.5
    assert _percentile([], 95.0) == 0.0
    assert _percentile([42.5], 95.0) == 42.5

    items = [
        BenchmarkRequestResult(
            id=1,
            benchmark_run_id=1,
            request_index=1,
            routing_enabled=True,
            case_id="reg-01",
            task_type="summary",
            provider="gemini",
            model="gemini-3.5-flash-lite",
            is_mock_measurement=False,
            validation_status="valid",
            repaired=False,
            retry_count=0,
            fallback_used=False,
            cache_hit=False,
            input_tokens=100,
            output_tokens=50,
            latency_ms=100.0,
            estimated_cost=0.0001,
            created_at="2026-12-11 00:00:00",
        ),
        BenchmarkRequestResult(
            id=2,
            benchmark_run_id=1,
            request_index=2,
            routing_enabled=True,
            case_id="reg-02",
            task_type="summary",
            provider="mock",
            model="mock-fallback",
            is_mock_measurement=True,
            validation_status="repaired",
            repaired=True,
            retry_count=2,
            fallback_used=True,
            cache_hit=False,
            input_tokens=120,
            output_tokens=60,
            latency_ms=200.0,
            estimated_cost=0.0002,
            created_at="2026-12-11 00:00:00",
        ),
        BenchmarkRequestResult(
            id=3,
            benchmark_run_id=1,
            request_index=3,
            routing_enabled=True,
            case_id="reg-03",
            task_type="email_draft",
            provider="gemini",
            model="gemini-3.5-flash-lite",
            is_mock_measurement=False,
            validation_status="failed",
            validation_error="Schema validation failed",
            repaired=False,
            retry_count=0,
            fallback_used=False,
            cache_hit=True,
            input_tokens=80,
            output_tokens=40,
            latency_ms=0.5,
            estimated_cost=0.0,
            created_at="2026-12-11 00:00:00",
        ),
    ]
    metrics = _compute_mode_metrics(True, items)
    assert metrics.total_requests == 3
    assert metrics.valid_count == 1
    assert metrics.repaired_count == 1
    assert metrics.failed_count == 1
    assert metrics.validation_success_rate == 66.7
    assert metrics.avg_latency_ms == 100.17
    assert metrics.p50_latency_ms == 100.0
    assert metrics.p95_latency_ms == 190.0
    assert metrics.total_tokens == 450
    assert metrics.total_estimated_cost == 0.0003
    assert metrics.cache_hit_rate == 33.3
    assert metrics.fallback_rate == 33.3
    assert metrics.retry_count == 1
    assert metrics.total_retries == 2
    assert metrics.retry_rate == 33.3
    assert metrics.gemini_requests == 2
    assert metrics.mock_requests == 1
    assert metrics.measurement_source == "mixed"


def test_benchmark_mock_compare_routing_on_vs_off_and_persistence(client: TestClient) -> None:
    resp = client.post(
        "/api/benchmarks/run",
        json={
            "name": "Mock 10-Req Routing Comparison",
            "num_requests": 10,
            "routing_mode": "compare",
            "provider_mode": "mock",
            "use_cache": False,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    run_id = data["id"]

    assert data["requested_requests"] == 10
    assert len(data["results"]) == 20
    assert data["routed_summary"]["total_requests"] == 10
    assert data["non_routed_summary"]["total_requests"] == 10
    assert data["routed_summary"]["measurement_source"] == "mock"
    assert data["non_routed_summary"]["measurement_source"] == "mock"
    assert data["routed_summary"]["validation_success_rate"] == 100.0
    assert data["non_routed_summary"]["validation_success_rate"] == 100.0

    routed_models = {r["model"] for r in data["results"] if r["routing_enabled"]}
    non_routed_models = {r["model"] for r in data["results"] if not r["routing_enabled"]}
    assert routed_models == {"mock-fast", "mock-pro"}
    assert non_routed_models == {"mock-pro"}

    # Routed simple tasks take ~20ms vs ~45ms on mock-pro and cost less per token
    assert data["comparison"]["avg_latency_diff_ms"] < 0
    assert data["comparison"]["estimated_cost_diff"] < 0
    assert data["comparison"]["faster_mode"] == "routed"

    # Verify persistence & retrieval endpoints
    hist = client.get("/api/benchmarks")
    assert hist.status_code == 200
    assert len(hist.json()) == 1
    assert hist.json()[0]["id"] == run_id

    detail = client.get(f"/api/benchmarks/{run_id}")
    assert detail.status_code == 200
    assert len(detail.json()["results"]) == 20

    compare = client.get(f"/api/benchmarks/compare?run_id={run_id}")
    assert compare.status_code == 200
    assert compare.json()["source"] == "run"
    assert compare.json()["comparison"]["faster_mode"] == "routed"

    agg = client.get("/api/benchmarks/metrics")
    assert agg.status_code == 200
    agg_data = agg.json()
    assert agg_data["total_runs"] == 1
    assert agg_data["total_requests_executed"] == 20
    assert agg_data["mock_requests"] == 20
    assert agg_data["real_gemini_requests"] == 0


def test_benchmark_50_and_100_requests_and_cache_hits(test_db: str) -> None:
    run_50 = run_benchmark(
        BenchmarkStartRequest(
            name="Cached 50-Req Routed Run",
            num_requests=50,
            routing_mode="routed",
            provider_mode="mock",
            use_cache=True,
        ),
        db_path=test_db,
    )
    assert run_50.routed_summary is not None
    assert run_50.routed_summary.total_requests == 50
    # 6 distinct predefined cases => 6 cache misses + 44 cache hits = 88.0%
    assert run_50.routed_summary.cache_hit_count == 44
    assert run_50.routed_summary.cache_hit_rate == 88.0
    assert len(run_50.results) == 50

    run_100 = run_benchmark(
        BenchmarkStartRequest(
            name="Cached 100-Req Routed Run",
            num_requests=100,
            routing_mode="routed",
            provider_mode="mock",
            use_cache=True,
        ),
        db_path=test_db,
    )
    assert run_100.routed_summary is not None
    assert run_100.routed_summary.total_requests == 100
    assert run_100.routed_summary.cache_hit_count == 94
    assert run_100.routed_summary.cache_hit_rate == 94.0


def test_benchmark_api_failure_fallback_and_gemini_distinction(client: TestClient, test_db: str) -> None:
    # Missing GEMINI_API_KEY with provider_mode="gemini" returns clear 400 error
    missing_resp = client.post(
        "/api/benchmarks/run",
        json={
            "name": "Missing Key Check",
            "num_requests": 10,
            "routing_mode": "routed",
            "provider_mode": "gemini",
        },
    )
    assert missing_resp.status_code == 400

    # Simulated Gemini upstream failure triggers retries + MockProvider fallback
    failing_gemini = GeminiProvider(api_key="test-key")

    class BrokenModels:
        def generate_content(self, **kwargs):
            raise RuntimeError("Simulated 504 DEADLINE_EXCEEDED")

    failing_gemini._client = SimpleNamespace(models=BrokenModels())
    fallback_run = run_benchmark(
        BenchmarkStartRequest(
            name="Gemini Failure Fallback",
            num_requests=10,
            routing_mode="routed",
            provider_mode="gemini",
            use_cache=False,
        ),
        db_path=test_db,
        gemini_provider=failing_gemini,
    )
    assert fallback_run.routed_summary is not None
    assert fallback_run.routed_summary.fallback_rate == 100.0
    assert fallback_run.routed_summary.retry_rate == 100.0
    assert fallback_run.routed_summary.total_retries == 20
    assert fallback_run.routed_summary.mock_requests == 10
    assert fallback_run.routed_summary.gemini_requests == 0
    assert fallback_run.routed_summary.measurement_source == "mock"

    # Simulated working Gemini provider records real Gemini measurements
    working_gemini = GeminiProvider(api_key="test-key")

    class WorkingModels:
        def generate_content(self, model, contents, config):
            if "Schedule" in contents or "EventPlanOutput" in contents:
                payload = {
                    "title": "Event",
                    "summary": "Summary",
                    "schedule": [{"time": "09:00", "activity": "Start"}],
                    "tasks": [{"owner": "Lead", "task": "Prep", "priority": "high"}],
                    "announcement": "Join us",
                }
            elif "BreakdownTaskItem" in contents or "TaskBreakdownOutput" in contents:
                payload = {
                    "goal": "Ship feature",
                    "tasks": [{"title": "Build API", "priority": "high", "estimate": "2h"}],
                    "risks": ["Timeout"],
                }
            elif "EmailDraftOutput" in contents:
                payload = {
                    "subject": "Update",
                    "greeting": "Hi",
                    "body": "Status update",
                    "call_to_action": "Reply",
                }
            else:
                payload = {
                    "headline": "Summary",
                    "key_points": ["Point 1"],
                    "action_items": ["Action 1"],
                }
            return SimpleNamespace(
                text=json.dumps(payload),
                usage_metadata=SimpleNamespace(prompt_token_count=120, candidates_token_count=60),
            )

    working_gemini._client = SimpleNamespace(models=WorkingModels())
    gemini_run = run_benchmark(
        BenchmarkStartRequest(
            name="Mocked Gemini Benchmark",
            num_requests=10,
            routing_mode="routed",
            provider_mode="gemini",
            use_cache=False,
        ),
        db_path=test_db,
        gemini_provider=working_gemini,
    )
    assert gemini_run.routed_summary is not None
    assert gemini_run.routed_summary.gemini_requests == 10
    assert gemini_run.routed_summary.mock_requests == 0
    assert gemini_run.routed_summary.measurement_source == "gemini"
    assert gemini_run.routed_summary.total_tokens == 1800
    assert gemini_run.routed_summary.validation_success_rate == 100.0
