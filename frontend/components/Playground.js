import { api } from "../api.js";
import CopyButton from "./CopyButton.js";
import { IconCode, IconPlay, IconRefresh } from "./Icons.js";

const { useEffect, useMemo, useState } = React;
const h = React.createElement;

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
      const data = await api.generate({
        instructions,
        task_type: taskType,
        model,
        prompt_version_id: selectedVersion ? selectedVersion.id : null,
        variables,
        use_cache: useCache,
      });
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
    setCacheNotice("In-memory / persistent TTL cache cleared.");
  };

  const activeVariables = selectedVersion?.variables || [];
  const formattedOutput = result
    ? result.output
      ? JSON.stringify(result.output, null, 2)
      : result.raw_output
    : "";

  return h(
    "div",
    { className: "stack-lg" },
    h(
      "div",
      { className: "page-header" },
      h(
        "div",
        null,
        h("h2", { className: "page-title" }, "Generation Playground"),
        h(
          "p",
          { className: "page-subtitle" },
          "Execute structured prompts with rule-based model routing, Pydantic validation, and TTL caching."
        )
      ),
      h(
        "button",
        {
          type: "button",
          className: "btn btn-secondary btn-sm",
          onClick: () => setShowSchema((prev) => !prev),
        },
        h(IconCode, { size: 13 }),
        showSchema ? "Hide JSON Schema" : "Inspect JSON Schema"
      )
    ),
    h(
      "div",
      { className: "playground-grid" },
      h(
        "form",
        { onSubmit: handleGenerate, className: "panel" },
        h(
          "div",
          { className: "panel-header" },
          h("h3", { className: "panel-title" }, "Configuration"),
          h(
            "button",
            {
              type: "button",
              className: "btn btn-ghost",
              onClick: () =>
                setInstructions(SAMPLE_INSTRUCTIONS[taskType] || SAMPLE_INSTRUCTIONS.summary),
            },
            "Load sample brief"
          )
        ),
        h(
          "div",
          { className: "panel-pad stack-md" },
          h(
            "div",
            { className: "grid-2" },
            h(
              "div",
              { className: "field" },
              h("label", { className: "field-label" }, "Task Type"),
              h(
                "select",
                {
                  className: "select",
                  value: taskType,
                  onChange: (e) => setTaskType(e.target.value),
                },
                (modelsConfig.task_types || []).map((t) =>
                  h("option", { key: t.id, value: t.id }, `${t.label} (${t.complexity})`)
                )
              )
            ),
            h(
              "div",
              { className: "field" },
              h("label", { className: "field-label" }, "Model / Router"),
              h(
                "select",
                {
                  className: "select",
                  value: model,
                  onChange: (e) => setModel(e.target.value),
                },
                (modelsConfig.models || []).map((m) =>
                  h(
                    "option",
                    { key: m.id, value: m.id },
                    `${m.label}${!m.available && m.provider === "gemini" ? " (fallback)" : ""}`
                  )
                )
              )
            )
          ),
          h(
            "div",
            { className: "grid-2" },
            h(
              "div",
              { className: "field" },
              h("label", { className: "field-label" }, "Prompt Template"),
              h(
                "select",
                {
                  className: "select",
                  value: selectedPromptId,
                  onChange: (e) => handlePromptChange(e.target.value),
                },
                h("option", { value: "" }, "Direct Prompt (no template)"),
                prompts.map((p) => h("option", { key: p.id, value: p.id }, p.name))
              )
            ),
            h(
              "div",
              { className: "field" },
              h("label", { className: "field-label" }, "Prompt Version"),
              h(
                "select",
                {
                  className: "select",
                  value: selectedVersionId,
                  disabled: !selectedPrompt,
                  onChange: (e) => setSelectedVersionId(e.target.value),
                },
                !selectedPrompt
                  ? h("option", { value: "" }, "N/A")
                  : selectedPrompt.versions.map((v) =>
                      h(
                        "option",
                        { key: v.id, value: v.id },
                        `v${v.version} — ${v.change_note.slice(0, 28)}`
                      )
                    )
              )
            )
          ),
          activeVariables.length > 0
            ? h(
                "div",
                { className: "inset-box stack-sm" },
                h("span", { className: "kpi-label" }, "Template Variables"),
                h(
                  "div",
                  { className: "grid-2" },
                  activeVariables.map((varName) =>
                    h(
                      "div",
                      { key: varName, className: "field" },
                      h("label", { className: "mono", style: { fontSize: "11px" } }, `{{${varName}}}`),
                      h("input", {
                        type: "text",
                        className: "input",
                        value: variables[varName] || "",
                        placeholder: `Enter ${varName}`,
                        onChange: (e) =>
                          setVariables((prev) => ({ ...prev, [varName]: e.target.value })),
                      })
                    )
                  )
                )
              )
            : null,
          h(
            "div",
            { className: "field" },
            h("label", { className: "field-label" }, "User Instructions"),
            h("textarea", {
              rows: 5,
              required: true,
              className: "textarea",
              value: instructions,
              placeholder: "Paste messy notes, an event brief, or instructions...",
              onChange: (e) => setInstructions(e.target.value),
            })
          ),
          h(
            "div",
            { className: "row-between" },
            h(
              "label",
              { className: "row", style: { fontSize: "12px", color: "var(--text-muted)", cursor: "pointer" } },
              h("input", {
                type: "checkbox",
                checked: useCache,
                onChange: (e) => setUseCache(e.target.checked),
              }),
              "Use TTL cache"
            ),
            h(
              "button",
              { type: "button", className: "btn btn-ghost", onClick: handleClearCache },
              h(IconRefresh, { size: 12 }),
              "Clear cache"
            )
          ),
          cacheNotice ? h("div", { className: "alert success" }, cacheNotice) : null,
          error ? h("div", { className: "alert error" }, error) : null,
          h(
            "div",
            { className: "row" },
            h(
              "button",
              {
                type: "submit",
                className: "btn btn-primary",
                disabled: loading || streaming,
                style: { flex: 1 },
              },
              h(IconPlay, { size: 13 }),
              loading ? "Generating..." : "Generate"
            ),
            h(
              "button",
              {
                type: "button",
                className: "btn btn-secondary",
                disabled: loading || streaming || !instructions.trim(),
                onClick: handleStreamPreview,
              },
              streaming ? "Streaming..." : "Stream Text"
            )
          )
        )
      ),
      h(
        "div",
        { className: "stack-md" },
        showSchema && schemaPreview
          ? h(
              "div",
              { className: "panel" },
              h(
                "div",
                { className: "panel-header" },
                h("h3", { className: "panel-title" }, `Expected JSON Schema · ${taskType}`),
                h(CopyButton, { text: JSON.stringify(schemaPreview, null, 2), label: "Copy Schema" })
              ),
              h(
                "div",
                { className: "panel-pad" },
                h("pre", { className: "code-block" }, JSON.stringify(schemaPreview, null, 2))
              )
            )
          : null,
        streamText
          ? h(
              "div",
              { className: "panel" },
              h(
                "div",
                { className: "panel-header" },
                h("h3", { className: "panel-title" }, "Streaming Preview"),
                h("span", { className: "panel-meta" }, "Plain-text stream")
              ),
              h(
                "div",
                { className: "panel-pad" },
                h("pre", { className: "code-block" }, streamText)
              )
            )
          : null,
        h(
          "div",
          { className: "panel" },
          h(
            "div",
            { className: "panel-header" },
            h("h3", { className: "panel-title" }, "Structured Output"),
            result
              ? h(
                  "div",
                  { className: "row" },
                  h(
                    "span",
                    { className: `badge ${result.validation_status}` },
                    h("span", { className: "badge-dot" }),
                    `JSON ${result.validation_status}`
                  ),
                  result.cache_hit ? h("span", { className: "tag" }, "cache hit") : null,
                  result.fallback_used ? h("span", { className: "tag amber" }, "mock fallback") : null,
                  h(CopyButton, { text: formattedOutput })
                )
              : h("span", { className: "panel-meta" }, "Awaiting run")
          ),
          result
            ? h(
                "div",
                { className: "panel-pad stack-md" },
                h(
                  "div",
                  { className: "telemetry-strip" },
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Provider / Model"),
                    h("p", { className: "telemetry-value" }, `${result.provider}/${result.model}`)
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Tokens (In / Out)"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `${result.input_tokens} / ${result.output_tokens} (${result.input_tokens + result.output_tokens})`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Latency"),
                    h("p", { className: "telemetry-value" }, `${result.latency_ms} ms`)
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Estimated Cost"),
                    h("p", { className: "telemetry-value" }, `$${result.estimated_cost.toFixed(6)}`)
                  )
                ),
                h(
                  "div",
                  { className: "routing-note" },
                  `${result.routing_reason} · retries: ${result.retry_count}`
                ),
                result.validation_error
                  ? h("div", { className: "alert error" }, result.validation_error)
                  : null,
                h("pre", { className: "code-block" }, formattedOutput)
              )
            : h(
                "div",
                { className: "empty-state" },
                "Configure your task, model, and prompt template on the left, then click Generate."
              )
        )
      )
    )
  );
}
