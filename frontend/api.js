const STORAGE_KEY = "promptops_api_url";

export function getApiBase() {
  const saved = window.localStorage.getItem(STORAGE_KEY) || "";
  if (saved.trim()) {
    return saved.trim().replace(/\/$/, "");
  }
  const configured = window.PROMPTOPS_CONFIG?.API_URL || "";
  if (configured.trim()) {
    return configured.trim().replace(/\/$/, "");
  }
  if (
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") &&
    ["5173", "3000", "5500", "8080"].includes(window.location.port)
  ) {
    return "http://127.0.0.1:8000";
  }
  return "";
}

export function setSavedApiBase(url) {
  const clean = (url || "").trim().replace(/\/$/, "");
  if (clean) {
    window.localStorage.setItem(STORAGE_KEY, clean);
  } else {
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

async function request(path, options = {}) {
  const base = getApiBase();
  const response = await fetch(`${base}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
    ...options,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = await response.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  return response.json();
}

export const api = {
  getHealth: () => request("/api/health"),
  getModels: () => request("/api/models"),
  getSchema: (taskType) => request(`/api/schemas/${taskType}`),
  getDashboard: () => request("/api/dashboard"),
  getCacheStats: () => request("/api/cache/stats"),
  clearCache: () => request("/api/cache/clear", { method: "POST" }),

  generate: (payload) =>
    request("/api/generate", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  streamGenerate: async (payload, onChunk) => {
    const base = getApiBase();
    const response = await fetch(`${base}/api/generate/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`Streaming failed (${response.status})`);
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      onChunk(decoder.decode(value, { stream: true }));
    }
  },

  getPrompts: () => request("/api/prompts"),
  createPrompt: (payload) =>
    request("/api/prompts", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePrompt: (promptId, payload) =>
    request(`/api/prompts/${promptId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),
  createPromptVersion: (promptId, payload) =>
    request(`/api/prompts/${promptId}/versions`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getExperiments: () => request("/api/experiments"),
  runExperiment: (payload) =>
    request("/api/experiments", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getRegressionCases: () => request("/api/regression/cases"),
  getRegressionRuns: () => request("/api/regression/runs"),
  runRegression: (payload) =>
    request("/api/regression/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  runBenchmark: (payload) =>
    request("/api/benchmarks/run", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getBenchmarks: () => request("/api/benchmarks"),
  getBenchmarkById: (runId) => request(`/api/benchmarks/${runId}`),
  compareBenchmarks: (runId = null) =>
    request(runId ? `/api/benchmarks/compare?run_id=${runId}` : "/api/benchmarks/compare"),
  getBenchmarkMetrics: () => request("/api/benchmarks/metrics"),
};
