const API_BASE = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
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
      // ignore parse failure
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
    const response = await fetch(`${API_BASE}/api/generate/stream`, {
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
};
