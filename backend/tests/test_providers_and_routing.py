"""Unit tests for provider abstraction, routing, retries, fallback, and Gemini adapter."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from app.providers import GeminiProvider, MockProvider, ProviderError
from app.schemas import GenerateRequest, get_task_json_schema
from app.services import generate_structured, route_model, validate_structured_output


def test_mock_provider_generates_valid_structured_outputs_for_all_tasks() -> None:
    mock = MockProvider()
    for task_type in ("summary", "email_draft", "task_breakdown", "event_plan"):
        schema = get_task_json_schema(task_type)
        result = mock.generate(
            prompt="User Instructions: Launch Q3 customer feedback portal on Friday.",
            model="mock-fast",
            json_schema=schema,
        )
        parsed, error = validate_structured_output(task_type, result.text)
        assert error is None
        assert parsed is not None


def test_mock_provider_streaming() -> None:
    mock = MockProvider()
    chunks = list(mock.stream_generate("User Instructions: Hello world summary", "mock-fast"))
    assert len(chunks) >= 2
    assert "Hello" in "".join(chunks)


def test_rule_based_router_simple_vs_complex() -> None:
    unconfigured_gemini = GeminiProvider(api_key="")
    assert route_model("summary", "auto", unconfigured_gemini)[:2] == ("mock", "mock-fast")
    assert route_model("email_draft", "auto", unconfigured_gemini)[:2] == ("mock", "mock-fast")
    assert route_model("task_breakdown", "auto", unconfigured_gemini)[:2] == ("mock", "mock-pro")
    assert route_model("event_plan", "auto", unconfigured_gemini)[:2] == ("mock", "mock-pro")

    configured_gemini = GeminiProvider(api_key="dummy-key")
    assert route_model("summary", "auto", configured_gemini)[:2] == (
        "gemini",
        "gemini-3.5-flash-lite",
    )
    assert route_model("event_plan", "auto", configured_gemini)[:2] == (
        "gemini",
        "gemini-3.1-flash-lite",
    )


def test_gemini_provider_missing_key_raises() -> None:
    provider = GeminiProvider(api_key="")
    with pytest.raises(ProviderError) as exc_info:
        provider.generate("Hello", "gemini-2.5-flash")
    assert exc_info.value.retryable is False


def test_gemini_provider_with_mocked_sdk_client() -> None:
    provider = GeminiProvider(api_key="test-key")
    fake_payload = json.dumps(
        {
            "headline": "Gemini Integration Verified",
            "key_points": ["SDK call succeeded", "Usage metadata extracted"],
            "action_items": ["Deploy backend"],
        }
    )
    fake_response = SimpleNamespace(
        text=fake_payload,
        usage_metadata=SimpleNamespace(prompt_token_count=42, candidates_token_count=28),
    )

    class FakeModels:
        def generate_content(self, **kwargs):
            return fake_response

    provider._client = SimpleNamespace(models=FakeModels())

    result = provider.generate(
        prompt="Summarize release readiness",
        model="gemini-2.5-flash",
        json_schema=get_task_json_schema("summary"),
    )
    assert result.provider == "gemini"
    assert result.input_tokens == 42
    assert result.output_tokens == 28
    parsed, err = validate_structured_output("summary", result.text)
    assert err is None
    assert parsed["headline"] == "Gemini Integration Verified"


def test_retry_and_fallback_when_gemini_fails(test_db: str) -> None:
    failing_gemini = GeminiProvider(api_key="test-key")
    call_counter = {"count": 0}

    class BrokenModels:
        def generate_content(self, **kwargs):
            call_counter["count"] += 1
            raise RuntimeError("Simulated upstream timeout")

    failing_gemini._client = SimpleNamespace(models=BrokenModels())

    response = generate_structured(
        GenerateRequest(
            instructions="Summarize the weekly engineering sprint.",
            task_type="summary",
            model="gemini-2.5-flash",
            use_cache=False,
        ),
        db_path=test_db,
        gemini_provider=failing_gemini,
    )
    # 1 initial attempt + 2 retries = 3 Gemini attempts before falling back to MockProvider
    assert call_counter["count"] == 3
    assert response.retry_count == 2
    assert response.fallback_used is True
    assert response.provider == "mock"
    assert response.model == "mock-fallback"
    assert response.validation_status == "valid"
