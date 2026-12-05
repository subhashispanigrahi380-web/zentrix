import { useEffect, useState } from "react";
import { api } from "../api";

function StatusBadge({ status }) {
  const styles = {
    valid: "border-emerald-200 bg-emerald-50 text-emerald-700",
    repaired: "border-amber-200 bg-amber-50 text-amber-700",
    failed: "border-rose-200 bg-rose-50 text-rose-700",
  };
  return (
    <span
      className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${
        styles[status] || "border-slate-200 bg-slate-50 text-slate-700"
      }`}
    >
      {status}
    </span>
  );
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
    return <p className="text-sm text-slate-500">Loading dashboard metrics...</p>;
  }

  if (error && !stats) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </div>
    );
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Operations Overview</h2>
          <p className="text-sm text-slate-500">
            Live generation volume, schema reliability, latency, and estimated cost.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate("playground")}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800"
          >
            Open Playground
          </button>
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{card.value}</p>
            <p className="mt-1 text-xs text-slate-500">{card.subtext}</p>
          </div>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <h3 className="text-sm font-semibold text-slate-900">Recent Activity</h3>
          <span className="text-xs text-slate-500">Latest 12 runs stored in SQLite</span>
        </div>

        {!stats?.recent_activity?.length ? (
          <div className="p-6 text-center text-sm text-slate-500">
            No generations recorded yet. Run a prompt in the Playground or Experiments tab to populate metrics.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Prompt</th>
                  <th className="px-4 py-2.5 font-medium">Task</th>
                  <th className="px-4 py-2.5 font-medium">Provider / Model</th>
                  <th className="px-4 py-2.5 font-medium">Tokens</th>
                  <th className="px-4 py-2.5 font-medium">Latency</th>
                  <th className="px-4 py-2.5 font-medium">Cost</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {stats.recent_activity.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {item.prompt_name}
                      {item.prompt_version ? (
                        <span className="ml-1.5 text-xs text-slate-500">v{item.prompt_version}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{item.task_type}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-700">
                      {item.provider}/{item.model}
                      {item.fallback_used && (
                        <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                          fallback
                        </span>
                      )}
                      {item.cache_hit && (
                        <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">
                          cached
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                      {item.input_tokens + item.output_tokens}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                      {item.latency_ms} ms
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">
                      ${item.estimated_cost.toFixed(6)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={item.validation_status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
