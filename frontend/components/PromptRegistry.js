import { api } from "../api.js";
import { IconPlus } from "./Icons.js";

const { useEffect, useMemo, useState } = React;
const h = React.createElement;

function detectTemplateVariables(template) {
  const matches = template.matchAll(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g);
  const found = [];
  for (const m of matches) {
    if (m[1] !== "instructions" && !found.includes(m[1])) {
      found.push(m[1]);
    }
  }
  return found;
}

export default function PromptRegistry({ prompts, taskTypes, onPromptsChanged }) {
  const [selectedId, setSelectedId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newTaskType, setNewTaskType] = useState("summary");
  const [newTemplate, setNewTemplate] = useState(
    "Write a concise output for {{audience}}.\n\nUser Instructions: {{instructions}}"
  );
  const [newExtraVars, setNewExtraVars] = useState("");
  const [newChangeNote, setNewChangeNote] = useState("Initial version");

  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editTaskType, setEditTaskType] = useState("summary");
  const [editTemplate, setEditTemplate] = useState("");
  const [editExtraVars, setEditExtraVars] = useState("");
  const [changeNote, setChangeNote] = useState("");
  const [inspectedVersion, setInspectedVersion] = useState(null);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const filteredPrompts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return prompts;
    return prompts.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.task_type.toLowerCase().includes(q) ||
        (p.description || "").toLowerCase().includes(q)
    );
  }, [prompts, searchQuery]);

  const selectedPrompt = useMemo(
    () => prompts.find((p) => p.id === selectedId) || prompts[0] || null,
    [prompts, selectedId]
  );

  useEffect(() => {
    if (selectedPrompt && !creating) {
      setSelectedId(selectedPrompt.id);
      setEditName(selectedPrompt.name);
      setEditDescription(selectedPrompt.description);
      setEditTaskType(selectedPrompt.task_type);
      setEditTemplate(selectedPrompt.template);
      setEditExtraVars((selectedPrompt.variables || []).join(", "));
      setChangeNote("");
      setInspectedVersion(selectedPrompt.versions?.[0] || null);
    }
  }, [selectedPrompt?.id, selectedPrompt?.latest_version, creating]);

  const handleCreatePrompt = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const extra = newExtraVars
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
      const created = await api.createPrompt({
        name: newName,
        description: newDescription,
        task_type: newTaskType,
        template: newTemplate,
        variables: extra,
        metadata: { owner: "user" },
        change_note: newChangeNote || "Initial version",
      });
      await onPromptsChanged();
      setCreating(false);
      setSelectedId(created.id);
      setNewName("");
      setNewDescription("");
      setMessage(`Created prompt "${created.name}" (v1).`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMetadata = async (e) => {
    e.preventDefault();
    if (!selectedPrompt) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.updatePrompt(selectedPrompt.id, {
        name: editName,
        description: editDescription,
        task_type: editTaskType,
      });
      await onPromptsChanged();
      setMessage("Saved prompt metadata.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNewVersion = async (e) => {
    e.preventDefault();
    if (!selectedPrompt) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const varsList = editExtraVars
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
      const updated = await api.createPromptVersion(selectedPrompt.id, {
        template: editTemplate,
        variables: varsList,
        metadata: selectedPrompt.metadata || {},
        change_note: changeNote.trim() || `v${selectedPrompt.latest_version + 1} update`,
      });
      await onPromptsChanged();
      setChangeNote("");
      setMessage(`Published version v${updated.latest_version}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const detectedEditVars = detectTemplateVariables(editTemplate);
  const detectedNewVars = detectTemplateVariables(newTemplate);

  return h(
    "div",
    { className: "stack-lg" },
    h(
      "div",
      { className: "page-header" },
      h(
        "div",
        null,
        h("h2", { className: "page-title" }, "Prompt Registry"),
        h(
          "p",
          { className: "page-subtitle" },
          "Author reusable templates, track immutable versions, and manage dynamic variables."
        )
      ),
      h(
        "button",
        {
          type: "button",
          className: "btn btn-primary",
          onClick: () => {
            setCreating(true);
            setError("");
            setMessage("");
          },
        },
        h(IconPlus, { size: 14 }),
        "New Prompt"
      )
    ),
    h(
      "div",
      { className: "registry-grid" },
      h(
        "div",
        { className: "panel" },
        h(
          "div",
          { className: "panel-header" },
          h("h3", { className: "panel-title" }, `Templates (${prompts.length})`)
        ),
        h(
          "div",
          { style: { padding: "10px 12px", borderBottom: "1px solid var(--border)" } },
          h("input", {
            type: "search",
            className: "input",
            placeholder: "Filter prompts...",
            value: searchQuery,
            onChange: (e) => setSearchQuery(e.target.value),
          })
        ),
        h(
          "div",
          { className: "directory-list" },
          filteredPrompts.length === 0
            ? h("div", { className: "empty-state", style: { padding: "24px 12px" } }, "No matching prompts")
            : filteredPrompts.map((p) => {
                const active = !creating && selectedPrompt?.id === p.id;
                return h(
                  "button",
                  {
                    key: p.id,
                    type: "button",
                    className: `directory-item ${active ? "active" : ""}`,
                    onClick: () => {
                      setCreating(false);
                      setSelectedId(p.id);
                      setMessage("");
                      setError("");
                    },
                  },
                  h(
                    "div",
                    { className: "directory-item-title" },
                    h("span", null, p.name),
                    h("span", { className: "tag mono" }, `v${p.latest_version}`)
                  ),
                  h(
                    "div",
                    { className: "directory-item-sub" },
                    `${p.task_type} · ${(p.variables || []).length} vars`
                  )
                );
              })
        )
      ),
      h(
        "div",
        { className: "stack-md" },
        message ? h("div", { className: "alert success" }, message) : null,
        error ? h("div", { className: "alert error" }, error) : null,
        creating
          ? h(
              "form",
              { onSubmit: handleCreatePrompt, className: "panel" },
              h(
                "div",
                { className: "panel-header" },
                h("h3", { className: "panel-title" }, "Create New Prompt"),
                h(
                  "button",
                  {
                    type: "button",
                    className: "btn btn-ghost",
                    onClick: () => setCreating(false),
                  },
                  "Cancel"
                )
              ),
              h(
                "div",
                { className: "panel-pad stack-md" },
                h(
                  "div",
                  { className: "grid-2" },
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Prompt Name"),
                    h("input", {
                      type: "text",
                      required: true,
                      className: "input",
                      value: newName,
                      placeholder: "e.g. Incident Summary Formatter",
                      onChange: (e) => setNewName(e.target.value),
                    })
                  ),
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Task Type"),
                    h(
                      "select",
                      {
                        className: "select",
                        value: newTaskType,
                        onChange: (e) => setNewTaskType(e.target.value),
                      },
                      (taskTypes || []).map((t) => h("option", { key: t.id, value: t.id }, t.label))
                    )
                  )
                ),
                h(
                  "div",
                  { className: "field" },
                  h("label", { className: "field-label" }, "Description"),
                  h("input", {
                    type: "text",
                    className: "input",
                    value: newDescription,
                    placeholder: "What this prompt is used for",
                    onChange: (e) => setNewDescription(e.target.value),
                  })
                ),
                h(
                  "div",
                  { className: "field" },
                  h("label", { className: "field-label" }, "Template (use {{variable}} and {{instructions}})"),
                  h("textarea", {
                    rows: 5,
                    required: true,
                    className: "textarea mono-input",
                    value: newTemplate,
                    onChange: (e) => setNewTemplate(e.target.value),
                  }),
                  h(
                    "span",
                    { className: "panel-meta" },
                    `Detected variables: ${detectedNewVars.length ? detectedNewVars.join(", ") : "None"}`
                  )
                ),
                h(
                  "div",
                  { className: "grid-2" },
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Additional Variables (comma-separated)"),
                    h("input", {
                      type: "text",
                      className: "input",
                      value: newExtraVars,
                      placeholder: "audience, tone",
                      onChange: (e) => setNewExtraVars(e.target.value),
                    })
                  ),
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Change Note"),
                    h("input", {
                      type: "text",
                      className: "input",
                      value: newChangeNote,
                      onChange: (e) => setNewChangeNote(e.target.value),
                    })
                  )
                ),
                h(
                  "div",
                  { className: "row" },
                  h(
                    "button",
                    { type: "submit", className: "btn btn-primary", disabled: busy },
                    busy ? "Creating..." : "Create Prompt"
                  )
                )
              )
            )
          : selectedPrompt
          ? h(
              "div",
              { className: "stack-md" },
              h(
                "form",
                { onSubmit: handleSaveMetadata, className: "panel" },
                h(
                  "div",
                  { className: "panel-header" },
                  h(
                    "h3",
                    { className: "panel-title" },
                    `${selectedPrompt.name}`,
                    h("span", { className: "tag mono" }, `v${selectedPrompt.latest_version}`)
                  ),
                  h(
                    "button",
                    { type: "submit", className: "btn btn-secondary btn-sm", disabled: busy },
                    "Save Metadata"
                  )
                ),
                h(
                  "div",
                  { className: "panel-pad grid-3" },
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Name"),
                    h("input", {
                      type: "text",
                      className: "input",
                      value: editName,
                      onChange: (e) => setEditName(e.target.value),
                    })
                  ),
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Task Type"),
                    h(
                      "select",
                      {
                        className: "select",
                        value: editTaskType,
                        onChange: (e) => setEditTaskType(e.target.value),
                      },
                      (taskTypes || []).map((t) => h("option", { key: t.id, value: t.id }, t.label))
                    )
                  ),
                  h(
                    "div",
                    { className: "field" },
                    h("label", { className: "field-label" }, "Description"),
                    h("input", {
                      type: "text",
                      className: "input",
                      value: editDescription,
                      onChange: (e) => setEditDescription(e.target.value),
                    })
                  )
                )
              ),
              h(
                "form",
                { onSubmit: handleSaveNewVersion, className: "panel" },
                h(
                  "div",
                  { className: "panel-header" },
                  h(
                    "h3",
                    { className: "panel-title" },
                    `Template Editor · Publish v${selectedPrompt.latest_version + 1}`
                  ),
                  h(
                    "div",
                    { className: "row" },
                    detectedEditVars.map((v) =>
                      h("span", { key: v, className: "tag mono" }, `{{${v}}}`)
                    )
                  )
                ),
                h(
                  "div",
                  { className: "panel-pad stack-md" },
                  h("textarea", {
                    rows: 6,
                    required: true,
                    className: "textarea mono-input",
                    value: editTemplate,
                    onChange: (e) => setEditTemplate(e.target.value),
                  }),
                  h(
                    "div",
                    { className: "grid-2" },
                    h(
                      "div",
                      { className: "field" },
                      h("label", { className: "field-label" }, "Managed Variables (comma-separated)"),
                      h("input", {
                        type: "text",
                        className: "input",
                        value: editExtraVars,
                        onChange: (e) => setEditExtraVars(e.target.value),
                      })
                    ),
                    h(
                      "div",
                      { className: "field" },
                      h("label", { className: "field-label" }, "Version Change Note"),
                      h("input", {
                        type: "text",
                        required: true,
                        className: "input",
                        value: changeNote,
                        placeholder: "Describe what changed in this version",
                        onChange: (e) => setChangeNote(e.target.value),
                      })
                    )
                  ),
                  h(
                    "div",
                    null,
                    h(
                      "button",
                      { type: "submit", className: "btn btn-primary", disabled: busy },
                      busy
                        ? "Publishing..."
                        : `Publish Version v${selectedPrompt.latest_version + 1}`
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
                  h("h3", { className: "panel-title" }, "Version History"),
                  h(
                    "span",
                    { className: "panel-meta" },
                    `${selectedPrompt.versions.length} versions`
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
                        h("th", null, "Version"),
                        h("th", null, "Change Note"),
                        h("th", null, "Variables"),
                        h("th", null, "Created"),
                        h("th", null, "Action")
                      )
                    ),
                    h(
                      "tbody",
                      null,
                      selectedPrompt.versions.map((v) =>
                        h(
                          "tr",
                          { key: v.id },
                          h(
                            "td",
                            { className: "mono" },
                            h("span", { className: "tag mono" }, `v${v.version}`)
                          ),
                          h("td", null, v.change_note),
                          h(
                            "td",
                            { className: "mono" },
                            v.variables.length ? v.variables.join(", ") : "—"
                          ),
                          h("td", { className: "mono panel-meta" }, v.created_at),
                          h(
                            "td",
                            null,
                            h(
                              "button",
                              {
                                type: "button",
                                className: "btn btn-secondary btn-sm",
                                onClick: () => {
                                  setInspectedVersion(v);
                                  setEditTemplate(v.template);
                                  setEditExtraVars(v.variables.join(", "));
                                },
                              },
                              "Load"
                            )
                          )
                        )
                      )
                    )
                  )
                ),
                inspectedVersion
                  ? h(
                      "div",
                      { className: "panel-pad", style: { borderTop: "1px solid var(--border)" } },
                      h(
                        "p",
                        { className: "field-label", style: { marginBottom: "8px" } },
                        `Snapshot · v${inspectedVersion.version}`
                      ),
                      h("pre", { className: "code-block" }, inspectedVersion.template)
                    )
                  : null
              )
            )
          : h(
              "div",
              { className: "panel empty-state" },
              "No prompts found. Click New Prompt to create your first template."
            )
      )
    )
  );
}
