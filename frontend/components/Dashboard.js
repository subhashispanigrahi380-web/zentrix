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

export default function Dashboard({ onNavigate, storageBackend }) {
  const [stats, setStats] = useState(null);
  const [cacheStats, setCacheStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = async () => {
    setLoading(true);
    setError("");
    try {
      const [dash, cache] = await Promise.all([api.getDashboard(), api.getCacheStats()]);
      setStats(dash);
      setCacheStats(cache);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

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
    )
  );
}
