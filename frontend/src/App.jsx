import { useEffect, useState } from "react";
import { api } from "./api";
import Dashboard from "./components/Dashboard";
import Playground from "./components/Playground";
import PromptRegistry from "./components/PromptRegistry";
import Experiments from "./components/Experiments";

const SECTIONS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "playground", label: "Playground" },
  { id: "registry", label: "Prompt Registry" },
  { id: "experiments", label: "Experiments" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [health, setHealth] = useState({ status: "checking", gemini_configured: false });
  const [prompts, setPrompts] = useState([]);
  const [modelsConfig, setModelsConfig] = useState({ task_types: [], models: [] });

  const refreshSharedData = async () => {
    try {
      const [healthData, promptsData, modelsData] = await Promise.all([
        api.getHealth(),
        api.getPrompts(),
        api.getModels(),
      ]);
      setHealth(healthData);
      setPrompts(promptsData);
      setModelsConfig(modelsData);
    } catch {
      setHealth({ status: "offline", gemini_configured: false });
    }
  };

  useEffect(() => {
    refreshSharedData();
  }, []);

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-xs font-semibold text-white">
              PO
            </span>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-slate-900">PromptOps</h1>
              <p className="text-xs text-slate-500">
                Controlled AI Generation &amp; Prompt Management
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Primary Navigation">
            {SECTIONS.map((section) => {
              const isActive = activeTab === section.id;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActiveTab(section.id)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    isActive
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  {section.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
                health.status === "ok"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-rose-200 bg-rose-50 text-rose-700"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  health.status === "ok" ? "bg-emerald-600" : "bg-rose-600"
                }`}
              />
              {health.status === "ok"
                ? health.gemini_configured
                  ? "Gemini + Mock Ready"
                  : "Mock Provider Active"
                : "API Offline"}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {activeTab === "dashboard" && <Dashboard onNavigate={setActiveTab} />}
        {activeTab === "playground" && (
          <Playground
            prompts={prompts}
            modelsConfig={modelsConfig}
            onGenerationComplete={refreshSharedData}
          />
        )}
        {activeTab === "registry" && (
          <PromptRegistry
            prompts={prompts}
            taskTypes={modelsConfig.task_types}
            onPromptsChanged={refreshSharedData}
          />
        )}
        {activeTab === "experiments" && (
          <Experiments
            prompts={prompts}
            modelsConfig={modelsConfig}
            onCompleted={refreshSharedData}
          />
        )}
      </main>
    </div>
  );
}
