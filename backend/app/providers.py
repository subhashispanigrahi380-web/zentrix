"""Provider abstraction layer with Gemini and Mock backends."""

from __future__ import annotations

import json
import os
import re
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Iterator

from google import genai
from google.genai import types


# Per-1M-token USD pricing used for cost estimation
MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "gemini-3.5-flash-lite": (0.10, 0.40),
    "gemini-3.1-flash-lite": (0.15, 0.60),
    "gemini-3.5-flash": (0.30, 2.50),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.00),
    "mock-fast": (0.10, 0.40),
    "mock-pro": (0.15, 0.60),
    "mock-fallback": (0.10, 0.40),
}


class ProviderError(Exception):
    """Raised when an AI provider call fails or times out."""

    def __init__(self, message: str, *, retryable: bool = True, retry_count: int = 0) -> None:
        super().__init__(message)
        self.retryable = retryable
        self.retry_count = retry_count


@dataclass
class ProviderResult:
    """Normalized response returned by any AI provider."""

    text: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    latency_ms: float


def estimate_tokens(text: str) -> int:
    """Approximate token count (~4 chars per token) when provider usage is absent."""
    if not text:
        return 0
    return max(1, len(text) // 4)


def estimate_cost(model: str, input_tokens: int, output_tokens: int) -> float:
    """Estimate USD cost from token counts and model pricing table."""
    input_rate, output_rate = MODEL_PRICING_PER_1M.get(model, (0.15, 0.60))
    cost = (input_tokens / 1_000_000) * input_rate + (output_tokens / 1_000_000) * output_rate
    return round(cost, 6)


class BaseProvider(ABC):
    """Common interface that every LLM backend must implement."""

    name: str

    @abstractmethod
    def generate(
        self,
        prompt: str,
        model: str,
        json_schema: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> ProviderResult:
        """Generate a response for the given prompt."""

    @abstractmethod
    def stream_generate(
        self,
        prompt: str,
        model: str,
        timeout: float = 15.0,
    ) -> Iterator[str]:
        """Yield text chunks incrementally for streaming responses."""


class GeminiProvider(BaseProvider):
    """Google Gemini API provider using the official google-genai SDK."""

    name = "gemini"

    def __init__(self, api_key: str | None = None) -> None:
        self.api_key = (api_key if api_key is not None else os.getenv("GEMINI_API_KEY", "")).strip()
        self._client = genai.Client(api_key=self.api_key) if self.api_key else None

    def is_configured(self) -> bool:
        return bool(self.api_key and self._client is not None)

    def generate(
        self,
        prompt: str,
        model: str,
        json_schema: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> ProviderResult:
        if not self.is_configured():
            raise ProviderError("GEMINI_API_KEY is not configured.", retryable=False)

        start = time.perf_counter()
        config_kwargs: dict[str, Any] = {
            "temperature": 0.2,
            "http_options": types.HttpOptions(timeout=max(1000, int(timeout * 1000))),
        }
        if json_schema is not None:
            config_kwargs["response_mime_type"] = "application/json"
        if "lite" not in model and "3.5" in model:
            config_kwargs["thinking_config"] = types.ThinkingConfig(thinking_budget=0)

        try:
            response = self._client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(**config_kwargs),
            )
        except Exception as exc:
            message = str(exc)
            retryable = "API_KEY_INVALID" not in message and "PERMISSION_DENIED" not in message
            raise ProviderError(f"Gemini API error: {message}", retryable=retryable) from exc

        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        text = (response.text or "").strip()
        if not text:
            raise ProviderError("Gemini returned an empty response.", retryable=True)

        usage = getattr(response, "usage_metadata", None)
        input_tokens = getattr(usage, "prompt_token_count", None) or estimate_tokens(prompt)
        output_tokens = getattr(usage, "candidates_token_count", None) or estimate_tokens(text)

        return ProviderResult(
            text=text,
            provider=self.name,
            model=model,
            input_tokens=int(input_tokens),
            output_tokens=int(output_tokens),
            latency_ms=latency_ms,
        )

    def stream_generate(
        self,
        prompt: str,
        model: str,
        timeout: float = 15.0,
    ) -> Iterator[str]:
        if not self.is_configured():
            raise ProviderError("GEMINI_API_KEY is not configured.", retryable=False)

        config = types.GenerateContentConfig(
            temperature=0.2,
            http_options=types.HttpOptions(timeout=max(1000, int(timeout * 1000))),
        )
        try:
            for chunk in self._client.models.generate_content_stream(
                model=model,
                contents=prompt,
                config=config,
            ):
                if chunk.text:
                    yield chunk.text
        except Exception as exc:
            raise ProviderError(f"Gemini streaming error: {exc}", retryable=True) from exc


class MockProvider(BaseProvider):
    """Deterministic local mock provider for offline testing, demos, and fallback."""

    name = "mock"

    @staticmethod
    def _extract_subject(prompt: str) -> str:
        match = re.search(r"User Instructions:\s*(.+?)(?:\n\n|\nExpected JSON|$)", prompt, re.DOTALL)
        raw = match.group(1).strip() if match else prompt.strip()
        cleaned = " ".join(raw.split())
        return cleaned[:140] if cleaned else "General operational request"

    @staticmethod
    def _extract_clauses(subject: str) -> list[str]:
        parts = [p.strip(" .,-") for p in re.split(r"[.;,\n]+", subject) if p.strip(" .,-")]
        return parts or [subject]

    def _build_structured_payload(self, prompt: str, schema_title: str) -> dict[str, Any]:
        subject = self._extract_subject(prompt)
        clauses = self._extract_clauses(subject)
        first = clauses[0]

        if schema_title == "EmailDraftOutput":
            return {
                "subject": f"Follow-up: {first[:60]}",
                "greeting": "Hi team,",
                "body": (
                    f"Sharing a concise update regarding {subject}. "
                    "Please review the proposed plan and confirm any timeline adjustments."
                ),
                "call_to_action": "Reply by EOD with your confirmation or feedback.",
            }

        if schema_title == "TaskBreakdownOutput":
            tasks = [
                {
                    "title": f"Scope & requirements: {clause[:55]}",
                    "priority": "high" if idx == 0 else "medium",
                    "estimate": f"{2 + idx}h",
                }
                for idx, clause in enumerate(clauses[:3])
            ]
            if len(tasks) == 1:
                tasks.append(
                    {
                        "title": "Verify output with automated tests",
                        "priority": "medium",
                        "estimate": "2h",
                    }
                )
            return {
                "goal": first[:100],
                "tasks": tasks,
                "risks": [
                    "Unclear scope boundaries if stakeholders change requirements mid-sprint",
                    "External API latency or rate limits during peak usage",
                ],
            }

        if schema_title == "EventPlanOutput":
            return {
                "title": f"Execution Plan: {first[:55]}",
                "summary": f"Structured operational plan generated from brief: {subject}",
                "schedule": [
                    {"time": "09:00 AM", "activity": "Registration, setup, and speaker check-in"},
                    {"time": "10:00 AM", "activity": f"Kickoff session — {first[:60]}"},
                    {"time": "11:30 AM", "activity": "Interactive Q&A, wrap-up, and next steps"},
                ],
                "tasks": [
                    {
                        "owner": "Operations Lead",
                        "task": f"Finalize logistics for {first[:50]}",
                        "priority": "high",
                    },
                    {
                        "owner": "Comms Owner",
                        "task": "Send attendee reminder and publish schedule",
                        "priority": "medium",
                    },
                ],
                "announcement": (
                    f"Join us for {first[:65]}! Check the schedule above for session timings and key updates."
                ),
            }

        # Default: SummaryOutput
        key_points = [clause[:100] for clause in clauses[:3]]
        return {
            "headline": first[:80],
            "key_points": key_points,
            "action_items": [
                f"Review and confirm: {first[:70]}",
                "Assign owners and target completion dates",
            ],
        }

    def generate(
        self,
        prompt: str,
        model: str,
        json_schema: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> ProviderResult:
        if model == "mock-timeout":
            raise ProviderError("Mock provider simulated timeout.", retryable=True)

        start = time.perf_counter()
        # Small deterministic simulated delay (larger for mock-pro to reflect quality vs speed)
        simulated_delay = 0.045 if "pro" in model else 0.02
        time.sleep(min(simulated_delay, max(0.005, timeout)))

        is_repair_call = prompt.startswith("REPAIR_JSON:")
        if model == "mock-broken" and not is_repair_call:
            text = "{broken json: missing quotes"
        elif "[FORCE_INVALID_JSON]" in prompt and not is_repair_call:
            text = '{"unexpected": "missing required fields"}'
        elif model == "mock-unrepairable":
            text = "not valid json at all"
        elif json_schema is not None:
            schema_title = json_schema.get("title", "SummaryOutput")
            payload = self._build_structured_payload(prompt, schema_title)
            text = json.dumps(payload, indent=2)
        else:
            subject = self._extract_subject(prompt)
            text = f"Mock response for: {subject}"

        latency_ms = round((time.perf_counter() - start) * 1000, 2)
        return ProviderResult(
            text=text,
            provider=self.name,
            model=model,
            input_tokens=estimate_tokens(prompt),
            output_tokens=estimate_tokens(text),
            latency_ms=latency_ms,
        )

    def stream_generate(
        self,
        prompt: str,
        model: str,
        timeout: float = 15.0,
    ) -> Iterator[str]:
        result = self.generate(prompt=prompt, model=model, json_schema=None, timeout=timeout)
        words = result.text.split(" ")
        for index, word in enumerate(words):
            suffix = " " if index < len(words) - 1 else ""
            time.sleep(0.01)
            yield word + suffix
