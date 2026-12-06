# PromptOps

A lightweight, provider-agnostic AI generation and prompt management platform built with **FastAPI**, **Pydantic**, **SQLite / PostgreSQL**, and a zero-build **HTML + CSS + JavaScript + React** frontend.

## Architecture Flowchart

```mermaid
flowchart TD
    UI["Frontend UI (Dashboard / Playground / Registry / Experiments)"] --> API["FastAPI Router (/api/* via api/index.py)"]
    API -->|"Prompt CRUD & Versions"| REG["Prompt Registry (prompts.py)"]
    API -->|"POST /api/generate, /api/experiments, /api/regression/run"| SVC["Orchestration Service (services.py)"]
    SVC --> RENDER["Render Template & Variables (prompts.py)"]
    RENDER --> CACHE{"TTL Cache Hit?"}
    CACHE -->|"Yes"| LOG["Save Run & Return (0.5 ms, $0)"]
    CACHE -->|"No"| ROUTER["Rule-Based Model Router (route_model)"]
    ROUTER -->|"Simple: summary / email_draft"| FAST["gemini-3.5-flash-lite / mock-fast"]
    ROUTER -->|"Complex: task_breakdown / event_plan"| QUAL["gemini-3.1-flash-lite / mock-pro"]
    FAST --> RETRY["Provider Call + Retries (max_retries=2, timeout=15s)"]
    QUAL --> RETRY
    RETRY -->|"ProviderError after retries"| FALLBACK["Fallback to MockProvider (mock-fallback)"]
    RETRY -->|"Success"| VAL{"Pydantic JSON Validation"}
    FALLBACK --> VAL
    VAL -->|"Valid"| SAVE["Persist Generation & Update Cache"]
    VAL -->|"Invalid"| REPAIR["1-Shot Automatic JSON Repair"]
    REPAIR -->|"Valid"| SAVE
    REPAIR -->|"Still Invalid"| FAIL["Log validation_status=failed + Error"]
    SAVE --> DB[("PostgreSQL (DATABASE_URL) or SQLite")]
    FAIL --> DB
    REG --> DB
```

## Features

- **Provider Abstraction (`backend/app/providers.py`)**: Common `BaseProvider` interface with a real `GeminiProvider` (`google-genai`) and a deterministic `MockProvider`.
- **Rule-Based Model Router (`backend/app/services.py`)**: Routes simple tasks (`summary`, `email_draft`) to fast/low-cost models (`gemini-3.5-flash-lite` / `mock-fast`), complex tasks (`task_breakdown`, `event_plan`) to higher-quality models (`gemini-3.1-flash-lite` / `mock-pro`), and falls back automatically to Mock on API failures.
- **Structured JSON Validation & Repair (`backend/app/schemas.py`)**: Validates every structured response against task-specific Pydantic schemas and runs one automatic repair pass if validation fails.
- **Reliability & TTL Caching**: Bounded retries with backoff, configurable request timeouts, and an in-memory TTL cache with hit/miss tracking.
- **Versioned Prompt Registry (`backend/app/prompts.py`)**: SQLite-backed prompt templates, `{{variable}}` interpolation, metadata, and full immutable version history.
- **Experiments & Regression Suite**: Side-by-side prompt version comparison (latency, tokens, cost, validation) plus a 6-case predefined regression runner calculating valid output pass rates.

## Project Structure

```text
promptops-platform/
├── api/
│   └── index.py
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── routes.py
│   │   ├── providers.py
│   │   ├── prompts.py
│   │   ├── schemas.py
│   │   ├── services.py
│   │   └── database.py
│   ├── tests/
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── components/
│   │   ├── CopyButton.js
│   │   ├── Dashboard.js
│   │   ├── Playground.js
│   │   ├── PromptRegistry.js
│   │   └── Experiments.js
│   ├── index.html
│   ├── styles.css
│   ├── config.js
│   ├── api.js
│   └── app.js
├── render.yaml
├── requirements.txt
└── vercel.json
```

## Local Development

### 1. Backend (FastAPI)

```bash
cd backend
cp .env.example .env
# Optional: add GEMINI_API_KEY in .env (runs with MockProvider if left blank)
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Run tests:

```bash
cd backend
pytest -v
```

### 2. Frontend (Static HTML + CSS + JS + React)

No `npm install` or build step required:

```bash
cd frontend
python -m http.server 5173
```

Open `http://localhost:5173`. When running locally, the frontend automatically connects to `http://127.0.0.1:8000`.

## Deployment

### Single-Project Deployment on Vercel (Frontend + Backend)
Both the static frontend (`frontend/`) and the FastAPI serverless backend (`api/index.py`) deploy together from the repository root via `vercel.json` and `requirements.txt`.

1. Import `subhashispanigrahi380-web/zentrix` in Vercel with **Root Directory** left as `.` (repository root) and **Application Preset** = **FastAPI**.
2. Add environment variables in Vercel Project Settings:
   - `GEMINI_API_KEY` (leave unset to run with `MockProvider`)
   - `GEMINI_FAST_MODEL=gemini-3.5-flash-lite`
   - `GEMINI_QUALITY_MODEL=gemini-3.1-flash-lite`
   - `DATABASE_URL` (connect a free **Neon** or **Supabase** Postgres database in Vercel **Storage** so all prompts, versions, generations, experiments, regression runs, and cache entries persist across cold starts and redeploys)
3. Deploy — `/api/*` routes to `api/index.py` (FastAPI) and all UI routes serve from `frontend/` on the same domain.

### Alternative: Separate Backend on Render
You can also deploy `backend/` standalone on Render using `render.yaml` (`uvicorn app.main:app --host 0.0.0.0 --port $PORT`) and connect the frontend via `frontend/config.js` or the UI's **API URL** bar.
