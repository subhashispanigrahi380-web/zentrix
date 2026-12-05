import { useEffect, useMemo, useState } from "react";
import { api } from "../api";

const SAMPLE_INSTRUCTIONS = {
  summary:
    "Payment webhook latency spiked to 4.2s at 09:15 UTC after index migration; rolled back migration, traffic stabilized in 6 minutes. Need load benchmark before retry.",
  email_draft:
    "Tell our pilot customer Meridian Labs that the export API fix is deployed to staging and ready for their QA review tomorrow morning.",
  task_breakdown:
    "Build a rate-limited CSV export endpoint with async job status polling and download expiry after 24 hours.",
  event_plan:
    "Organize a 3-hour campus AI builder workshop on Saturday at 10am for 60 students: intro talk, live API lab, mini project demos, and snacks.",
};

export default function Playground({ prompts, modelsConfig, onGenerationComplete }) {
  const [taskType, setTaskType] = useState("event_plan");
  const [model, setModel] = useState("auto");
  const [selectedPromptId, setSelectedPromptId] = useState("");
  const [selectedVersionId, setSelectedVersionId] = useState("");
  const [instructions, setInstructions] = useState(SAMPLE_INSTRUCTIONS.event_plan);
  const [variables, setVariables] = useState({ audience: "engineering students", tone: "clear" });
  const [useCache, setUseCache] = useState(true);

  const [loading, setLoading] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [result, setResult] = useState(null);
  const [schemaPreview, setSchemaPreview] = useState(null);
  const [showSchema, setShowSchema] = useState(false);
  const [error, setError] = useState("");
  const [cacheNotice, setCacheNotice] = useState("");

  const selectedPrompt = useMemo(
    () => prompts.find((p) => String(p.id) === String(selectedPromptId)) || null,
    [prompts, selectedPromptId]
  );

  const selectedVersion = useMemo(() => {
    if (!selectedPrompt) return null;
    return (
      selectedPrompt.versions.find((v) => String(v.id) === String(selectedVersionId)) ||
      selectedPrompt.versions[0] ||
      null
    );
  }, [selectedPrompt, selectedVersionId]);

  useEffect(() => {
    if (!selectedPromptId && prompts.length > 0) {
      const first = prompts[0];
      setSelectedPromptId(String(first.id));
      setSelectedVersionId(String(first.latest_version_id));
      setTaskType(first.task_type);
      setInstructions(SAMPLE_INSTRUCTIONS[first.task_type] || SAMPLE_INSTRUCTIONS.summary);
    }
  }, [prompts, selectedPromptId]);

  useEffect(() => {
    let active = true;
    api
      .getSchema(taskType)
      .then((schema) => {
        if (active) setSchemaPreview(schema);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [taskType]);

  const handlePromptChange = (promptId) => {
    setSelectedPromptId(promptId);
    if (!promptId) {
      setSelectedVersionId("");
      return;
    }
    const found = prompts.find((p) => String(p.id) === String(promptId));
    if (found) {
      setSelectedVersionId(String(found.latest_version_id));
      setTaskType(found.task_type);
    }
  };

  const handleGenerate = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setStreamText("");
    setCacheNotice("");
    try {
      const payload = {
        instructions,
        task_type: taskType,
        model,
        prompt_version_id: selectedVersion ? selectedVersion.id : null,
        variables,
        use_cache: useCache,
      };
      const data = await api.generate(payload);
      setResult(data);
      onGenerationComplete?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleStreamPreview = async () => {
    setStreaming(true);
    setError("");
    setStreamText("");
    try {
      await api.streamGenerate(
        {
          instructions,
          task_type: taskType,
          model,
          prompt_version_id: selectedVersion ? selectedVersion.id : null,
          variables,
          use_cache: false,
        },
        (chunk) => setStreamText((prev) => prev + chunk)
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setStreaming(false);
    }
  };

  const handleClearCache = async () => {
    await api.clearCache();
    setCacheNotice("In-memory TTL cache cleared.");
  };

  const activeVariables = selectedVersion?.variables || [];
  const statusStyles = {
    valid: "border-emerald-200 bg-emerald-50 text-emerald-700",
    repaired: "border-amber-200 bg-amber-50 text-amber-700",
    failed: "border-rose-200 bg-rose-50 text-rose-700",
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <form
        onSubmit={handleGenerate}
        className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Generation Playground</h2>
          <button
            type="button"
            onClick={() =>
              setInstructions(SAMPLE_INSTRUCTIONS[taskType] || SAMPLE_INSTRUCTIONS.summary)
            }
            className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
          >
            Load sample brief
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Task Type</label>
            <select
              value={taskType}
              onChange={(e) => setTaskType(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {(modelsConfig.task_types || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} ({t.complexity})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Model / Router</label>
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              {(modelsConfig.models || []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {!m.available && m.provider === "gemini" ? " (falls back to mock)" : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Prompt Template</label>
            <select
              value={selectedPromptId}
              onChange={(e) => handlePromptChange(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            >
              <option value="">Direct Prompt (no template)</option>
              {prompts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Prompt Version</label>
            <select
              value={selectedVersionId}
              disabled={!selectedPrompt}
              onChange={(e) => setSelectedVersionId(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:border-slate-900 focus:outline-none"
            >
              {!selectedPrompt ? (
                <option value="">N/A</option>
              ) : (
                selectedPrompt.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.version} — {v.change_note.slice(0, 32)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {activeVariables.length > 0 && (
          <div className="space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3">
            <p className="text-xs font-medium text-slate-700">Template Variables</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeVariables.map((varName) => (
                <div key={varName}>
                  <label className="mb-1 block font-mono text-[11px] text-slate-600">
                    {`{{${varName}}}`}
                  </label>
                  <input
                    type="text"
                    value={variables[varName] || ""}
                    onChange={(e) =>
                      setVariables((prev) => ({ ...prev, [varName]: e.target.value }))
                    }
                    placeholder={`Enter ${varName}`}
                    className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-slate-700">
            User Instructions
          </label>
          <textarea
            rows={5}
            required
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Paste messy notes, an event brief, or instructions..."
            className="w-full rounded-md border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div className="flex items-center justify-between text-xs text-slate-600">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={useCache}
              onChange={(e) => setUseCache(e.target.checked)}
              className="rounded border-slate-300"
            />
            Enable in-memory TTL cache
          </label>
          <button
            type="button"
            onClick={handleClearCache}
            className="text-slate-600 underline hover:text-slate-900"
          >
            Clear cache
          </button>
        </div>

        {cacheNotice && <p className="text-xs text-emerald-700">{cacheNotice}</p>}
        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={loading || streaming}
            className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? "Generating..." : "Generate"}
          </button>
          <button
            type="button"
            disabled={loading || streaming || !instructions.trim()}
            onClick={handleStreamPreview}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {streaming ? "Streaming..." : "Stream Text"}
          </button>
          <button
            type="button"
            onClick={() => setShowSchema((prev) => !prev)}
            className="ml-auto text-xs font-medium text-slate-600 underline hover:text-slate-900"
          >
            {showSchema ? "Hide JSON Schema" : "View JSON Schema"}
          </button>
        </div>
      </form>

      <div className="space-y-4 lg:col-span-7">
        {showSchema && schemaPreview && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
              Expected Pydantic Schema ({taskType})
            </p>
            <pre className="max-h-52 overflow-auto font-mono text-xs text-slate-700">
              {JSON.stringify(schemaPreview, null, 2)}
            </pre>
          </div>
        )}

        {streamText && (
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Streaming Text Output</h3>
              <span className="text-xs text-slate-500">Plain text stream</span>
            </div>
            <p className="whitespace-pre-wrap text-sm text-slate-800">{streamText}</p>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Structured Output</h3>
              <p className="text-xs text-slate-500">
                {result ? result.routing_reason : "Run Generate to validate JSON output against Pydantic."}
              </p>
            </div>
            {result && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                    statusStyles[result.validation_status] || "border-slate-200 bg-slate-50"
                  }`}
                >
                  JSON: {result.validation_status}
                </span>
                {result.cache_hit && (
                  <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                    Cache Hit
                  </span>
                )}
                {result.fallback_used && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                    Mock Fallback
                  </span>
                )}
              </div>
            )}
          </div>

          {result ? (
            <div className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Provider / Model</p>
                  <p className="mt-0.5 font-mono text-xs font-medium text-slate-900">
                    {result.provider}/{result.model}
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Tokens (In / Out)</p>
                  <p className="mt-0.5 font-mono text-xs font-medium text-slate-900">
                    {result.input_tokens} / {result.output_tokens} (
                    {result.input_tokens + result.output_tokens})
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Latency</p>
                  <p className="mt-0.5 font-mono text-xs font-medium text-slate-900">
                    {result.latency_ms} ms
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5">
                  <p className="text-[11px] text-slate-500">Estimated Cost</p>
                  <p className="mt-0.5 font-mono text-xs font-medium text-slate-900">
                    ${result.estimated_cost.toFixed(6)}
                  </p>
                </div>
              </div>

              {result.validation_error && (
                <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                  {result.validation_error}
                </div>
              )}

              <div>
                <p className="mb-1.5 text-xs font-medium text-slate-600">
                  Validated JSON Response (retries: {result.retry_count})
                </p>
                <pre className="max-h-96 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800">
                  {result.output
                    ? JSON.stringify(result.output, null, 2)
                    : result.raw_output}
                </pre>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-500">
              Select a task type, model, and prompt version on the left, then click <strong>Generate</strong>.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
