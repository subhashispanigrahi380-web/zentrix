import { api } from "../api.js";
import CopyButton from "./CopyButton.js";
import { IconPlay } from "./Icons.js";

const { useEffect, useMemo, useState } = React;
const h = React.createElement;

function ValidationPill({ status }) {
  return h(
    "span",
    { className: `badge ${status || ""}` },
    h("span", { className: "badge-dot" }),
    status
  );
}

export default function Experiments({ prompts, modelsConfig, onCompleted }) {
  const [subTab, setSubTab] = useState("compare");

  const allVersions = useMemo(() => {
    const items = [];
    for (const p of prompts) {
      for (const v of p.versions || []) {
        items.push({
          id: v.id,
          promptId: p.id,
          promptName: p.name,
          taskType: p.task_type,
          version: v.version,
          variables: v.variables || [],
          label: `${p.name} · v${v.version} (${p.task_type})`,
        });
      }
    }
    return items;
  }, [prompts]);

  const [versionAId, setVersionAId] = useState("");
  const [versionBId, setVersionBId] = useState("");
  const [taskType, setTaskType] = useState("event_plan");
  const [model, setModel] = useState("auto");
  const [instructions, setInstructions] = useState(
    "Half-day engineering hackathon on Friday: 9am kickoff, 12pm mentor checkpoints, 3pm demos and awards."
  );
  const [variables, setVariables] = useState({ audience: "engineers", tone: "concise" });
  const [expResult, setExpResult] = useState(null);
  const [expHistory, setExpHistory] = useState([]);
  const [runningExp, setRunningExp] = useState(false);

  const [regVersionId, setRegVersionId] = useState("");
  const [regModel, setRegModel] = useState("auto");
  const [regTaskFilter, setRegTaskFilter] = useState("");
  const [regCases, setRegCases] = useState([]);
  const [regResult, setRegResult] = useState(null);
  const [regHistory, setRegHistory] = useState([]);
  const [runningReg, setRunningReg] = useState(false);

  const [error, setError] = useState("");

  useEffect(() => {
    if (allVersions.length > 0 && !versionAId) {
      const multi = prompts.find((p) => (p.versions || []).length >= 2);
      if (multi) {
        setVersionAId(String(multi.versions[1].id));
        setVersionBId(String(multi.versions[0].id));
        setTaskType(multi.task_type);
        setRegVersionId(String(multi.versions[0].id));
      } else {
        setVersionAId(String(allVersions[0].id));
        setVersionBId(String(allVersions[Math.min(1, allVersions.length - 1)].id));
        setTaskType(allVersions[0].taskType);
        setRegVersionId(String(allVersions[0].id));
      }
    }
  }, [allVersions, prompts, versionAId]);

  useEffect(() => {
    Promise.all([api.getExperiments(), api.getRegressionCases(), api.getRegressionRuns()])
      .then(([exps, cases, runs]) => {
        setExpHistory(exps);
        setRegCases(cases);
        setRegHistory(runs);
      })
      .catch(() => {});
  }, []);

  const combinedVars = useMemo(() => {
    const a = allVersions.find((v) => String(v.id) === String(versionAId));
    const b = allVersions.find((v) => String(v.id) === String(versionBId));
    return Array.from(new Set([...(a?.variables || []), ...(b?.variables || [])]));
  }, [allVersions, versionAId, versionBId]);

  const handleRunComparison = async (e) => {
    e.preventDefault();
    setRunningExp(true);
    setError("");
    try {
      const data = await api.runExperiment({
        instructions,
        task_type: taskType,
        model,
        version_a_id: Number(versionAId),
        version_b_id: Number(versionBId),
        variables,
      });
      setExpResult(data);
      const updated = await api.getExperiments();
      setExpHistory(updated);
      onCompleted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningExp(false);
    }
  };

  const handleRunRegression = async (e) => {
    e.preventDefault();
    setRunningReg(true);
    setError("");
    try {
      const data = await api.runRegression({
        prompt_version_id: Number(regVersionId),
        model: regModel,
        task_type: regTaskFilter || null,
      });
      setRegResult(data);
      const runs = await api.getRegressionRuns();
      setRegHistory(runs);
      onCompleted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningReg(false);
    }
  };

  return h(
    "div",
    { className: "stack-lg" },
    h(
      "div",
      { className: "page-header" },
      h(
        "div",
        null,
        h("h2", { className: "page-title" }, "Experiments & Regression"),
        h(
          "p",
          { className: "page-subtitle" },
          "Compare prompt versions side by side and run repeatable schema regression suites."
        )
      ),
      h(
        "div",
        { className: "segmented" },
        h(
          "button",
          {
            type: "button",
            className: `segmented-btn ${subTab === "compare" ? "active" : ""}`,
            onClick: () => setSubTab("compare"),
          },
          "Side-by-Side Comparison"
        ),
        h(
          "button",
          {
            type: "button",
            className: `segmented-btn ${subTab === "regression" ? "active" : ""}`,
            onClick: () => setSubTab("regression"),
          },
          `Regression Suite (${regCases.length})`
        )
      )
    ),
    error ? h("div", { className: "alert error" }, error) : null,
    subTab === "compare"
      ? h(
          "div",
          { className: "stack-lg" },
          h(
            "form",
            { onSubmit: handleRunComparison, className: "panel" },
            h(
              "div",
              { className: "panel-header" },
              h("h3", { className: "panel-title" }, "A/B Experiment Configuration"),
              h(
                "button",
                {
                  type: "submit",
                  className: "btn btn-primary btn-sm",
                  disabled: runningExp || !versionAId || !versionBId,
                },
                h(IconPlay, { size: 12 }),
                runningExp ? "Running..." : "Run Comparison"
              )
            ),
            h(
              "div",
              { className: "panel-pad stack-md" },
              h(
                "div",
                { className: "grid-4" },
                h(
                  "div",
                  { className: "field" },
                  h("label", { className: "field-label" }, "Version A"),
                  h(
                    "select",
                    {
                      className: "select",
                      value: versionAId,
                      onChange: (e) => setVersionAId(e.target.value),
                    },
                    allVersions.map((v) => h("option", { key: v.id, value: v.id }, v.label))
                  )
                ),
                h(
                  "div",
                  { className: "field" },
                  h("label", { className: "field-label" }, "Version B"),
                  h(
                    "select",
                    {
                      className: "select",
                      value: versionBId,
                      onChange: (e) => setVersionBId(e.target.value),
                    },
                    allVersions.map((v) => h("option", { key: v.id, value: v.id }, v.label))
                  )
                ),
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
                      h("option", { key: t.id, value: t.id }, t.label)
                    )
                  )
                ),
                h(
                  "div",
                  { className: "field" },
                  h("label", { className: "field-label" }, "Model"),
                  h(
                    "select",
                    {
                      className: "select",
                      value: model,
                      onChange: (e) => setModel(e.target.value),
                    },
                    (modelsConfig.models || []).map((m) =>
                      h("option", { key: m.id, value: m.id }, m.label)
                    )
                  )
                )
              ),
              combinedVars.length > 0
                ? h(
                    "div",
                    { className: "grid-3" },
                    combinedVars.map((varName) =>
                      h(
                        "div",
                        { key: varName, className: "field" },
                        h("label", { className: "mono", style: { fontSize: "11px" } }, `{{${varName}}}`),
                        h("input", {
                          type: "text",
                          className: "input",
                          value: variables[varName] || "",
                          onChange: (e) =>
                            setVariables((prev) => ({ ...prev, [varName]: e.target.value })),
                        })
                      )
                    )
                  )
                : null,
              h(
                "div",
                { className: "field" },
                h("label", { className: "field-label" }, "Shared Test Instructions"),
                h("textarea", {
                  rows: 3,
                  required: true,
                  className: "textarea",
                  value: instructions,
                  onChange: (e) => setInstructions(e.target.value),
                })
              )
            )
          ),
          expResult
            ? h(
                "div",
                { className: "stack-md" },
                h(
                  "div",
                  { className: "telemetry-strip", style: { background: "var(--bg-surface)" } },
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Faster Version"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `Version ${expResult.comparison.faster_version}`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Latency Delta (B - A)"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `${expResult.comparison.latency_diff_ms > 0 ? "+" : ""}${expResult.comparison.latency_diff_ms} ms`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Token Delta (B - A)"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `${expResult.comparison.token_diff > 0 ? "+" : ""}${expResult.comparison.token_diff}`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Cost Delta (B - A)"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `$${expResult.comparison.cost_diff.toFixed(6)}`
                    )
                  )
                ),
                h(
                  "div",
                  { className: "grid-2" },
                  [
                    { label: "Version A", data: expResult.version_a },
                    { label: "Version B", data: expResult.version_b },
                  ].map(({ label, data }) => {
                    const outText = data.output
                      ? JSON.stringify(data.output, null, 2)
                      : data.raw_output;
                    return h(
                      "div",
                      { key: label, className: "panel" },
                      h(
                        "div",
                        { className: "panel-header" },
                        h(
                          "div",
                          null,
                          h(
                            "p",
                            { className: "panel-title" },
                            `${label} · ${data.prompt_name} (v${data.prompt_version})`
                          ),
                          h(
                            "p",
                            { className: "mono panel-meta", style: { marginTop: "2px" } },
                            `${data.provider}/${data.model} · ${data.latency_ms} ms · $${data.estimated_cost.toFixed(6)} · ${data.input_tokens + data.output_tokens} tok`
                          )
                        ),
                        h(
                          "div",
                          { className: "row" },
                          h(ValidationPill, { status: data.validation_status }),
                          h(CopyButton, { text: outText })
                        )
                      ),
                      h(
                        "div",
                        { className: "panel-pad" },
                        h("pre", { className: "code-block" }, outText)
                      )
                    );
                  })
                )
              )
            : null,
          expHistory.length > 0
            ? h(
                "div",
                { className: "panel" },
                h(
                  "div",
                  { className: "panel-header" },
                  h("h3", { className: "panel-title" }, "Recent Comparisons")
                ),
                h(
                  "div",
                  { className: "table-wrap" },
                  h(
                    "table",
                    null,
                    h(
                      "thead",
                      null,
                      h(
                        "tr",
                        null,
                        h("th", null, "Task"),
                        h("th", null, "Version A"),
                        h("th", null, "Version B"),
                        h("th", { className: "num-col" }, "Latency A vs B"),
                        h("th", null, "Created")
                      )
                    ),
                    h(
                      "tbody",
                      null,
                      expHistory.map((item) =>
                        h(
                          "tr",
                          { key: item.id },
                          h("td", { className: "mono" }, item.task_type),
                          h(
                            "td",
                            null,
                            `${item.version_a.prompt_name} v${item.version_a.prompt_version} (${item.version_a.validation_status})`
                          ),
                          h(
                            "td",
                            null,
                            `${item.version_b.prompt_name} v${item.version_b.prompt_version} (${item.version_b.validation_status})`
                          ),
                          h(
                            "td",
                            { className: "mono num-col" },
                            `${item.version_a.latency_ms} ms vs ${item.version_b.latency_ms} ms`
                          ),
                          h("td", { className: "mono panel-meta" }, item.created_at)
                        )
                      )
                    )
                  )
                )
              )
            : null
        )
      : h(
          "div",
          { className: "stack-lg" },
          h(
            "form",
            { onSubmit: handleRunRegression, className: "panel" },
            h(
              "div",
              { className: "panel-header" },
              h("h3", { className: "panel-title" }, "Regression Suite Runner"),
              h(
                "button",
                {
                  type: "submit",
                  className: "btn btn-primary btn-sm",
                  disabled: runningReg || !regVersionId,
                },
                h(IconPlay, { size: 12 }),
                runningReg ? "Running Suite..." : "Run Regression Suite"
              )
            ),
            h(
              "div",
              { className: "panel-pad grid-3" },
              h(
                "div",
                { className: "field" },
                h("label", { className: "field-label" }, "Prompt Version Under Test"),
                h(
                  "select",
                  {
                    className: "select",
                    value: regVersionId,
                    onChange: (e) => setRegVersionId(e.target.value),
                  },
                  allVersions.map((v) => h("option", { key: v.id, value: v.id }, v.label))
                )
              ),
              h(
                "div",
                { className: "field" },
                h("label", { className: "field-label" }, "Model"),
                h(
                  "select",
                  {
                    className: "select",
                    value: regModel,
                    onChange: (e) => setRegModel(e.target.value),
                  },
                  (modelsConfig.models || []).map((m) =>
                    h("option", { key: m.id, value: m.id }, m.label)
                  )
                )
              ),
              h(
                "div",
                { className: "field" },
                h("label", { className: "field-label" }, "Task Filter (optional)"),
                h(
                  "select",
                  {
                    className: "select",
                    value: regTaskFilter,
                    onChange: (e) => setRegTaskFilter(e.target.value),
                  },
                  h("option", { value: "" }, `All Predefined Cases (${regCases.length})`),
                  (modelsConfig.task_types || []).map((t) =>
                    h("option", { key: t.id, value: t.id }, t.label)
                  )
                )
              )
            )
          ),
          regResult
            ? h(
                "div",
                { className: "panel" },
                h(
                  "div",
                  { className: "panel-header" },
                  h(
                    "h3",
                    { className: "panel-title" },
                    `Suite Results · ${regResult.prompt_name} v${regResult.prompt_version}`
                  ),
                  h("span", { className: "badge valid" }, `${regResult.pass_rate}% valid`)
                ),
                h(
                  "div",
                  { className: "kpi-strip", style: { border: "none", borderBottom: "1px solid var(--border)", borderRadius: 0 } },
                  h(
                    "div",
                    { className: "kpi-cell" },
                    h("span", { className: "kpi-label" }, "Valid Output Rate"),
                    h("p", { className: "kpi-value" }, `${regResult.pass_rate}%`)
                  ),
                  h(
                    "div",
                    { className: "kpi-cell" },
                    h("span", { className: "kpi-label" }, "Passed Cases"),
                    h("p", { className: "kpi-value" }, `${regResult.passed_cases} / ${regResult.total_cases}`)
                  ),
                  h(
                    "div",
                    { className: "kpi-cell" },
                    h("span", { className: "kpi-label" }, "Avg Latency"),
                    h("p", { className: "kpi-value" }, `${regResult.avg_latency_ms} ms`)
                  ),
                  h(
                    "div",
                    { className: "kpi-cell" },
                    h("span", { className: "kpi-label" }, "Total Run Cost"),
                    h("p", { className: "kpi-value" }, `$${regResult.total_cost.toFixed(6)}`)
                  )
                ),
                h(
                  "div",
                  { className: "table-wrap" },
                  h(
                    "table",
                    null,
                    h(
                      "thead",
                      null,
                      h(
                        "tr",
                        null,
                        h("th", null, "Case"),
                        h("th", null, "Task"),
                        h("th", null, "Provider / Model"),
                        h("th", { className: "num-col" }, "Latency"),
                        h("th", null, "Status")
                      )
                    ),
                    h(
                      "tbody",
                      null,
                      regResult.results.map((r) =>
                        h(
                          "tr",
                          { key: r.case_id },
                          h(
                            "td",
                            null,
                            h("div", { style: { fontWeight: 500, color: "var(--text)" } }, r.name),
                            h(
                              "div",
                              { className: "panel-meta" },
                              `${r.instructions.slice(0, 90)}...`
                            )
                          ),
                          h("td", { className: "mono" }, r.task_type),
                          h("td", { className: "mono" }, `${r.provider}/${r.model}`),
                          h("td", { className: "mono num-col" }, `${r.latency_ms} ms`),
                          h("td", null, h(ValidationPill, { status: r.validation_status }))
                        )
                      )
                    )
                  )
                )
              )
            : null,
          h(
            "div",
            { className: "grid-2" },
            h(
              "div",
              { className: "panel" },
              h(
                "div",
                { className: "panel-header" },
                h("h3", { className: "panel-title" }, "Predefined Test Cases"),
                h("span", { className: "panel-meta" }, `${regCases.length} cases`)
              ),
              h(
                "div",
                { className: "panel-pad stack-sm" },
                regCases.map((c) =>
                  h(
                    "div",
                    { key: c.case_id, className: "inset-box" },
                    h(
                      "div",
                      { className: "row-between" },
                      h("span", { style: { fontWeight: 500, fontSize: "12.5px" } }, c.name),
                      h("span", { className: "tag mono" }, c.task_type)
                    ),
                    h("p", { className: "panel-meta", style: { margin: "4px 0 0" } }, c.instructions)
                  )
                )
              )
            ),
            h(
              "div",
              { className: "panel" },
              h(
                "div",
                { className: "panel-header" },
                h("h3", { className: "panel-title" }, "Recent Regression Runs")
              ),
              h(
                "div",
                { className: "panel-pad stack-sm" },
                regHistory.length === 0
                  ? h("div", { className: "empty-state", style: { padding: "24px 12px" } }, "No regression runs recorded yet.")
                  : regHistory.map((run) =>
                      h(
                        "div",
                        { key: run.id, className: "inset-box" },
                        h(
                          "div",
                          { className: "row-between" },
                          h(
                            "span",
                            { style: { fontWeight: 500, fontSize: "12.5px" } },
                            `${run.prompt_name} v${run.prompt_version}`
                          ),
                          h("span", { className: "badge valid" }, `${run.pass_rate}% valid`)
                        ),
                        h(
                          "p",
                          { className: "mono panel-meta", style: { margin: "4px 0 0" } },
                          `${run.passed_cases}/${run.total_cases} passed · ${run.avg_latency_ms} ms avg · ${run.created_at}`
                        )
                      )
                    )
              )
            )
          )
        )
  );
}
