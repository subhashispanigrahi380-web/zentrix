"""End-to-end API integration tests for Dashboard, Playground, Registry, Experiments, and Regression."""

from __future__ import annotations

from fastapi.testclient import TestClient


def test_full_api_workflow(client: TestClient) -> None:
    # 1. Health & models
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    models = client.get("/api/models")
    assert models.status_code == 200
    assert len(models.json()["task_types"]) == 4

    # 2. Prompt Registry: list seeded prompts, create new prompt, update metadata, add v2
    prompts_resp = client.get("/api/prompts")
    assert prompts_resp.status_code == 200
    seeded = prompts_resp.json()
    assert len(seeded) >= 3

    create_resp = client.post(
        "/api/prompts",
        json={
            "name": "API Integration Prompt",
            "description": "Integration test prompt",
            "task_type": "summary",
            "template": "Summarize for {{audience}}.\n\nUser Instructions: {{instructions}}",
            "change_note": "v1 initial",
        },
    )
    assert create_resp.status_code == 201
    created_prompt = create_resp.json()
    prompt_id = created_prompt["id"]
    v1_id = created_prompt["latest_version_id"]

    update_resp = client.put(
        f"/api/prompts/{prompt_id}",
        json={"description": "Updated description"},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["description"] == "Updated description"

    v2_resp = client.post(
        f"/api/prompts/{prompt_id}/versions",
        json={
            "template": "Concise summary for {{audience}} with owners.\n\nUser Instructions: {{instructions}}",
            "change_note": "v2 added owner emphasis",
        },
    )
    assert v2_resp.status_code == 201
    v2_data = v2_resp.json()
    assert v2_data["latest_version"] == 2
    v2_id = v2_data["latest_version_id"]

    # 3. Playground generate + cache hit
    gen_payload = {
        "instructions": "Completed auth migration, fixed 3 latency bugs, preparing v2 launch.",
        "task_type": "summary",
        "model": "auto",
        "prompt_version_id": v2_id,
        "variables": {"audience": "engineering team"},
        "use_cache": True,
    }
    gen_1 = client.post("/api/generate", json=gen_payload)
    assert gen_1.status_code == 200
    assert gen_1.json()["validation_status"] == "valid"
    assert gen_1.json()["cache_hit"] is False

    gen_2 = client.post("/api/generate", json=gen_payload)
    assert gen_2.status_code == 200
    assert gen_2.json()["cache_hit"] is True

    # Streaming endpoint
    stream_resp = client.post("/api/generate/stream", json=gen_payload)
    assert stream_resp.status_code == 200
    assert len(stream_resp.text.strip()) > 0

    # 4. Side-by-side Experiment comparison
    exp_resp = client.post(
        "/api/experiments",
        json={
            "instructions": "Summarize customer onboarding feedback from Q2.",
            "task_type": "summary",
            "model": "auto",
            "version_a_id": v1_id,
            "version_b_id": v2_id,
            "variables": {"audience": "product leads"},
        },
    )
    assert exp_resp.status_code == 201
    exp_data = exp_resp.json()
    assert exp_data["comparison"]["a_valid"] is True
    assert exp_data["comparison"]["b_valid"] is True

    # 5. Regression suite execution
    cases_resp = client.get("/api/regression/cases")
    assert cases_resp.status_code == 200
    assert len(cases_resp.json()) == 6

    reg_resp = client.post(
        "/api/regression/run",
        json={"prompt_version_id": v2_id, "model": "auto"},
    )
    assert reg_resp.status_code == 201
    reg_data = reg_resp.json()
    assert reg_data["total_cases"] == 6
    assert reg_data["passed_cases"] == 6
    assert reg_data["pass_rate"] == 100.0

    # 6. Dashboard metrics & recent activity reflect everything
    dash_resp = client.get("/api/dashboard")
    assert dash_resp.status_code == 200
    dash = dash_resp.json()
    assert dash["total_generations"] == 10  # 2 playground + 2 experiment + 6 regression
    assert dash["successful_generations"] == 10
    assert dash["success_rate"] == 100.0
    assert len(dash["recent_activity"]) == 10
