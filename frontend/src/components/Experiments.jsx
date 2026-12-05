import { useEffect, useMemo, useState } from "react";
import { api } from "../api";

function ValidationPill({ status }) {
  const styles = {
    valid: "border-emerald-200 bg-emerald-50 text-emerald-700",
    repaired: "border-amber-200 bg-amber-50 text-amber-700",
    failed: "border-rose-200 bg-rose-50 text-rose-700",
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
        styles[status] || "border-slate-200 bg-slate-50 text-slate-700"
      }`}
    >
      {status}
    </span>
  );
}

export default function Experiments({ prompts, modelsConfig, onCompleted }) {
  const [subTab, setSubTab] = useState("compare");

  // Flatten all prompt versions for clean dropdown selection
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

  // Comparison state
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

  // Regression state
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Experiments &amp; Regression</h2>
          <p className="text-sm text-slate-500">
            Compare prompt versions side by side and run repeatable schema regression checks.
          </p>
        </div>

        <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => setSubTab("compare")}
            className={`rounded px-3 py-1.5 text-xs font-medium ${
              subTab === "compare"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Side-by-Side Comparison
          </button>
          <button
            type="button"
            onClick={() => setSubTab("regression")}
            className={`rounded px-3 py-1.5 text-xs font-medium ${
              subTab === "regression"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Regression Suite ({regCases.length} cases)
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </div>
      )}

      {subTab === "compare" ? (
        <div className="space-y-6">
          <form
            onSubmit={handleRunComparison}
            className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Prompt Version A
                </label>
                <select
                  value={versionAId}
                  onChange={(e) => setVersionAId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {allVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Prompt Version B
                </label>
                <select
                  value={versionBId}
                  onChange={(e) => setVersionBId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {allVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Task Type</label>
                <select
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {(modelsConfig.task_types || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Model</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                >
                  {(modelsConfig.models || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {combinedVars.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {combinedVars.map((varName) => (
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
                      className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-slate-900 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Shared Test Instructions
              </label>
              <textarea
                rows={3}
                required
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full rounded-md border border-slate-300 p-2.5 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={runningExp || !versionAId || !versionBId}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {runningExp ? "Running Comparison..." : "Run Comparison"}
            </button>
          </form>

          {expResult && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] text-slate-500">Faster Version</p>
                  <p className="text-sm font-semibold text-slate-900">
                    Version {expResult.comparison.faster_version}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Latency Delta (B - A)</p>
                  <p className="font-mono text-sm font-semibold text-slate-900">
                    {expResult.comparison.latency_diff_ms > 0 ? "+" : ""}
                    {expResult.comparison.latency_diff_ms} ms
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Token Delta (B - A)</p>
                  <p className="font-mono text-sm font-semibold text-slate-900">
                    {expResult.comparison.token_diff > 0 ? "+" : ""}
                    {expResult.comparison.token_diff}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Cost Delta (B - A)</p>
                  <p className="font-mono text-sm font-semibold text-slate-900">
                    ${expResult.comparison.cost_diff.toFixed(6)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {[
                  { label: "Version A", data: expResult.version_a },
                  { label: "Version B", data: expResult.version_b },
                ].map(({ label, data }) => (
                  <div key={label} className="rounded-lg border border-slate-200 bg-white p-4">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {label}: {data.prompt_name} (v{data.prompt_version})
                        </p>
                        <p className="font-mono text-xs text-slate-500">
                          {data.provider}/{data.model} • {data.latency_ms} ms • $
                          {data.estimated_cost.toFixed(6)} •{" "}
                          {data.input_tokens + data.output_tokens} tok
                        </p>
                      </div>
                      <ValidationPill status={data.validation_status} />
                    </div>
                    <pre className="mt-3 max-h-80 overflow-auto rounded bg-slate-50 p-3 font-mono text-xs text-slate-800">
                      {data.output ? JSON.stringify(data.output, null, 2) : data.raw_output}
                    </pre>
                  </div>
                ))}
              </div>
            </div>
          )}

          {expHistory.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-semibold text-slate-900">Recent Comparisons</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Task</th>
                      <th className="px-4 py-2">Version A</th>
                      <th className="px-4 py-2">Version B</th>
                      <th className="px-4 py-2">Latency A vs B</th>
                      <th className="px-4 py-2">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {expHistory.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-2 font-medium text-slate-900">{item.task_type}</td>
                        <td className="px-4 py-2 text-slate-700">
                          {item.version_a.prompt_name} v{item.version_a.prompt_version} (
                          {item.version_a.validation_status})
                        </td>
                        <td className="px-4 py-2 text-slate-700">
                          {item.version_b.prompt_name} v{item.version_b.prompt_version} (
                          {item.version_b.validation_status})
                        </td>
                        <td className="px-4 py-2 font-mono text-slate-600">
                          {item.version_a.latency_ms} ms vs {item.version_b.latency_ms} ms
                        </td>
                        <td className="px-4 py-2 text-slate-500">{item.created_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <form
            onSubmit={handleRunRegression}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-5 md:grid-cols-4 md:items-end"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Prompt Version Under Test
              </label>
              <select
                value={regVersionId}
                onChange={(e) => setRegVersionId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-slate-900 focus:outline-none"
              >
                {allVersions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Model</label>
              <select
                value={regModel}
                onChange={(e) => setRegModel(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-slate-900 focus:outline-none"
              >
                {(modelsConfig.models || []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Task Filter (optional)
              </label>
              <select
                value={regTaskFilter}
                onChange={(e) => setRegTaskFilter(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-slate-900 focus:outline-none"
              >
                <option value="">All Predefined Cases ({regCases.length})</option>
                {(modelsConfig.task_types || []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <button
                type="submit"
                disabled={runningReg || !regVersionId}
                className="w-full rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {runningReg ? "Running Suite..." : "Run Regression Suite"}
              </button>
            </div>
          </form>

          {regResult && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Valid Output Rate</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">
                    {regResult.pass_rate}%
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Passed Cases</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">
                    {regResult.passed_cases} / {regResult.total_cases}
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Avg Latency</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">
                    {regResult.avg_latency_ms} ms
                  </p>
                </div>
                <div className="rounded border border-slate-200 bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">Total Run Cost</p>
                  <p className="mt-1 text-2xl font-semibold text-slate-900">
                    ${regResult.total_cost.toFixed(6)}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Case</th>
                      <th className="px-3 py-2">Task</th>
                      <th className="px-3 py-2">Provider / Model</th>
                      <th className="px-3 py-2">Latency</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {regResult.results.map((r) => (
                      <tr key={r.case_id}>
                        <td className="px-3 py-2">
                          <p className="font-medium text-slate-900">{r.name}</p>
                          <p className="text-slate-500">{r.instructions.slice(0, 90)}...</p>
                        </td>
                        <td className="px-3 py-2 text-slate-700">{r.task_type}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">
                          {r.provider}/{r.model}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-600">{r.latency_ms} ms</td>
                        <td className="px-3 py-2">
                          <ValidationPill status={r.validation_status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Predefined Regression Test Cases &amp; Past Runs
              </h3>
            </div>
            <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              <div className="p-4">
                <p className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Predefined Cases
                </p>
                <ul className="space-y-2 text-xs">
                  {regCases.map((c) => (
                    <li key={c.case_id} className="rounded border border-slate-200 p-2.5">
                      <div className="flex items-center justify-between font-medium text-slate-900">
                        <span>{c.name}</span>
                        <span className="font-mono text-[11px] text-slate-500">{c.task_type}</span>
                      </div>
                      <p className="mt-1 text-slate-600">{c.instructions}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="p-4">
                <p className="mb-2 text-xs font-semibold uppercase text-slate-500">
                  Recent Regression Runs
                </p>
                {regHistory.length === 0 ? (
                  <p className="text-xs text-slate-500">No regression runs recorded yet.</p>
                ) : (
                  <ul className="space-y-2 text-xs">
                    {regHistory.map((run) => (
                      <li key={run.id} className="rounded border border-slate-200 p-2.5">
                        <div className="flex items-center justify-between font-medium text-slate-900">
                          <span>
                            {run.prompt_name} v{run.prompt_version}
                          </span>
                          <span className="font-mono text-emerald-700">{run.pass_rate}% valid</span>
                        </div>
                        <p className="mt-1 text-slate-500">
                          {run.passed_cases}/{run.total_cases} passed • {run.avg_latency_ms} ms avg •{" "}
                          {run.created_at}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
