# PromptOps

A lightweight, provider-agnostic AI generation and prompt management platform built with **FastAPI**, **Pydantic**, **SQLite**, **React**, and **Tailwind CSS**.

## Features

- **Provider Abstraction (`backend/app/providers.py`)**: Common `BaseProvider` interface with a real `GeminiProvider` (`google-genai`) and a deterministic `MockProvider`.
- **Rule-Based Model Router (`backend/app/services.py`)**: Routes simple tasks (`summary`, `email_draft`) to fast/low-cost models (`gemini-3.5-flash-lite` / `mock-fast`), complex tasks (`task_breakdown`, `event_plan`) to higher-quality models (`gemini-3.5-flash` / `mock-pro`), and falls back automatically to Mock on API failures.
- **Structured JSON Validation & Repair (`backend/app/schemas.py`)**: Validates every structured response against task-specific Pydantic schemas and runs one automatic repair pass if validation fails.
- **Reliability & TTL Caching**: Bounded retries with backoff, configurable request timeouts, and an in-memory TTL cache with hit/miss tracking.
- **Versioned Prompt Registry (`backend/app/prompts.py`)**: SQLite-backed prompt templates, `{{variable}}` interpolation, metadata, and full immutable version history.
- **Experiments & Regression Suite**: Side-by-side prompt version comparison (latency, tokens, cost, validation) plus a 6-case predefined regression runner calculating valid output pass rates.

## Project Structure

```text
promptops-platform/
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
│   ├── src/
│   │   ├── components/
│   │   │   ├── Dashboard.jsx
│   │   │   ├── Playground.jsx
│   │   │   ├── PromptRegistry.jsx
│   │   │   └── Experiments.jsx
│   │   ├── api.js
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── vercel.json
│   └── package.json
└── render.yaml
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

### 2. Frontend (React + Vite + Tailwind)

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

## Deployment

### Backend on Render
1. Push this repository to GitHub.
2. Create a new **Blueprint** or **Web Service** on Render using `render.yaml` (root directory: `backend`, start command: `uvicorn app.main:app --host 0.0.0.0 --port $PORT`).
3. Set `GEMINI_API_KEY` (optional) and `CORS_ORIGINS` (your Vercel domain) in Render environment variables.

### Frontend on Vercel
1. Import the repository in Vercel with **Root Directory** set to `frontend` and framework preset **Vite**.
2. Set environment variable `VITE_API_URL` to your deployed Render backend URL (e.g. `https://promptops-backend.onrender.com`).
3. Deploy — `frontend/vercel.json` handles SPA rewrites automatically.
