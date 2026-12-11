"""Core orchestration: routing, retries, fallback, TTL caching, repair, experiments, and regression."""

from __future__ import annotations

import json
import math
import os
import re
import threading
import time
from typing import Any

from pydantic import ValidationError

from app.database import get_connection, is_postgres_enabled
from app.prompts import get_prompt_version, render_template
from app.providers import (
    BaseProvider,
    GeminiProvider,
    MockProvider,
    ProviderError,
    ProviderResult,
    estimate_cost,
)
from app.schemas import (
    BenchmarkAggregatedMetrics,
    BenchmarkCompareResponse,
    BenchmarkComparison,
    BenchmarkModeMetrics,
    BenchmarkRequestResult,
    BenchmarkRunResponse,
    BenchmarkStartRequest,
    DashboardActivityItem,
    DashboardStatsResponse,
    ExperimentRequest,
    ExperimentResponse,
    GenerateRequest,
    GenerateResponse,
    RegressionCaseResult,
    RegressionRunRequest,
    RegressionRunResponse,
    TASK_COMPLEXITY,
    TASK_OUTPUT_MODELS,
    get_task_json_schema,
)


REGRESSION_TEST_CASES: list[dict[str, Any]] = [
    {
        "case_id": "reg-01",
        "name": "Messy Incident Postmortem",
        "task_type": "summary",
        "instructions": (
            "DB pool exhausted at 02:14 UTC after deploy #418; checkout API 502s for 11 mins; "
            "rolled back PR #418, increased pool size 20->50, need automated load test before next release."
        ),
        "variables": {"audience": "engineering leadership", "tone": "concise"},
    },
    {
        "case_id": "reg-02",
        "name": "Product Sync Notes",
        "task_type": "summary",
        "instructions": (
            "Beta users love CSV export, requested keyboard shortcuts and dark mode later. "
            "Onboarding drop-off at step 2; Priya will simplify form by Friday."
        ),
        "variables": {"audience": "product team", "tone": "neutral"},
    },
    {
        "case_id": "reg-03",
        "name": "Stakeholder Timeline Update",
        "task_type": "email_draft",
        "instructions": (
            "Inform enterprise pilot partner Acme Corp that SSO integration moves from Tuesday to Thursday "
            "to complete security audit checks. Offer sandbox access in the meantime."
        ),
        "variables": {"audience": "enterprise customer", "tone": "professional"},
    },
    {
        "case_id": "reg-04",
        "name": "Webhook Retry Queue Spec",
        "task_type": "task_breakdown",
        "instructions": (
            "Implement exponential backoff retries for outbound webhooks with max 5 attempts, "
            "dead-letter table in SQLite, and replay endpoint."
        ),
        "variables": {"team_size": "3-person backend"},
    },
    {
        "case_id": "reg-05",
        "name": "Campus AI Hackathon Brief",
        "task_type": "event_plan",
        "instructions": (
            "Half-day campus AI hackathon on Saturday for 80 students: doors open 9am, mentor office hours, "
            "3-minute demos at 3pm, prizes from alumni sponsors. Need volunteers for check-in and AV."
        ),
        "variables": {"audience": "CS students", "tone": "energetic"},
    },
    {
        "case_id": "reg-06",
        "name": "Engineering Demo Day",
        "task_type": "event_plan",
        "instructions": (
            "Quarterly eng demo day next Thursday afternoon, 5 team lightning talks, "
            "live Q&A, record Zoom session, send invite to whole company."
        ),
        "variables": {"audience": "all employees", "tone": "clear and upbeat"},
    },
]


def _format_ts(value: Any) -> str:
    if hasattr(value, "strftime"):
        return value.strftime("%Y-%m-%d %H:%M:%S")
    return str(value)


class TTLCache:
    """Thread-safe TTL cache with optional PostgreSQL persistence across serverless instances."""

    def __init__(self, default_ttl_seconds: int = 300, persist_to_db: bool = False) -> None:
        self.default_ttl_seconds = default_ttl_seconds
        self.persist_to_db = persist_to_db
        self._store: dict[str, tuple[float, dict[str, Any]]] = {}
        self._lock = threading.Lock()
        self.hits = 0
        self.misses = 0

    def _use_db(self) -> bool:
        return self.persist_to_db and is_postgres_enabled()

    def get(self, key: str) -> dict[str, Any] | None:
        if self._use_db():
            now_epoch = time.time()
            with get_connection() as conn:
                row = conn.execute(
                    "SELECT value_json, expires_at FROM cache_entries WHERE cache_key = ?",
                    (key,),
                ).fetchone()
                if row is None:
                    self.misses += 1
                    return None
                if now_epoch >= float(row["expires_at"]):
                    conn.execute("DELETE FROM cache_entries WHERE cache_key = ?", (key,))
                    self.misses += 1
                    return None
                self.hits += 1
                return json.loads(row["value_json"])

        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self.misses += 1
                return None
            expires_at, value = entry
            if now >= expires_at:
                del self._store[key]
                self.misses += 1
                return None
            self.hits += 1
            return value

    def set(self, key: str, value: dict[str, Any], ttl_seconds: int | None = None) -> None:
        ttl = ttl_seconds if ttl_seconds is not None else self.default_ttl_seconds
        if self._use_db():
            expires_epoch = time.time() + max(1, ttl)
            with get_connection() as conn:
                conn.execute(
                    """
                    INSERT INTO cache_entries (cache_key, value_json, expires_at)
                    VALUES (?, ?, ?)
                    ON CONFLICT (cache_key)
                    DO UPDATE SET value_json = EXCLUDED.value_json, expires_at = EXCLUDED.expires_at
                    """,
                    (key, json.dumps(value), expires_epoch),
                )
            return

        expires_at = time.monotonic() + max(1, ttl)
        with self._lock:
            self._store[key] = (expires_at, value)

    def clear(self) -> None:
        if self._use_db():
            with get_connection() as conn:
                conn.execute("DELETE FROM cache_entries")
        with self._lock:
            self._store.clear()
            self.hits = 0
            self.misses = 0

    def stats(self) -> dict[str, Any]:
        if self._use_db():
            now_epoch = time.time()
            with get_connection() as conn:
                conn.execute("DELETE FROM cache_entries WHERE expires_at <= ?", (now_epoch,))
                count = conn.execute("SELECT COUNT(*) AS cnt FROM cache_entries").fetchone()["cnt"]
            total = self.hits + self.misses
            return {
                "entries": int(count),
                "hits": self.hits,
                "misses": self.misses,
                "hit_rate": round((self.hits / total) * 100, 1) if total else 0.0,
                "ttl_seconds": self.default_ttl_seconds,
            }

        now = time.monotonic()
        with self._lock:
            active_keys = [k for k, (exp, _) in self._store.items() if now < exp]
            for k in list(self._store.keys()):
                if k not in active_keys:
                    del self._store[k]
            total = self.hits + self.misses
            return {
                "entries": len(self._store),
                "hits": self.hits,
                "misses": self.misses,
                "hit_rate": round((self.hits / total) * 100, 1) if total else 0.0,
                "ttl_seconds": self.default_ttl_seconds,
            }


response_cache = TTLCache(
    default_ttl_seconds=int(os.getenv("CACHE_TTL_SECONDS", "300")),
    persist_to_db=True,
)


def _build_cache_key(
    task_type: str,
    requested_model: str,
    prompt_version_id: int | None,
    rendered_prompt: str,
) -> str:
    return json.dumps(
        {
            "task_type": task_type,
            "model": requested_model,
            "prompt_version_id": prompt_version_id,
            "rendered_prompt": rendered_prompt,
        },
        sort_keys=True,
    )


def route_model(
    task_type: str,
    requested_model: str,
    gemini_provider: GeminiProvider,
) -> tuple[str, str, str]:
    """Select (provider_name, model_name, routing_reason) using clear rules."""
    gemini_ready = gemini_provider.is_configured()
    fast_gemini = os.getenv("GEMINI_FAST_MODEL", "gemini-3.5-flash-lite")
    quality_gemini = os.getenv("GEMINI_QUALITY_MODEL", "gemini-3.1-flash-lite")

    if requested_model == "auto":
        complexity = TASK_COMPLEXITY.get(task_type, "simple")
        if complexity == "complex":
            if gemini_ready:
                return (
                    "gemini",
                    quality_gemini,
                    f"Complex task ({task_type}) routed to higher-quality model ({quality_gemini})",
                )
            return (
                "mock",
                "mock-pro",
                f"Complex task ({task_type}) routed to mock-pro (GEMINI_API_KEY not set)",
            )
        if gemini_ready:
            return (
                "gemini",
                fast_gemini,
                f"Simple task ({task_type}) routed to fast low-cost model ({fast_gemini})",
            )
        return (
            "mock",
            "mock-fast",
            f"Simple task ({task_type}) routed to mock-fast (GEMINI_API_KEY not set)",
        )

    if requested_model.startswith("mock"):
        return ("mock", requested_model, f"Explicitly routed to Mock model ({requested_model})")

    if requested_model.startswith("gemini"):
        return (
            "gemini",
            requested_model,
            f"Explicitly routed to Gemini model ({requested_model})",
        )

    return ("mock", "mock-fast", f"Unrecognized model '{requested_model}', routed to mock-fast")


def _strip_json_fences(raw_text: str) -> str:
    cleaned = raw_text.strip()
    fence_match = re.match(r"^```(?:json)?\s*(.*?)\s*```$", cleaned, re.DOTALL | re.IGNORECASE)
    if fence_match:
        return fence_match.group(1).strip()
    return cleaned


def validate_structured_output(task_type: str, raw_text: str) -> tuple[dict[str, Any] | None, str | None]:
    """Parse raw model text as JSON and validate it against the task's Pydantic model."""
    model_cls = TASK_OUTPUT_MODELS.get(task_type)
    if model_cls is None:
        return None, f"Unsupported task_type: {task_type}"

    cleaned = _strip_json_fences(raw_text)
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        return None, f"Invalid JSON syntax: {exc.msg} (line {exc.lineno}, col {exc.colno})"

    try:
        validated = model_cls.model_validate(parsed)
        return validated.model_dump(), None
    except ValidationError as exc:
        errors = "; ".join(
            f"{'.'.join(str(part) for part in err['loc']) or 'root'}: {err['msg']}"
            for err in exc.errors()
        )
        return None, f"Schema validation failed: {errors}"


def _build_structured_prompt(rendered_prompt: str, task_type: str) -> str:
    schema_json = json.dumps(get_task_json_schema(task_type), indent=2)
    return (
        f"{rendered_prompt}\n\n"
        f"Respond with ONLY a valid JSON object matching this JSON Schema:\n{schema_json}"
    )


def _call_with_retries(
    provider: BaseProvider,
    prompt: str,
    model: str,
    json_schema: dict[str, Any],
    timeout: float,
    max_retries: int = 2,
) -> tuple[ProviderResult, int]:
    """Invoke provider.generate with bounded retries and short exponential backoff."""
    attempts = 0
    last_error: ProviderError | None = None
    while attempts <= max_retries:
        try:
            result = provider.generate(
                prompt=prompt,
                model=model,
                json_schema=json_schema,
                timeout=timeout,
            )
            return result, attempts
        except ProviderError as exc:
            last_error = exc
            if not exc.retryable or attempts >= max_retries:
                break
            attempts += 1
            time.sleep(0.15 * attempts)
    assert last_error is not None
    last_error.retry_count = attempts
    raise last_error


def _save_generation(record: dict[str, Any], db_path: str | None = None) -> tuple[int, str]:
    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO generations (
                prompt_id, prompt_version_id, prompt_name, prompt_version,
                task_type, provider, model, routing_reason,
                instructions, rendered_prompt, raw_output, output_json,
                validation_status, validation_error, repaired,
                retry_count, fallback_used, cache_hit,
                input_tokens, output_tokens, latency_ms, estimated_cost
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record["prompt_id"],
                record["prompt_version_id"],
                record["prompt_name"],
                record["prompt_version"],
                record["task_type"],
                record["provider"],
                record["model"],
                record["routing_reason"],
                record["instructions"],
                record["rendered_prompt"],
                record["raw_output"],
                json.dumps(record["output"]) if record["output"] is not None else None,
                record["validation_status"],
                record["validation_error"],
                int(record["repaired"]),
                record["retry_count"],
                int(record["fallback_used"]),
                int(record["cache_hit"]),
                record["input_tokens"],
                record["output_tokens"],
                record["latency_ms"],
                record["estimated_cost"],
            ),
        )
        gen_id = int(cursor.lastrowid)
        created_at = conn.execute(
            "SELECT created_at FROM generations WHERE id = ?", (gen_id,)
        ).fetchone()["created_at"]
        return gen_id, _format_ts(created_at)


def generate_structured(
    request: GenerateRequest,
    *,
    db_path: str | None = None,
    gemini_provider: GeminiProvider | None = None,
    mock_provider: MockProvider | None = None,
    cache: TTLCache | None = None,
    timeout: float | None = None,
    record_in_generations: bool = True,
) -> GenerateResponse:
    """Execute prompt rendering, routing, caching, retries, fallback, validation, and 1-shot repair."""
    gemini = gemini_provider or GeminiProvider()
    mock = mock_provider or MockProvider()
    active_cache = cache or response_cache
    req_timeout = timeout or float(os.getenv("REQUEST_TIMEOUT_SECONDS", "15"))

    prompt_id: int | None = None
    prompt_version_id: int | None = request.prompt_version_id
    prompt_name = "Direct Prompt"
    prompt_version: int | None = None

    if prompt_version_id is not None:
        pv = get_prompt_version(prompt_version_id, db_path=db_path)
        if pv is None:
            raise ValueError(f"Prompt version {prompt_version_id} not found.")
        prompt_id = pv["prompt_id"]
        prompt_name = pv["prompt_name"]
        prompt_version = pv["version"]
        rendered_prompt = render_template(pv["template"], request.instructions, request.variables)
    else:
        rendered_prompt = f"User Instructions: {request.instructions}"

    schema_dict = get_task_json_schema(request.task_type)
    full_prompt = _build_structured_prompt(rendered_prompt, request.task_type)

    cache_key = _build_cache_key(
        request.task_type, request.model, prompt_version_id, rendered_prompt
    )
    if request.use_cache:
        cached = active_cache.get(cache_key)
        if cached is not None:
            record = {
                **cached,
                "prompt_id": prompt_id,
                "prompt_version_id": prompt_version_id,
                "prompt_name": prompt_name,
                "prompt_version": prompt_version,
                "instructions": request.instructions,
                "rendered_prompt": rendered_prompt,
                "cache_hit": True,
                "latency_ms": 0.5,
                "estimated_cost": 0.0,
                "retry_count": 0,
            }
            if record_in_generations:
                gen_id, created_at = _save_generation(record, db_path=db_path)
            else:
                gen_id, created_at = 0, ""
            return GenerateResponse(
                id=gen_id,
                task_type=record["task_type"],
                provider=record["provider"],
                model=record["model"],
                routing_reason=f"{record['routing_reason']} (served from TTL cache)",
                prompt_name=prompt_name,
                prompt_version=prompt_version,
                output=record["output"],
                raw_output=record["raw_output"],
                validation_status=record["validation_status"],
                validation_error=record["validation_error"],
                repaired=record["repaired"],
                retry_count=0,
                fallback_used=record["fallback_used"],
                cache_hit=True,
                input_tokens=record["input_tokens"],
                output_tokens=record["output_tokens"],
                latency_ms=0.5,
                estimated_cost=0.0,
                created_at=created_at,
            )

    provider_name, chosen_model, routing_reason = route_model(
        request.task_type, request.model, gemini
    )
    active_provider: BaseProvider = gemini if provider_name == "gemini" else mock

    retry_count = 0
    fallback_used = False

    try:
        result, retry_count = _call_with_retries(
            active_provider,
            full_prompt,
            chosen_model,
            schema_dict,
            timeout=req_timeout,
        )
    except ProviderError as primary_err:
        retry_count = primary_err.retry_count
        if active_provider is mock and chosen_model == "mock-unrepairable":
            raise primary_err
        # Automatic fallback to MockProvider so the platform survives API outages/timeouts
        fallback_used = True
        routing_reason = f"{routing_reason} -> Fallback to mock due to: {primary_err}"
        active_provider = mock
        result = mock.generate(
            prompt=full_prompt,
            model="mock-fallback",
            json_schema=schema_dict,
            timeout=req_timeout,
        )

    total_input_tokens = result.input_tokens
    total_output_tokens = result.output_tokens
    total_latency_ms = result.latency_ms
    raw_output = result.text

    parsed_output, validation_error = validate_structured_output(request.task_type, raw_output)
    repaired = False
    validation_status: str = "valid" if parsed_output is not None else "failed"

    # Attempt one automatic repair if initial structured output failed validation
    if parsed_output is None:
        repair_prompt = (
            "REPAIR_JSON:\n"
            f"The previous output failed schema validation.\n"
            f"Validation error: {validation_error}\n"
            f"Expected JSON Schema:\n{json.dumps(schema_dict, indent=2)}\n\n"
            f"Broken output:\n{raw_output}\n\n"
            "Return ONLY a corrected, valid JSON object matching the schema."
        )
        try:
            repair_result = active_provider.generate(
                prompt=repair_prompt,
                model=result.model,
                json_schema=schema_dict,
                timeout=req_timeout,
            )
            total_input_tokens += repair_result.input_tokens
            total_output_tokens += repair_result.output_tokens
            total_latency_ms = round(total_latency_ms + repair_result.latency_ms, 2)
            raw_output = repair_result.text

            repaired_output, repair_err = validate_structured_output(request.task_type, raw_output)
            if repaired_output is not None:
                parsed_output = repaired_output
                validation_error = None
                repaired = True
                validation_status = "repaired"
            else:
                validation_error = f"Repair failed: {repair_err}"
                validation_status = "failed"
        except ProviderError as repair_exc:
            validation_error = f"Initial validation failed ({validation_error}); repair call failed: {repair_exc}"
            validation_status = "failed"

    total_cost = estimate_cost(result.model, total_input_tokens, total_output_tokens)

    record = {
        "prompt_id": prompt_id,
        "prompt_version_id": prompt_version_id,
        "prompt_name": prompt_name,
        "prompt_version": prompt_version,
        "task_type": request.task_type,
        "provider": result.provider,
        "model": result.model,
        "routing_reason": routing_reason,
        "instructions": request.instructions,
        "rendered_prompt": rendered_prompt,
        "raw_output": raw_output,
        "output": parsed_output,
        "validation_status": validation_status,
        "validation_error": validation_error,
        "repaired": repaired,
        "retry_count": retry_count,
        "fallback_used": fallback_used,
        "cache_hit": False,
        "input_tokens": total_input_tokens,
        "output_tokens": total_output_tokens,
        "latency_ms": total_latency_ms,
        "estimated_cost": total_cost,
    }
    if record_in_generations:
        gen_id, created_at = _save_generation(record, db_path=db_path)
    else:
        gen_id, created_at = 0, ""

    if request.use_cache and parsed_output is not None:
        active_cache.set(
            cache_key,
            {
                "task_type": request.task_type,
                "provider": result.provider,
                "model": result.model,
                "routing_reason": routing_reason,
                "raw_output": raw_output,
                "output": parsed_output,
                "validation_status": validation_status,
                "validation_error": None,
                "repaired": repaired,
                "fallback_used": fallback_used,
                "input_tokens": total_input_tokens,
                "output_tokens": total_output_tokens,
            },
        )

    return GenerateResponse(
        id=gen_id,
        task_type=request.task_type,
        provider=result.provider,
        model=result.model,
        routing_reason=routing_reason,
        prompt_name=prompt_name,
        prompt_version=prompt_version,
        output=parsed_output,
        raw_output=raw_output,
        validation_status=validation_status,  # type: ignore[arg-type]
        validation_error=validation_error,
        repaired=repaired,
        retry_count=retry_count,
        fallback_used=fallback_used,
        cache_hit=False,
        input_tokens=total_input_tokens,
        output_tokens=total_output_tokens,
        latency_ms=total_latency_ms,
        estimated_cost=total_cost,
        created_at=created_at,
    )


def get_dashboard_stats(db_path: str | None = None) -> DashboardStatsResponse:
    """Compute summary metrics and recent generations from SQLite."""
    gemini_ready = GeminiProvider().is_configured()
    with get_connection(db_path) as conn:
        agg = conn.execute(
            """
            SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN validation_status IN ('valid', 'repaired') THEN 1 ELSE 0 END) AS success,
                AVG(latency_ms) AS avg_latency,
                SUM(estimated_cost) AS total_cost,
                SUM(CASE WHEN cache_hit = 1 THEN 1 ELSE 0 END) AS cache_hits
            FROM generations
            """
        ).fetchone()

        total = int(agg["total"] or 0)
        success = int(agg["success"] or 0)
        avg_latency = round(float(agg["avg_latency"] or 0.0), 2)
        total_cost = round(float(agg["total_cost"] or 0.0), 6)
        cache_hits = int(agg["cache_hits"] or 0)

        rows = conn.execute(
            """
            SELECT id, task_type, provider, model, prompt_name, prompt_version,
                   validation_status, repaired, fallback_used, cache_hit,
                   input_tokens, output_tokens, latency_ms, estimated_cost, created_at
            FROM generations
            ORDER BY id DESC
            LIMIT 12
            """
        ).fetchall()

        activity = [
            DashboardActivityItem(
                id=r["id"],
                task_type=r["task_type"],
                provider=r["provider"],
                model=r["model"],
                prompt_name=r["prompt_name"],
                prompt_version=r["prompt_version"],
                validation_status=r["validation_status"],
                repaired=bool(r["repaired"]),
                fallback_used=bool(r["fallback_used"]),
                cache_hit=bool(r["cache_hit"]),
                input_tokens=r["input_tokens"],
                output_tokens=r["output_tokens"],
                latency_ms=r["latency_ms"],
                estimated_cost=r["estimated_cost"],
                created_at=_format_ts(r["created_at"]),
            )
            for r in rows
        ]

        return DashboardStatsResponse(
            total_generations=total,
            successful_generations=success,
            success_rate=round((success / total) * 100, 1) if total else 0.0,
            average_latency_ms=avg_latency,
            total_estimated_cost=total_cost,
            cache_hit_rate=round((cache_hits / total) * 100, 1) if total else 0.0,
            gemini_configured=gemini_ready,
            recent_activity=activity,
        )


def run_experiment(
    request: ExperimentRequest,
    *,
    db_path: str | None = None,
    gemini_provider: GeminiProvider | None = None,
    mock_provider: MockProvider | None = None,
) -> ExperimentResponse:
    """Run identical instructions against two prompt versions and store side-by-side results."""
    res_a = generate_structured(
        GenerateRequest(
            instructions=request.instructions,
            task_type=request.task_type,
            model=request.model,
            prompt_version_id=request.version_a_id,
            variables=request.variables,
            use_cache=False,
        ),
        db_path=db_path,
        gemini_provider=gemini_provider,
        mock_provider=mock_provider,
    )
    res_b = generate_structured(
        GenerateRequest(
            instructions=request.instructions,
            task_type=request.task_type,
            model=request.model,
            prompt_version_id=request.version_b_id,
            variables=request.variables,
            use_cache=False,
        ),
        db_path=db_path,
        gemini_provider=gemini_provider,
        mock_provider=mock_provider,
    )

    tokens_a = res_a.input_tokens + res_a.output_tokens
    tokens_b = res_b.input_tokens + res_b.output_tokens
    comparison = {
        "latency_diff_ms": round(res_b.latency_ms - res_a.latency_ms, 2),
        "cost_diff": round(res_b.estimated_cost - res_a.estimated_cost, 6),
        "token_diff": tokens_b - tokens_a,
        "a_valid": res_a.validation_status in ("valid", "repaired"),
        "b_valid": res_b.validation_status in ("valid", "repaired"),
        "faster_version": "A" if res_a.latency_ms <= res_b.latency_ms else "B",
    }

    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO experiments (
                task_type, model, instructions, version_a_id, version_b_id, result_a_json, result_b_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                request.task_type,
                request.model,
                request.instructions,
                request.version_a_id,
                request.version_b_id,
                res_a.model_dump_json(),
                res_b.model_dump_json(),
            ),
        )
        exp_id = int(cursor.lastrowid)
        created_at = _format_ts(
            conn.execute("SELECT created_at FROM experiments WHERE id = ?", (exp_id,)).fetchone()[
                "created_at"
            ]
        )

    return ExperimentResponse(
        id=exp_id,
        task_type=request.task_type,
        model=request.model,
        instructions=request.instructions,
        version_a=res_a,
        version_b=res_b,
        comparison=comparison,
        created_at=created_at,
    )


def list_experiments(db_path: str | None = None) -> list[dict[str, Any]]:
    """Return recent saved prompt comparison experiments."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM experiments ORDER BY id DESC LIMIT 10").fetchall()
        return [
            {
                "id": r["id"],
                "task_type": r["task_type"],
                "model": r["model"],
                "instructions": r["instructions"],
                "version_a": json.loads(r["result_a_json"]),
                "version_b": json.loads(r["result_b_json"]),
                "created_at": _format_ts(r["created_at"]),
            }
            for r in rows
        ]


def run_regression_suite(
    request: RegressionRunRequest,
    *,
    db_path: str | None = None,
    gemini_provider: GeminiProvider | None = None,
    mock_provider: MockProvider | None = None,
) -> RegressionRunResponse:
    """Execute predefined regression cases against a prompt version and compute pass rate."""
    pv = get_prompt_version(request.prompt_version_id, db_path=db_path)
    if pv is None:
        raise ValueError(f"Prompt version {request.prompt_version_id} not found.")

    cases = [
        c
        for c in REGRESSION_TEST_CASES
        if request.task_type is None or c["task_type"] == request.task_type
    ]
    if not cases:
        raise ValueError("No regression test cases matched the selected filter.")

    results: list[RegressionCaseResult] = []
    for case in cases:
        gen = generate_structured(
            GenerateRequest(
                instructions=case["instructions"],
                task_type=case["task_type"],
                model=request.model,
                prompt_version_id=request.prompt_version_id,
                variables=case.get("variables", {}),
                use_cache=False,
            ),
            db_path=db_path,
            gemini_provider=gemini_provider,
            mock_provider=mock_provider,
        )
        is_valid = gen.validation_status in ("valid", "repaired")
        results.append(
            RegressionCaseResult(
                case_id=case["case_id"],
                name=case["name"],
                task_type=case["task_type"],
                instructions=case["instructions"],
                validation_status=gen.validation_status,
                valid=is_valid,
                repaired=gen.repaired,
                provider=gen.provider,
                model=gen.model,
                latency_ms=gen.latency_ms,
                estimated_cost=gen.estimated_cost,
                error=gen.validation_error,
            )
        )

    total_cases = len(results)
    passed_cases = sum(1 for r in results if r.valid)
    pass_rate = round((passed_cases / total_cases) * 100, 1) if total_cases else 0.0
    avg_latency = round(sum(r.latency_ms for r in results) / total_cases, 2) if total_cases else 0.0
    total_cost = round(sum(r.estimated_cost for r in results), 6)

    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO regression_runs (
                prompt_version_id, prompt_name, prompt_version, model,
                total_cases, passed_cases, pass_rate, avg_latency_ms, total_cost, results_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                request.prompt_version_id,
                pv["prompt_name"],
                pv["version"],
                request.model,
                total_cases,
                passed_cases,
                pass_rate,
                avg_latency,
                total_cost,
                json.dumps([r.model_dump() for r in results]),
            ),
        )
        run_id = int(cursor.lastrowid)
        created_at = _format_ts(
            conn.execute(
                "SELECT created_at FROM regression_runs WHERE id = ?", (run_id,)
            ).fetchone()["created_at"]
        )

    return RegressionRunResponse(
        id=run_id,
        prompt_version_id=request.prompt_version_id,
        prompt_name=pv["prompt_name"],
        prompt_version=pv["version"],
        model=request.model,
        total_cases=total_cases,
        passed_cases=passed_cases,
        pass_rate=pass_rate,
        avg_latency_ms=avg_latency,
        total_cost=total_cost,
        results=results,
        created_at=created_at,
    )


def list_regression_runs(db_path: str | None = None) -> list[RegressionRunResponse]:
    """List recent regression runs from SQLite."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM regression_runs ORDER BY id DESC LIMIT 10").fetchall()
        return [
            RegressionRunResponse(
                id=r["id"],
                prompt_version_id=r["prompt_version_id"],
                prompt_name=r["prompt_name"],
                prompt_version=r["prompt_version"],
                model=r["model"],
                total_cases=r["total_cases"],
                passed_cases=r["passed_cases"],
                pass_rate=r["pass_rate"],
                avg_latency_ms=r["avg_latency_ms"],
                total_cost=r["total_cost"],
                results=[RegressionCaseResult(**item) for item in json.loads(r["results_json"])],
                created_at=_format_ts(r["created_at"]),
            )
            for r in rows
        ]


# ---------------------------------------------------------------------------
# Benchmarking Engine (Routing ON vs OFF, Latency Percentiles, Persistence)
# ---------------------------------------------------------------------------


def _percentile(sorted_values: list[float], pct: float) -> float:
    """Compute linear-interpolated percentile from an already-sorted list of floats."""
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return round(sorted_values[0], 2)
    rank = (len(sorted_values) - 1) * (pct / 100.0)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return round(sorted_values[low], 2)
    interpolated = sorted_values[low] + (sorted_values[high] - sorted_values[low]) * (rank - low)
    return round(interpolated, 2)


def _compute_mode_metrics(
    routing_enabled: bool, items: list[BenchmarkRequestResult]
) -> BenchmarkModeMetrics:
    total = len(items)
    if total == 0:
        return BenchmarkModeMetrics(
            routing_enabled=routing_enabled,
            total_requests=0,
            valid_count=0,
            repaired_count=0,
            failed_count=0,
            validation_success_rate=0.0,
            avg_latency_ms=0.0,
            p50_latency_ms=0.0,
            p95_latency_ms=0.0,
            total_input_tokens=0,
            total_output_tokens=0,
            total_tokens=0,
            total_estimated_cost=0.0,
            cache_hit_count=0,
            cache_hit_rate=0.0,
            fallback_count=0,
            fallback_rate=0.0,
            retry_count=0,
            total_retries=0,
            retry_rate=0.0,
            gemini_requests=0,
            mock_requests=0,
            measurement_source="mock",
        )

    latencies = sorted(r.latency_ms for r in items)
    valid_count = sum(1 for r in items if r.validation_status == "valid")
    repaired_count = sum(1 for r in items if r.validation_status == "repaired")
    failed_count = sum(1 for r in items if r.validation_status == "failed")
    success_count = valid_count + repaired_count

    total_in = sum(r.input_tokens for r in items)
    total_out = sum(r.output_tokens for r in items)
    total_cost = round(sum(r.estimated_cost for r in items), 6)

    cache_hit_count = sum(1 for r in items if r.cache_hit)
    fallback_count = sum(1 for r in items if r.fallback_used)
    retried_requests = sum(1 for r in items if r.retry_count > 0)
    total_retries = sum(r.retry_count for r in items)

    gemini_requests = sum(1 for r in items if not r.is_mock_measurement)
    mock_requests = sum(1 for r in items if r.is_mock_measurement)
    if gemini_requests > 0 and mock_requests > 0:
        source = "mixed"
    elif gemini_requests > 0:
        source = "gemini"
    else:
        source = "mock"

    return BenchmarkModeMetrics(
        routing_enabled=routing_enabled,
        total_requests=total,
        valid_count=valid_count,
        repaired_count=repaired_count,
        failed_count=failed_count,
        validation_success_rate=round((success_count / total) * 100, 1),
        avg_latency_ms=round(sum(latencies) / total, 2),
        p50_latency_ms=_percentile(latencies, 50.0),
        p95_latency_ms=_percentile(latencies, 95.0),
        total_input_tokens=total_in,
        total_output_tokens=total_out,
        total_tokens=total_in + total_out,
        total_estimated_cost=total_cost,
        cache_hit_count=cache_hit_count,
        cache_hit_rate=round((cache_hit_count / total) * 100, 1),
        fallback_count=fallback_count,
        fallback_rate=round((fallback_count / total) * 100, 1),
        retry_count=retried_requests,
        total_retries=total_retries,
        retry_rate=round((retried_requests / total) * 100, 1),
        gemini_requests=gemini_requests,
        mock_requests=mock_requests,
        measurement_source=source,  # type: ignore[arg-type]
    )


def _compute_benchmark_comparison(
    routed: BenchmarkModeMetrics, non_routed: BenchmarkModeMetrics
) -> BenchmarkComparison:
    avg_diff = round(routed.avg_latency_ms - non_routed.avg_latency_ms, 2)
    p50_diff = round(routed.p50_latency_ms - non_routed.p50_latency_ms, 2)
    p95_diff = round(routed.p95_latency_ms - non_routed.p95_latency_ms, 2)
    cost_diff = round(routed.total_estimated_cost - non_routed.total_estimated_cost, 6)

    latency_reduction = (
        round(((non_routed.avg_latency_ms - routed.avg_latency_ms) / non_routed.avg_latency_ms) * 100, 1)
        if non_routed.avg_latency_ms > 0
        else 0.0
    )
    cost_reduction = (
        round(
            ((non_routed.total_estimated_cost - routed.total_estimated_cost) / non_routed.total_estimated_cost)
            * 100,
            1,
        )
        if non_routed.total_estimated_cost > 0
        else 0.0
    )

    if routed.avg_latency_ms < non_routed.avg_latency_ms:
        faster = "routed"
    elif non_routed.avg_latency_ms < routed.avg_latency_ms:
        faster = "non_routed"
    else:
        faster = "tie"

    return BenchmarkComparison(
        avg_latency_diff_ms=avg_diff,
        p50_latency_diff_ms=p50_diff,
        p95_latency_diff_ms=p95_diff,
        latency_reduction_pct=latency_reduction,
        estimated_cost_diff=cost_diff,
        cost_reduction_pct=cost_reduction,
        token_diff=routed.total_tokens - non_routed.total_tokens,
        validation_rate_diff_pct=round(
            routed.validation_success_rate - non_routed.validation_success_rate, 1
        ),
        faster_mode=faster,  # type: ignore[arg-type]
    )


def _row_to_benchmark_result(row: Any) -> BenchmarkRequestResult:
    return BenchmarkRequestResult(
        id=row["id"],
        benchmark_run_id=row["benchmark_run_id"],
        request_index=row["request_index"],
        routing_enabled=bool(row["routing_enabled"]),
        case_id=row["case_id"],
        task_type=row["task_type"],
        provider=row["provider"],
        model=row["model"],
        is_mock_measurement=bool(row["is_mock_measurement"]),
        validation_status=row["validation_status"],
        validation_error=row["validation_error"],
        repaired=bool(row["repaired"]),
        retry_count=row["retry_count"],
        fallback_used=bool(row["fallback_used"]),
        cache_hit=bool(row["cache_hit"]),
        input_tokens=row["input_tokens"],
        output_tokens=row["output_tokens"],
        latency_ms=row["latency_ms"],
        estimated_cost=row["estimated_cost"],
        created_at=_format_ts(row["created_at"]),
    )


def _row_to_benchmark_run(
    row: Any, results: list[BenchmarkRequestResult] | None = None
) -> BenchmarkRunResponse:
    routed_raw = json.loads(row["routed_summary_json"]) if row["routed_summary_json"] else None
    non_routed_raw = (
        json.loads(row["non_routed_summary_json"]) if row["non_routed_summary_json"] else None
    )
    comp_raw = json.loads(row["comparison_json"]) if row["comparison_json"] else None
    return BenchmarkRunResponse(
        id=row["id"],
        name=row["name"],
        mode=row["mode"],
        provider_mode=row["provider_mode"],
        requested_requests=row["requested_requests"],
        non_routed_model=row["non_routed_model"],
        use_cache=bool(row["use_cache"]),
        routed_summary=BenchmarkModeMetrics(**routed_raw) if routed_raw else None,
        non_routed_summary=BenchmarkModeMetrics(**non_routed_raw) if non_routed_raw else None,
        comparison=BenchmarkComparison(**comp_raw) if comp_raw else None,
        results=results if results is not None else [],
        created_at=_format_ts(row["created_at"]),
    )


def run_benchmark(
    request: BenchmarkStartRequest,
    *,
    db_path: str | None = None,
    gemini_provider: GeminiProvider | None = None,
    mock_provider: MockProvider | None = None,
    timeout: float | None = None,
) -> BenchmarkRunResponse:
    """Execute identical test cases with model routing ON and/or OFF and persist results."""
    real_gemini = gemini_provider or GeminiProvider()
    mock = mock_provider or MockProvider()

    if request.provider_mode == "gemini" and not real_gemini.is_configured():
        raise ValueError("GEMINI_API_KEY is not configured for Gemini benchmarking.")

    if request.prompt_version_id is not None:
        pv = get_prompt_version(request.prompt_version_id, db_path=db_path)
        if pv is None:
            raise ValueError(f"Prompt version {request.prompt_version_id} not found.")

    use_gemini = request.provider_mode == "gemini" or (
        request.provider_mode == "auto" and real_gemini.is_configured()
    )
    effective_gemini = real_gemini if use_gemini else GeminiProvider(api_key="")

    non_routed_model = request.non_routed_model
    if not non_routed_model:
        non_routed_model = (
            os.getenv("GEMINI_QUALITY_MODEL", "gemini-3.1-flash-lite")
            if use_gemini
            else "mock-pro"
        )

    cases = [
        REGRESSION_TEST_CASES[i % len(REGRESSION_TEST_CASES)]
        for i in range(request.num_requests)
    ]

    modes_to_run: list[bool] = (
        [True, False]
        if request.routing_mode == "compare"
        else ([True] if request.routing_mode == "routed" else [False])
    )

    collected_raw: dict[bool, list[dict[str, Any]]] = {True: [], False: []}

    for routing_enabled in modes_to_run:
        mode_cache = TTLCache(default_ttl_seconds=300)
        target_model = "auto" if routing_enabled else non_routed_model
        for idx, case in enumerate(cases, start=1):
            gen = generate_structured(
                GenerateRequest(
                    instructions=case["instructions"],
                    task_type=case["task_type"],
                    model=target_model,
                    prompt_version_id=request.prompt_version_id,
                    variables=case.get("variables", {}),
                    use_cache=request.use_cache,
                ),
                db_path=db_path,
                gemini_provider=effective_gemini,
                mock_provider=mock,
                cache=mode_cache,
                timeout=timeout,
                record_in_generations=False,
            )
            collected_raw[routing_enabled].append(
                {
                    "request_index": idx,
                    "routing_enabled": routing_enabled,
                    "case_id": case["case_id"],
                    "task_type": gen.task_type,
                    "provider": gen.provider,
                    "model": gen.model,
                    "is_mock_measurement": gen.provider == "mock",
                    "validation_status": gen.validation_status,
                    "validation_error": gen.validation_error,
                    "repaired": gen.repaired,
                    "retry_count": gen.retry_count,
                    "fallback_used": gen.fallback_used,
                    "cache_hit": gen.cache_hit,
                    "input_tokens": gen.input_tokens,
                    "output_tokens": gen.output_tokens,
                    "latency_ms": gen.latency_ms,
                    "estimated_cost": gen.estimated_cost,
                }
            )

    def _to_temp_results(raw_list: list[dict[str, Any]]) -> list[BenchmarkRequestResult]:
        return [
            BenchmarkRequestResult(id=0, benchmark_run_id=0, created_at="", **item)
            for item in raw_list
        ]

    routed_summary = (
        _compute_mode_metrics(True, _to_temp_results(collected_raw[True]))
        if True in modes_to_run
        else None
    )
    non_routed_summary = (
        _compute_mode_metrics(False, _to_temp_results(collected_raw[False]))
        if False in modes_to_run
        else None
    )
    comparison = (
        _compute_benchmark_comparison(routed_summary, non_routed_summary)
        if routed_summary is not None and non_routed_summary is not None
        else None
    )

    with get_connection(db_path) as conn:
        cursor = conn.execute(
            """
            INSERT INTO benchmark_runs (
                name, mode, provider_mode, requested_requests, non_routed_model,
                use_cache, routed_summary_json, non_routed_summary_json, comparison_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                request.name.strip(),
                request.routing_mode,
                request.provider_mode,
                request.num_requests,
                non_routed_model,
                int(request.use_cache),
                routed_summary.model_dump_json() if routed_summary else None,
                non_routed_summary.model_dump_json() if non_routed_summary else None,
                comparison.model_dump_json() if comparison else None,
            ),
        )
        run_id = int(cursor.lastrowid)

        for routing_enabled in modes_to_run:
            for item in collected_raw[routing_enabled]:
                conn.execute(
                    """
                    INSERT INTO benchmark_results (
                        benchmark_run_id, request_index, routing_enabled, case_id,
                        task_type, provider, model, is_mock_measurement,
                        validation_status, validation_error, repaired,
                        retry_count, fallback_used, cache_hit,
                        input_tokens, output_tokens, latency_ms, estimated_cost
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        run_id,
                        item["request_index"],
                        int(item["routing_enabled"]),
                        item["case_id"],
                        item["task_type"],
                        item["provider"],
                        item["model"],
                        int(item["is_mock_measurement"]),
                        item["validation_status"],
                        item["validation_error"],
                        int(item["repaired"]),
                        item["retry_count"],
                        int(item["fallback_used"]),
                        int(item["cache_hit"]),
                        item["input_tokens"],
                        item["output_tokens"],
                        item["latency_ms"],
                        item["estimated_cost"],
                    ),
                )

    loaded = get_benchmark_run(run_id, db_path=db_path)
    assert loaded is not None
    return loaded


def list_benchmark_runs(db_path: str | None = None) -> list[BenchmarkRunResponse]:
    """Retrieve historical benchmark runs ordered newest first."""
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM benchmark_runs ORDER BY id DESC LIMIT 20").fetchall()
        return [_row_to_benchmark_run(r) for r in rows]


def get_benchmark_run(run_id: int, db_path: str | None = None) -> BenchmarkRunResponse | None:
    """Retrieve a single benchmark run and all persisted individual request results."""
    with get_connection(db_path) as conn:
        run_row = conn.execute("SELECT * FROM benchmark_runs WHERE id = ?", (run_id,)).fetchone()
        if run_row is None:
            return None
        res_rows = conn.execute(
            """
            SELECT * FROM benchmark_results
            WHERE benchmark_run_id = ?
            ORDER BY routing_enabled DESC, request_index ASC, id ASC
            """,
            (run_id,),
        ).fetchall()
        results = [_row_to_benchmark_result(r) for r in res_rows]
        return _row_to_benchmark_run(run_row, results=results)


def get_benchmark_aggregated_metrics(db_path: str | None = None) -> BenchmarkAggregatedMetrics:
    """Aggregate metrics across all persisted benchmark executions."""
    with get_connection(db_path) as conn:
        total_runs = int(conn.execute("SELECT COUNT(*) AS cnt FROM benchmark_runs").fetchone()["cnt"])
        res_rows = conn.execute("SELECT * FROM benchmark_results ORDER BY id ASC").fetchall()

    results = [_row_to_benchmark_result(r) for r in res_rows]
    routed_items = [r for r in results if r.routing_enabled]
    non_routed_items = [r for r in results if not r.routing_enabled]

    routed_metrics = _compute_mode_metrics(True, routed_items) if routed_items else None
    non_routed_metrics = (
        _compute_mode_metrics(False, non_routed_items) if non_routed_items else None
    )
    comparison = (
        _compute_benchmark_comparison(routed_metrics, non_routed_metrics)
        if routed_metrics is not None and non_routed_metrics is not None
        else None
    )

    return BenchmarkAggregatedMetrics(
        total_runs=total_runs,
        total_requests_executed=len(results),
        real_gemini_requests=sum(1 for r in results if not r.is_mock_measurement),
        mock_requests=sum(1 for r in results if r.is_mock_measurement),
        routed_metrics=routed_metrics,
        non_routed_metrics=non_routed_metrics,
        routed_vs_non_routed=comparison,
    )


def compare_benchmark_routing(
    run_id: int | None = None, db_path: str | None = None
) -> BenchmarkCompareResponse:
    """Compare routing ON vs OFF for a specific benchmark run or aggregated history."""
    if run_id is not None:
        run = get_benchmark_run(run_id, db_path=db_path)
        if run is None:
            raise ValueError(f"Benchmark run {run_id} not found.")
        return BenchmarkCompareResponse(
            source="run",
            run_id=run.id,
            run_name=run.name,
            routed=run.routed_summary,
            non_routed=run.non_routed_summary,
            comparison=run.comparison,
        )

    with get_connection(db_path) as conn:
        latest_compare = conn.execute(
            """
            SELECT * FROM benchmark_runs
            WHERE mode = 'compare'
            ORDER BY id DESC
            LIMIT 1
            """
        ).fetchone()

    if latest_compare is not None:
        run = _row_to_benchmark_run(latest_compare)
        return BenchmarkCompareResponse(
            source="run",
            run_id=run.id,
            run_name=run.name,
            routed=run.routed_summary,
            non_routed=run.non_routed_summary,
            comparison=run.comparison,
        )

    agg = get_benchmark_aggregated_metrics(db_path=db_path)
    return BenchmarkCompareResponse(
        source="aggregated",
        routed=agg.routed_metrics,
        non_routed=agg.non_routed_metrics,
        comparison=agg.routed_vs_non_routed,
    )
