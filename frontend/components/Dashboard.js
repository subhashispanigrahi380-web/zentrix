import { api } from "../api.js";
import {
  IconClock,
  IconDollar,
  IconPlay,
  IconRefresh,
  IconShieldCheck,
  IconZap,
} from "./Icons.js";

const { useEffect, useState } = React;
const h = React.createElement;

function StatusBadge({ status }) {
  return h(
    "span",
    { className: `badge ${status || ""}` },
    h("span", { className: "badge-dot" }),
    status
  );
}

function MeasurementSourceTag({ source }) {
  if (source === "gemini") {
    return h("span", { className: "badge valid" }, "Real Gemini");
  }
  if (source === "mixed") {
    return h("span", { className: "badge repaired" }, "Gemini + Mock Fallback");
  }
  return h("span", { className: "tag" }, "MockProvider");
}

function ModeMetricsCard({ title, m }) {
  if (!m) return null;
  return h(
    "div",
    { className: "inset-box stack-sm" },
    h(
      "div",
      { className: "row-between" },
      h("span", { className: "panel-title" }, title),
      h(MeasurementSourceTag, { source: m.measurement_source })
    ),
    h(
      "div",
      { className: "grid-2", style: { gap: "8px" } },
      h(
        "div",
        null,
        h("p", { className: "telemetry-label" }, "Avg / P50 / P95 Latency"),
        h(
          "p",
          { className: "telemetry-value" },
          `${m.avg_latency_ms} / ${m.p50_latency_ms} / ${m.p95_latency_ms} ms`
        )
      ),
      h(
        "div",
        null,
        h("p", { className: "telemetry-label" }, "Validation Success"),
        h(
          "p",
          { className: "telemetry-value" },
          `${m.validation_success_rate}% (${m.valid_count + m.repaired_count}/${m.total_requests})`
        )
      ),
      h(
        "div",
        null,
        h("p", { className: "telemetry-label" }, "Tokens & Est. Cost"),
        h(
          "p",
          { className: "telemetry-value" },
          `${m.total_tokens} tok · $${m.total_estimated_cost.toFixed(6)}`
        )
      ),
      h(
        "div",
        null,
        h("p", { className: "telemetry-label" }, "Cache / Fallback / Retry"),
        h(
          "p",
          { className: "telemetry-value" },
          `${m.cache_hit_rate}% / ${m.fallback_rate}% / ${m.retry_rate}%`
        )
      )
    )
  );
}

export default function Dashboard({ onNavigate, storageBackend }) {
  const [stats, setStats] = useState(null);
  const [cacheStats, setCacheStats] = useState(null);
  const [benchMetrics, setBenchMetrics] = useState(null);
  const [benchHistory, setBenchHistory] = useState([]);
  const [benchCompare, setBenchCompare] = useState(null);
  const [selectedRun, setSelectedRun] = useState(null);

  const [benchRequests, setBenchRequests] = useState(10);
  const [benchProvider, setBenchProvider] = useState("mock");
  const [benchUseCache, setBenchUseCache] = useState(false);
  const [runningBench, setRunningBench] = useState(false);
  const [benchError, setBenchError] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    setLoading(true);
    setError("");
    try {
      const [dash, cache, metrics, history, compare] = await Promise.all([
        api.getDashboard(),
        api.getCacheStats(),
        api.getBenchmarkMetrics(),
        api.getBenchmarks(),
        api.compareBenchmarks(),
      ]);
      setStats(dash);
      setCacheStats(cache);
      setBenchMetrics(metrics);
      setBenchHistory(history);
      setBenchCompare(compare);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleRunBenchmark = async (e) => {
    e.preventDefault();
    setRunningBench(true);
    setBenchError("");
    try {
      const run = await api.runBenchmark({
        name: `Routing Benchmark (${benchRequests} reqs)`,
        num_requests: Number(benchRequests),
        routing_mode: "compare",
        provider_mode: benchProvider,
        use_cache: benchUseCache,
      });
      setSelectedRun(run);
      await loadDashboard();
    } catch (err) {
      setBenchError(err.message);
    } finally {
      setRunningBench(false);
    }
  };

  const handleInspectRun = async (runId) => {
    setBenchError("");
    try {
      const details = await api.getBenchmarkById(runId);
      setSelectedRun(details);
      const compare = await api.compareBenchmarks(runId);
      setBenchCompare(compare);
    } catch (err) {
      setBenchError(err.message);
    }
  };

  if (loading && !stats) {
    return h("p", { className: "page-subtitle" }, "Loading operations telemetry...");
  }

  if (error && !stats) {
    return h("div", { className: "alert error" }, error);
  }

  const metrics = [
    {
      label: "Total Generations",
      value: stats?.total_generations ?? 0,
      subtext: `Cache hit rate ${stats?.cache_hit_rate ?? 0}%`,
      icon: IconZap,
    },
    {
      label: "Successful Runs",
      value: stats?.successful_generations ?? 0,
      subtext: `${stats?.success_rate ?? 0}% schema valid`,
      icon: IconShieldCheck,
    },
    {
      label: "Average Latency",
      value: `${stats?.average_latency_ms ?? 0} ms`,
      subtext: "End-to-end execution",
      icon: IconClock,
    },
    {
      label: "Estimated Cost",
      value: `$${(stats?.total_estimated_cost ?? 0).toFixed(6)}`,
      subtext: cacheStats
        ? `${cacheStats.entries} cached (${cacheStats.hits}H / ${cacheStats.misses}M)`
        : "USD estimate",
      icon: IconDollar,
    },
  ];

  const storageLabel = storageBackend === "postgres" ? "PostgreSQL" : "SQLite";
  const comp = benchCompare?.comparison;

  return h(
    "div",
    { className: "stack-lg" },
    h(
      "div",
      { className: "page-header" },
      h(
        "div",
        null,
        h("h2", { className: "page-title" }, "Operations Overview"),
        h(
          "p",
          { className: "page-subtitle" },
          "Live generation volume, schema reliability, latency, and estimated API cost."
        )
      ),
      h(
        "div",
        { className: "row" },
        h(
          "button",
          {
            type: "button",
            className: "btn btn-secondary",
            onClick: loadDashboard,
          },
          h(IconRefresh, { size: 13 }),
          loading ? "Refreshing..." : "Refresh"
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn btn-primary",
            onClick: () => onNavigate("playground"),
          },
          h(IconPlay, { size: 13 }),
          "New Generation"
        )
      )
    ),
    h(
      "div",
      { className: "kpi-strip" },
      metrics.map((m) =>
        h(
          "div",
          { key: m.label, className: "kpi-cell" },
          h(
            "div",
            { className: "kpi-head" },
            h("span", { className: "kpi-label" }, m.label),
            h(m.icon, { size: 14 })
          ),
          h("p", { className: "kpi-value" }, m.value),
          h("p", { className: "kpi-sub" }, m.subtext)
        )
      )
    ),
    h(
      "div",
      { className: "panel" },
      h(
        "div",
        { className: "panel-header" },
        h("h3", { className: "panel-title" }, "Recent Activity"),
        h("span", { className: "panel-meta" }, `Latest 12 runs · ${storageLabel}`)
      ),
      !stats?.recent_activity?.length
        ? h(
            "div",
            { className: "empty-state" },
            h("span", null, "No generations recorded yet."),
            h(
              "button",
              {
                type: "button",
                className: "btn btn-secondary btn-sm",
                onClick: () => onNavigate("playground"),
              },
              "Run your first prompt in Playground"
            )
          )
        : h(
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
                  h("th", null, "Prompt"),
                  h("th", null, "Task"),
                  h("th", null, "Model"),
                  h("th", { className: "num-col" }, "Tokens"),
                  h("th", { className: "num-col" }, "Latency"),
                  h("th", { className: "num-col" }, "Cost"),
                  h("th", null, "Status")
                )
              ),
              h(
                "tbody",
                null,
                stats.recent_activity.map((item) =>
                  h(
                    "tr",
                    { key: item.id },
                    h(
                      "td",
                      null,
                      h("span", { style: { fontWeight: 500, color: "var(--text)" } }, item.prompt_name),
                      item.prompt_version
                        ? h("span", { className: "tag", style: { marginLeft: "6px" } }, `v${item.prompt_version}`)
                        : null
                    ),
                    h("td", { className: "mono" }, item.task_type),
                    h(
                      "td",
                      { className: "mono" },
                      h(
                        "div",
                        { className: "row", style: { gap: "6px" } },
                        h("span", null, `${item.provider}/${item.model}`),
                        item.fallback_used ? h("span", { className: "tag amber" }, "fallback") : null,
                        item.cache_hit ? h("span", { className: "tag" }, "cached") : null
                      )
                    ),
                    h("td", { className: "mono num-col" }, item.input_tokens + item.output_tokens),
                    h("td", { className: "mono num-col" }, `${item.latency_ms} ms`),
                    h("td", { className: "mono num-col" }, `$${item.estimated_cost.toFixed(6)}`),
                    h("td", null, h(StatusBadge, { status: item.validation_status }))
                  )
                )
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
        h(
          "div",
          null,
          h("h3", { className: "panel-title" }, "Routing Benchmark (ON vs OFF)"),
          h(
            "p",
            { className: "panel-meta", style: { margin: "2px 0 0" } },
            benchMetrics
              ? `${benchMetrics.total_runs} runs · ${benchMetrics.real_gemini_requests} real Gemini / ${benchMetrics.mock_requests} MockProvider requests`
              : "Execute identical requests with routing ON vs OFF"
          )
        ),
        h(
          "form",
          { onSubmit: handleRunBenchmark, className: "row" },
          h(
            "select",
            {
              className: "select",
              style: { width: "auto" },
              value: benchRequests,
              onChange: (e) => setBenchRequests(Number(e.target.value)),
              "aria-label": "Benchmark request count",
            },
            h("option", { value: 10 }, "10 requests"),
            h("option", { value: 50 }, "50 requests"),
            h("option", { value: 100 }, "100 requests")
          ),
          h(
            "select",
            {
              className: "select",
              style: { width: "auto" },
              value: benchProvider,
              onChange: (e) => setBenchProvider(e.target.value),
              "aria-label": "Benchmark provider mode",
            },
            h("option", { value: "mock" }, "MockProvider"),
            h("option", { value: "auto" }, "Auto (Gemini if configured)"),
            h("option", { value: "gemini" }, "Real Gemini Only")
          ),
          h(
            "label",
            { className: "row", style: { fontSize: "12px", color: "var(--text-muted)", cursor: "pointer" } },
            h("input", {
              type: "checkbox",
              checked: benchUseCache,
              onChange: (e) => setBenchUseCache(e.target.checked),
            }),
            "Cache"
          ),
          h(
            "button",
            { type: "submit", className: "btn btn-primary btn-sm", disabled: runningBench },
            h(IconPlay, { size: 12 }),
            runningBench ? "Benchmarking..." : "Run Benchmark"
          )
        )
      ),
      benchError ? h("div", { className: "panel-pad" }, h("div", { className: "alert error" }, benchError)) : null,
      !benchMetrics || benchMetrics.total_runs === 0
        ? h(
            "div",
            { className: "empty-state" },
            "No benchmarks recorded yet. Choose a request count (10, 50, or 100) and click Run Benchmark to measure real latency, token cost, cache hits, retries, and validation rates."
          )
        : h(
            "div",
            { className: "panel-pad stack-md" },
            comp
              ? h(
                  "div",
                  { className: "telemetry-strip" },
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Faster Mode"),
                    h("p", { className: "telemetry-value" }, comp.faster_mode)
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Avg Latency Delta"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `${comp.avg_latency_diff_ms > 0 ? "+" : ""}${comp.avg_latency_diff_ms} ms (${comp.latency_reduction_pct}% saved)`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Est. Cost Delta"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `$${comp.estimated_cost_diff.toFixed(6)} (${comp.cost_reduction_pct}% saved)`
                    )
                  ),
                  h(
                    "div",
                    { className: "telemetry-cell" },
                    h("p", { className: "telemetry-label" }, "Validation Delta"),
                    h(
                      "p",
                      { className: "telemetry-value" },
                      `${comp.validation_rate_diff_pct > 0 ? "+" : ""}${comp.validation_rate_diff_pct}%`
                    )
                  )
                )
              : null,
            h(
              "div",
              { className: "grid-2" },
              h(ModeMetricsCard, { title: "Model Routing ON", m: benchCompare?.routed || benchMetrics.routed_metrics }),
              h(ModeMetricsCard, { title: "Model Routing OFF", m: benchCompare?.non_routed || benchMetrics.non_routed_metrics })
            ),
            h("p", { className: "panel-meta" }, benchMetrics.cost_disclaimer),
            benchHistory.length > 0
              ? h(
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
                        h("th", null, "Benchmark Run"),
                        h("th", null, "Source"),
                        h("th", { className: "num-col" }, "Requests"),
                        h("th", { className: "num-col" }, "Routed P50 / P95"),
                        h("th", { className: "num-col" }, "Non-Routed P50 / P95"),
                        h("th", null, "Action")
                      )
                    ),
                    h(
                      "tbody",
                      null,
                      benchHistory.map((run) =>
                        h(
                          "tr",
                          { key: run.id },
                          h(
                            "td",
                            null,
                            h("span", { style: { fontWeight: 500, color: "var(--text)" } }, run.name),
                            h("div", { className: "mono panel-meta" }, run.created_at)
                          ),
                          h(
                            "td",
                            null,
                            h(MeasurementSourceTag, {
                              source:
                                run.routed_summary?.measurement_source ||
                                run.non_routed_summary?.measurement_source ||
                                run.provider_mode,
                            })
                          ),
                          h("td", { className: "mono num-col" }, run.requested_requests),
                          h(
                            "td",
                            { className: "mono num-col" },
                            run.routed_summary
                              ? `${run.routed_summary.p50_latency_ms} / ${run.routed_summary.p95_latency_ms} ms`
                              : "—"
                          ),
                          h(
                            "td",
                            { className: "mono num-col" },
                            run.non_routed_summary
                              ? `${run.non_routed_summary.p50_latency_ms} / ${run.non_routed_summary.p95_latency_ms} ms`
                              : "—"
                          ),
                          h(
                            "td",
                            null,
                            h(
                              "button",
                              {
                                type: "button",
                                className: "btn btn-secondary btn-sm",
                                onClick: () => handleInspectRun(run.id),
                              },
                              "View Results"
                            )
                          )
                        )
                      )
                    )
                  )
                )
              : null,
            selectedRun?.results?.length
              ? h(
                  "div",
                  { className: "stack-sm" },
                  h(
                    "div",
                    { className: "row-between" },
                    h(
                      "span",
                      { className: "panel-title" },
                      `Run #${selectedRun.id} Request Breakdown (${selectedRun.results.length} records)`
                    ),
                    h(
                      "button",
                      {
                        type: "button",
                        className: "btn btn-ghost",
                        onClick: () => setSelectedRun(null),
                      },
                      "Close"
                    )
                  ),
                  h(
                    "div",
                    { className: "table-wrap", style: { maxHeight: "280px", overflowY: "auto" } },
                    h(
                      "table",
                      null,
                      h(
                        "thead",
                        null,
                        h(
                          "tr",
                          null,
                          h("th", null, "#"),
                          h("th", null, "Routing"),
                          h("th", null, "Task"),
                          h("th", null, "Provider / Model"),
                          h("th", { className: "num-col" }, "Tokens"),
                          h("th", { className: "num-col" }, "Latency"),
                          h("th", { className: "num-col" }, "Est. Cost"),
                          h("th", null, "Status")
                        )
                      ),
                      h(
                        "tbody",
                        null,
                        selectedRun.results.map((r) =>
                          h(
                            "tr",
                            { key: r.id },
                            h("td", { className: "mono" }, r.request_index),
                            h(
                              "td",
                              null,
                              h("span", { className: "tag" }, r.routing_enabled ? "ON" : "OFF")
                            ),
                            h("td", { className: "mono" }, r.task_type),
                            h(
                              "td",
                              { className: "mono" },
                              `${r.provider}/${r.model}`,
                              r.is_mock_measurement ? h("span", { className: "tag" }, "mock") : null,
                              r.cache_hit ? h("span", { className: "tag" }, "cached") : null,
                              r.fallback_used ? h("span", { className: "tag amber" }, "fallback") : null
                            ),
                            h("td", { className: "mono num-col" }, r.input_tokens + r.output_tokens),
                            h("td", { className: "mono num-col" }, `${r.latency_ms} ms`),
                            h("td", { className: "mono num-col" }, `$${r.estimated_cost.toFixed(6)}`),
                            h("td", null, h(StatusBadge, { status: r.validation_status }))
                          )
                        )
                      )
                    )
                  )
                )
              : null
          )
    )
  );
}
