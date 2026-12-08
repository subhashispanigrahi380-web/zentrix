import { api, getApiBase, setSavedApiBase } from "./api.js";
import Dashboard from "./components/Dashboard.js";
import Playground from "./components/Playground.js";
import PromptRegistry from "./components/PromptRegistry.js";
import Experiments from "./components/Experiments.js";
import {
  IconActivity,
  IconBrand,
  IconGitCompare,
  IconLayers,
  IconLink,
  IconTerminal,
} from "./components/Icons.js";

const { useEffect, useState } = React;
const h = React.createElement;

const SECTIONS = [
  { id: "dashboard", label: "Overview", icon: IconActivity },
  { id: "playground", label: "Playground", icon: IconTerminal },
  { id: "registry", label: "Prompt Registry", icon: IconLayers },
  { id: "experiments", label: "Experiments", icon: IconGitCompare },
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

  const activeSection = SECTIONS.find((s) => s.id === activeTab) || SECTIONS[0];

  return h(
    "div",
    null,
    h(
      "header",
      { className: "app-header" },
      h(
        "div",
        { className: "header-top" },
        h(
          "div",
          { className: "brand-group" },
          h("span", { className: "brand-mark" }, h(IconBrand, { size: 13 })),
          h("h1", { className: "brand-title" }, "PromptOps"),
          h("span", { className: "brand-sep" }, "/"),
          h("span", { className: "brand-env" }, activeSection.label)
        ),
        h(
          "div",
          { className: "header-actions" },
          h(
            "span",
            { className: `status-badge ${health.status === "ok" ? "ok" : "offline"}` },
            h("span", { className: "status-dot" }),
            health.status === "ok"
              ? `${health.gemini_configured ? "Gemini + Mock" : "Mock"} · ${
                  health.storage_backend === "postgres" ? "Postgres" : "SQLite"
                }`
              : health.status === "checking"
              ? "Connecting..."
              : "API Offline"
          ),
          h(
            "button",
            {
              type: "button",
              className: "btn btn-ghost",
              onClick: () => setShowApiBar((prev) => !prev),
              title: "Configure backend API endpoint",
            },
            h(IconLink, { size: 13 }),
            "Endpoint"
          )
        )
      ),
      h(
        "nav",
        { className: "nav-bar", "aria-label": "Primary Navigation" },
        SECTIONS.map((section) =>
          h(
            "button",
            {
              key: section.id,
              type: "button",
              className: `nav-tab ${activeTab === section.id ? "active" : ""}`,
              onClick: () => setActiveTab(section.id),
            },
            h(section.icon, { size: 14 }),
            section.label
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
            h("label", { className: "field-label" }, "Backend API URL"),
            h("input", {
              type: "url",
              className: "input mono-input",
              style: { maxWidth: "360px", height: "28px", padding: "0 8px" },
              placeholder: "https://your-backend-url.example.com",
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
      { className: "workspace" },
      activeTab === "dashboard"
        ? h(Dashboard, { onNavigate: setActiveTab, storageBackend: health.storage_backend })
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
