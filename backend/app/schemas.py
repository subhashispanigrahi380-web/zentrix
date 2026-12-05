"""Pydantic schemas for structured generation outputs and API payloads."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


TaskType = Literal["summary", "email_draft", "task_breakdown", "event_plan"]

TASK_COMPLEXITY: dict[str, str] = {
    "summary": "simple",
    "email_draft": "simple",
    "task_breakdown": "complex",
    "event_plan": "complex",
}


# ---------------------------------------------------------------------------
# Structured Output Schemas (validated per task_type)
# ---------------------------------------------------------------------------


class SummaryOutput(BaseModel):
    """Structured output for concise document or note summaries."""

    headline: str = Field(min_length=1)
    key_points: list[str] = Field(min_length=1)
    action_items: list[str] = Field(default_factory=list)


class EmailDraftOutput(BaseModel):
    """Structured output for professional email drafts."""

    subject: str = Field(min_length=1)
    greeting: str = Field(min_length=1)
    body: str = Field(min_length=1)
    call_to_action: str = Field(min_length=1)


class BreakdownTaskItem(BaseModel):
    """Single actionable task in a breakdown."""

    title: str = Field(min_length=1)
    priority: Literal["high", "medium", "low"]
    estimate: str = Field(min_length=1)


class TaskBreakdownOutput(BaseModel):
    """Structured output for project or feature task breakdowns."""

    goal: str = Field(min_length=1)
    tasks: list[BreakdownTaskItem] = Field(min_length=1)
    risks: list[str] = Field(default_factory=list)


class EventScheduleItem(BaseModel):
    """Timed schedule entry for an event plan."""

    time: str = Field(min_length=1)
    activity: str = Field(min_length=1)


class EventTaskItem(BaseModel):
    """Assigned preparation task for an event."""

    owner: str = Field(min_length=1)
    task: str = Field(min_length=1)
    priority: Literal["high", "medium", "low"]


class EventPlanOutput(BaseModel):
    """Structured output for converting an event brief into an execution plan."""

    title: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    schedule: list[EventScheduleItem] = Field(min_length=1)
    tasks: list[EventTaskItem] = Field(min_length=1)
    announcement: str = Field(min_length=1)


TASK_OUTPUT_MODELS: dict[str, type[BaseModel]] = {
    "summary": SummaryOutput,
    "email_draft": EmailDraftOutput,
    "task_breakdown": TaskBreakdownOutput,
    "event_plan": EventPlanOutput,
}


def get_task_json_schema(task_type: str) -> dict[str, Any]:
    """Return the JSON schema for a given task type."""
    model_cls = TASK_OUTPUT_MODELS.get(task_type)
    if model_cls is None:
        raise ValueError(f"Unsupported task_type: {task_type}")
    return model_cls.model_json_schema()


# ---------------------------------------------------------------------------
# Prompt Registry Schemas
# ---------------------------------------------------------------------------


class PromptCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str = ""
    task_type: TaskType = "summary"
    template: str = Field(min_length=1)
    variables: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    change_note: str = "Initial version"


class PromptUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    description: str | None = None
    task_type: TaskType | None = None
    metadata: dict[str, Any] | None = None


class PromptVersionCreate(BaseModel):
    template: str = Field(min_length=1)
    variables: list[str] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    change_note: str = Field(default="Updated prompt template", min_length=1)


class PromptVersionResponse(BaseModel):
    id: int
    prompt_id: int
    version: int
    template: str
    variables: list[str]
    metadata: dict[str, Any]
    change_note: str
    created_at: str


class PromptResponse(BaseModel):
    id: int
    name: str
    description: str
    task_type: str
    metadata: dict[str, Any]
    latest_version: int
    latest_version_id: int
    variables: list[str]
    template: str
    created_at: str
    updated_at: str
    versions: list[PromptVersionResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Generation, Monitoring, Experiments & Regression Schemas
# ---------------------------------------------------------------------------


class GenerateRequest(BaseModel):
    instructions: str = Field(min_length=1)
    task_type: TaskType = "summary"
    model: str = "auto"
    prompt_version_id: int | None = None
    variables: dict[str, str] = Field(default_factory=dict)
    use_cache: bool = True


class GenerateResponse(BaseModel):
    id: int
    task_type: str
    provider: str
    model: str
    routing_reason: str
    prompt_name: str
    prompt_version: int | None
    output: dict[str, Any] | None
    raw_output: str
    validation_status: Literal["valid", "repaired", "failed"]
    validation_error: str | None = None
    repaired: bool = False
    retry_count: int = 0
    fallback_used: bool = False
    cache_hit: bool = False
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    estimated_cost: float = 0.0
    created_at: str


class ExperimentRequest(BaseModel):
    instructions: str = Field(min_length=1)
    task_type: TaskType = "summary"
    model: str = "auto"
    version_a_id: int
    version_b_id: int
    variables: dict[str, str] = Field(default_factory=dict)


class ExperimentResponse(BaseModel):
    id: int
    task_type: str
    model: str
    instructions: str
    version_a: GenerateResponse
    version_b: GenerateResponse
    comparison: dict[str, Any]
    created_at: str


class RegressionRunRequest(BaseModel):
    prompt_version_id: int
    model: str = "auto"
    task_type: TaskType | None = None


class RegressionCaseResult(BaseModel):
    case_id: str
    name: str
    task_type: str
    instructions: str
    validation_status: str
    valid: bool
    repaired: bool
    provider: str
    model: str
    latency_ms: float
    estimated_cost: float
    error: str | None = None


class RegressionRunResponse(BaseModel):
    id: int
    prompt_version_id: int
    prompt_name: str
    prompt_version: int
    model: str
    total_cases: int
    passed_cases: int
    pass_rate: float
    avg_latency_ms: float
    total_cost: float
    results: list[RegressionCaseResult]
    created_at: str


class DashboardActivityItem(BaseModel):
    id: int
    task_type: str
    provider: str
    model: str
    prompt_name: str
    prompt_version: int | None
    validation_status: str
    repaired: bool
    fallback_used: bool
    cache_hit: bool
    input_tokens: int
    output_tokens: int
    latency_ms: float
    estimated_cost: float
    created_at: str


class DashboardStatsResponse(BaseModel):
    total_generations: int
    successful_generations: int
    success_rate: float
    average_latency_ms: float
    total_estimated_cost: float
    cache_hit_rate: float
    gemini_configured: bool
    recent_activity: list[DashboardActivityItem]
