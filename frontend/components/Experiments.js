import { api } from "../api.js";
import CopyButton from "./CopyButton.js";

const { useEffect, useMemo, useState } = React;
const h = React.createElement;

function ValidationPill({ status }) {
  return h("span", { className: `badge ${status || ""}` }, status);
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
          label: `${p.name} — v${v.version} (${p.task_type})`,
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
    { className: "stack" },
    h(
      "div",
      { className: "section-header" },
      h(
        "div",
        null,
        h("h2", { className: "section-title" }, "Experiments & Regression"),
        h(
          "p",
          { className: "section-subtitle" },
          "Compare prompt versions side by side and run repeatable schema regression checks."
        )
      ),
      h(
        "div",
        { className: "subtabs" },
        h(
          "button",
          {
            type: "button",
            className: `subtab-btn ${subTab === "compare" ? "active" : ""}`,
            onClick: () => setSubTab("compare"),
          },
          "Side-by-Side Comparison"
        ),
        h(
          "button",
          {
            type: "button",
            className: `subtab-btn ${subTab === "regression" ? "active" : ""}`,
            onClick: () => setSubTab("regression"),
          },
          `Regression Suite (${regCases.length} cases)`
        )
      )
    ),
    error ? h("div", { className: "alert error" }, error) : null,
    subTab === "compare"
      ? h(
          "div",
          { className: "stack" },
          h(
            "form",
            { onSubmit: handleRunComparison, className: "card card-pad stack" },
            h(
              "div",
              { className: "grid-4" },
              h(
                "div",
                { className: "form-group" },
                h("label", { className: "label" }, "Prompt Version A"),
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
                { className: "form-group" },
                h("label", { className: "label" }, "Prompt Version B"),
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
                { className: "form-group" },
                h("label", { className: "label" }, "Task Type"),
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
                { className: "form-group" },
                h("label", { className: "label" }, "Model"),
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
                      { key: varName, className: "form-group" },
                      h("label", { className: "mono" }, `{{${varName}}}`),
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
              { className: "form-group" },
              h("label", { className: "label" }, "Shared Test Instructions"),
              h("textarea", {
                rows: 3,
                required: true,
                className: "textarea",
                value: instructions,
                onChange: (e) => setInstructions(e.target.value),
              })
            ),
            h(
              "div",
              null,
              h(
                "button",
                {
                  type: "submit",
                  className: "btn btn-primary",
                  disabled: runningExp || !versionAId || !versionBId,
                },
                runningExp ? "Running Comparison..." : "Run Comparison"
              )
            )
          ),
          expResult
            ? h(
                "div",
                { className: "stack" },
                h(
                  "div",
                  { className: "grid-4" },
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Faster Version"),
                    h(
                      "p",
                      { className: "mini-stat-value" },
                      `Version ${expResult.comparison.faster_version}`
                    )
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Latency Delta (B - A)"),
                    h(
                      "p",
                      { className: "mini-stat-value" },
                      `${expResult.comparison.latency_diff_ms > 0 ? "+" : ""}${expResult.comparison.latency_diff_ms} ms`
                    )
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Token Delta (B - A)"),
                    h(
                      "p",
                      { className: "mini-stat-value" },
                      `${expResult.comparison.token_diff > 0 ? "+" : ""}${expResult.comparison.token_diff}`
                    )
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Cost Delta (B - A)"),
                    h(
                      "p",
                      { className: "mini-stat-value" },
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
                  ].map(({ label, data }) =>
                    h(
                      "div",
                      { key: label, className: "card card-pad stack" },
                      h(
                        "div",
                        { className: "section-header" },
                        h(
                          "div",
                          null,
                          h(
                            "p",
                            { className: "card-title" },
                            `${label}: ${data.prompt_name} (v${data.prompt_version})`
                          ),
                          h(
                            "p",
                            { className: "mono metric-sub" },
                            `${data.provider}/${data.model} • ${data.latency_ms} ms • $${data.estimated_cost.toFixed(6)} • ${data.input_tokens + data.output_tokens} tok`
                          )
                        ),
                        h(
                          "div",
                          { className: "row-actions" },
                          h(ValidationPill, { status: data.validation_status }),
                          h(CopyButton, {
                            text: data.output
                              ? JSON.stringify(data.output, null, 2)
                              : data.raw_output,
                          })
                        )
                      ),
                      h(
                        "pre",
                        { className: "code-box" },
                        data.output ? JSON.stringify(data.output, null, 2) : data.raw_output
                      )
                    )
                  )
                )
              )
            : null,
          expHistory.length > 0
            ? h(
                "div",
                { className: "card" },
                h(
                  "div",
                  { className: "card-header" },
                  h("h3", { className: "card-title" }, "Recent Comparisons")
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
                        h("th", null, "Latency A vs B"),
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
                          h("td", null, h("strong", null, item.task_type)),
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
                            { className: "mono" },
                            `${item.version_a.latency_ms} ms vs ${item.version_b.latency_ms} ms`
                          ),
                          h("td", { className: "metric-sub" }, item.created_at)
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
          { className: "stack" },
          h(
            "form",
            { onSubmit: handleRunRegression, className: "card card-pad grid-4" },
            h(
              "div",
              { className: "form-group" },
              h("label", { className: "label" }, "Prompt Version Under Test"),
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
              { className: "form-group" },
              h("label", { className: "label" }, "Model"),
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
              { className: "form-group" },
              h("label", { className: "label" }, "Task Filter (optional)"),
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
            ),
            h(
              "div",
              { className: "form-group", style: { justifyContent: "flex-end" } },
              h(
                "button",
                {
                  type: "submit",
                  className: "btn btn-primary",
                  disabled: runningReg || !regVersionId,
                },
                runningReg ? "Running Suite..." : "Run Regression Suite"
              )
            )
          ),
          regResult
            ? h(
                "div",
                { className: "card card-pad stack" },
                h(
                  "div",
                  { className: "grid-4" },
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Valid Output Rate"),
                    h("p", { className: "metric-value" }, `${regResult.pass_rate}%`)
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Passed Cases"),
                    h(
                      "p",
                      { className: "metric-value" },
                      `${regResult.passed_cases} / ${regResult.total_cases}`
                    )
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Avg Latency"),
                    h("p", { className: "metric-value" }, `${regResult.avg_latency_ms} ms`)
                  ),
                  h(
                    "div",
                    { className: "mini-stat" },
                    h("p", { className: "mini-stat-label" }, "Total Run Cost"),
                    h("p", { className: "metric-value" }, `$${regResult.total_cost.toFixed(6)}`)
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
                        h("th", null, "Latency"),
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
                            h("strong", null, r.name),
                            h(
                              "div",
                              { className: "metric-sub" },
                              `${r.instructions.slice(0, 90)}...`
                            )
                          ),
                          h("td", null, r.task_type),
                          h("td", { className: "mono" }, `${r.provider}/${r.model}`),
                          h("td", { className: "mono" }, `${r.latency_ms} ms`),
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
            { className: "card" },
            h(
              "div",
              { className: "card-header" },
              h(
                "h3",
                { className: "card-title" },
                "Predefined Regression Test Cases & Past Runs"
              )
            ),
            h(
              "div",
              { className: "grid-2", style: { padding: "16px" } },
              h(
                "div",
                { className: "stack" },
                h("span", { className: "metric-label" }, "Predefined Cases"),
                regCases.map((c) =>
                  h(
                    "div",
                    { key: c.case_id, className: "muted-box" },
                    h(
                      "div",
                      { className: "section-header" },
                      h("strong", { style: { fontSize: "12px" } }, c.name),
                      h("span", { className: "mono" }, c.task_type)
                    ),
                    h("p", { className: "metric-sub", style: { marginTop: "4px" } }, c.instructions)
                  )
                )
              ),
              h(
                "div",
                { className: "stack" },
                h("span", { className: "metric-label" }, "Recent Regression Runs"),
                regHistory.length === 0
                  ? h("p", { className: "metric-sub" }, "No regression runs recorded yet.")
                  : regHistory.map((run) =>
                      h(
                        "div",
                        { key: run.id, className: "muted-box" },
                        h(
                          "div",
                          { className: "section-header" },
                          h(
                            "strong",
                            { style: { fontSize: "12px" } },
                            `${run.prompt_name} v${run.prompt_version}`
                          ),
                          h("span", { className: "badge valid" }, `${run.pass_rate}% valid`)
                        ),
                        h(
                          "p",
                          { className: "metric-sub", style: { marginTop: "4px" } },
                          `${run.passed_cases}/${run.total_cases} passed • ${run.avg_latency_ms} ms avg • ${run.created_at}`
                        )
                      )
                    )
              )
            )
          )
        )
  );
}
