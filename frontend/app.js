import { api, getApiBase, setSavedApiBase } from "./api.js";
import Dashboard from "./components/Dashboard.js";
import Playground from "./components/Playground.js";
import PromptRegistry from "./components/PromptRegistry.js";
import Experiments from "./components/Experiments.js";

const { useEffect, useState } = React;
const h = React.createElement;

const SECTIONS = [
  { id: "dashboard", label: "Dashboard" },
  { id: "playground", label: "Playground" },
  { id: "registry", label: "Prompt Registry" },
  { id: "experiments", label: "Experiments" },
];

function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [health, setHealth] = useState({ status: "checking", gemini_configured: false });
  const [prompts, setPrompts] = useState([]);
  const [modelsConfig, setModelsConfig] = useState({ task_types: [], models: [] });
  const [apiUrlInput, setApiUrlInput] = useState(getApiBase());
  const [showApiBar, setShowApiBar] = useState(false);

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
      setShowApiBar(true);
    }
  };

  useEffect(() => {
    refreshSharedData();
  }, []);

  const handleSaveApiUrl = async (e) => {
    e.preventDefault();
    setSavedApiBase(apiUrlInput);
    await refreshSharedData();
  };

  return h(
    "div",
    null,
    h(
      "header",
      { className: "site-header" },
      h(
        "div",
        { className: "header-inner" },
        h(
          "div",
          { className: "brand" },
          h("span", { className: "brand-badge" }, "PO"),
          h(
            "div",
            null,
            h("h1", { className: "brand-title" }, "PromptOps"),
            h("p", { className: "brand-subtitle" }, "Controlled AI Generation & Prompt Management")
          )
        ),
        h(
          "nav",
          { className: "nav-tabs", "aria-label": "Primary Navigation" },
          SECTIONS.map((section) =>
            h(
              "button",
              {
                key: section.id,
                type: "button",
                className: `nav-btn ${activeTab === section.id ? "active" : ""}`,
                onClick: () => setActiveTab(section.id),
              },
              section.label
            )
          )
        ),
        h(
          "div",
          { className: "header-status" },
          h(
            "span",
            { className: `status-pill ${health.status === "ok" ? "ok" : "offline"}` },
            h("span", { className: "status-dot" }),
            health.status === "ok"
              ? `${
                  health.gemini_configured ? "Gemini + Mock Ready" : "Mock Provider Active"
                } • ${health.storage_backend === "postgres" ? "Postgres" : "SQLite"}`
              : "API Offline"
          ),
          h(
            "button",
            {
              type: "button",
              className: "link-btn",
              onClick: () => setShowApiBar((prev) => !prev),
            },
            "API URL"
          )
        )
      )
    ),
    showApiBar
      ? h(
          "div",
          { className: "api-bar" },
          h(
            "form",
            { onSubmit: handleSaveApiUrl, className: "api-bar-inner" },
            h("label", { className: "label" }, "Backend API URL:"),
            h("input", {
              type: "url",
              className: "input mono-input",
              style: { maxWidth: "360px", padding: "5px 8px" },
              placeholder: "https://your-render-backend.onrender.com",
              value: apiUrlInput,
              onChange: (e) => setApiUrlInput(e.target.value),
            }),
            h(
              "button",
              { type: "submit", className: "btn btn-secondary btn-sm" },
              "Connect"
            )
          )
        )
      : null,
    h(
      "main",
      { className: "container" },
      activeTab === "dashboard"
        ? h(Dashboard, { onNavigate: setActiveTab })
        : null,
      activeTab === "playground"
        ? h(Playground, {
            prompts,
            modelsConfig,
            onGenerationComplete: refreshSharedData,
          })
        : null,
      activeTab === "registry"
        ? h(PromptRegistry, {
            prompts,
            taskTypes: modelsConfig.task_types,
            onPromptsChanged: refreshSharedData,
          })
        : null,
      activeTab === "experiments"
        ? h(Experiments, {
            prompts,
            modelsConfig,
            onCompleted: refreshSharedData,
          })
        : null
    )
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(h(App));
