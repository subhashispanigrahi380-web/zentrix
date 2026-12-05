import { api } from "../api.js";

const { useEffect, useState } = React;
const h = React.createElement;

function StatusBadge({ status }) {
  return h("span", { className: `badge ${status || ""}` }, status);
}

export default function Dashboard({ onNavigate }) {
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
    return h("p", { className: "section-subtitle" }, "Loading dashboard metrics...");
  }

  if (error && !stats) {
    return h("div", { className: "alert error" }, error);
  }

  const cards = [
    {
      label: "Total Generations",
      value: stats?.total_generations ?? 0,
      subtext: `Cache hit rate: ${stats?.cache_hit_rate ?? 0}%`,
    },
    {
      label: "Successful Generations",
      value: stats?.successful_generations ?? 0,
      subtext: `${stats?.success_rate ?? 0}% schema valid`,
    },
    {
      label: "Average Latency",
      value: `${stats?.average_latency_ms ?? 0} ms`,
      subtext: "Includes retries & repair when triggered",
    },
    {
      label: "Estimated API Cost",
      value: `$${(stats?.total_estimated_cost ?? 0).toFixed(6)}`,
      subtext: cacheStats
        ? `Cache: ${cacheStats.entries} entries (${cacheStats.hits} hits / ${cacheStats.misses} misses)`
        : "USD estimate",
    },
  ];

  return h(
    "div",
    { className: "stack" },
    h(
      "div",
      { className: "section-header" },
      h(
        "div",
        null,
        h("h2", { className: "section-title" }, "Operations Overview"),
        h(
          "p",
          { className: "section-subtitle" },
          "Live generation volume, schema reliability, latency, and estimated cost."
        )
      ),
      h(
        "div",
        { className: "row-actions" },
        h(
          "button",
          {
            type: "button",
            className: "btn btn-primary",
            onClick: () => onNavigate("playground"),
          },
          "Open Playground"
        ),
        h(
          "button",
          {
            type: "button",
            className: "btn btn-secondary",
            onClick: loadDashboard,
          },
          "Refresh"
        )
      )
    ),
    h(
      "div",
      { className: "grid-4" },
      cards.map((card) =>
        h(
          "div",
          { key: card.label, className: "card card-pad" },
          h("p", { className: "metric-label" }, card.label),
          h("p", { className: "metric-value" }, card.value),
          h("p", { className: "metric-sub" }, card.subtext)
        )
      )
    ),
    h(
      "div",
      { className: "card" },
      h(
        "div",
        { className: "card-header" },
        h("h3", { className: "card-title" }, "Recent Activity"),
        h("span", { className: "metric-sub" }, "Latest 12 runs stored in SQLite")
      ),
      !stats?.recent_activity?.length
        ? h(
            "div",
            { className: "empty-state" },
            "No generations recorded yet. Run a prompt in the Playground or Experiments tab to populate metrics."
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
                  h("th", null, "Provider / Model"),
                  h("th", null, "Tokens"),
                  h("th", null, "Latency"),
                  h("th", null, "Cost"),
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
                      h("strong", null, item.prompt_name),
                      item.prompt_version
                        ? h("span", { className: "metric-sub" }, ` v${item.prompt_version}`)
                        : null
                    ),
                    h("td", null, item.task_type),
                    h(
                      "td",
                      { className: "mono" },
                      `${item.provider}/${item.model}`,
                      item.fallback_used
                        ? h("span", { className: "tag amber" }, "fallback")
                        : null,
                      item.cache_hit ? h("span", { className: "tag" }, "cached") : null
                    ),
                    h("td", { className: "mono" }, item.input_tokens + item.output_tokens),
                    h("td", { className: "mono" }, `${item.latency_ms} ms`),
                    h("td", { className: "mono" }, `$${item.estimated_cost.toFixed(6)}`),
                    h("td", null, h(StatusBadge, { status: item.validation_status }))
                  )
                )
              )
            )
          )
    )
  );
}
