import { api } from "../api.js";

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
      setMessage(`Saved new version v${updated.latest_version}.`);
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
    { className: "registry-split" },
    h(
      "div",
      { className: "card card-pad stack" },
      h(
        "div",
        { className: "section-header" },
        h("h2", { className: "card-title" }, `Prompts (${prompts.length})`),
        h(
          "button",
          {
            type: "button",
            className: "btn btn-primary btn-sm",
            onClick: () => {
              setCreating(true);
              setError("");
              setMessage("");
            },
          },
          "+ New Prompt"
        )
      ),
      h(
        "div",
        { className: "prompt-list" },
        prompts.map((p) => {
          const active = !creating && selectedPrompt?.id === p.id;
          return h(
            "button",
            {
              key: p.id,
              type: "button",
              className: `prompt-item ${active ? "active" : ""}`,
              onClick: () => {
                setCreating(false);
                setSelectedId(p.id);
                setMessage("");
                setError("");
              },
            },
            h(
              "div",
              { className: "prompt-item-top" },
              h("span", null, p.name),
              h("span", { className: "mono" }, `v${p.latest_version}`)
            ),
            h(
              "div",
              { className: "prompt-item-meta" },
              `${p.task_type} • ${(p.variables || []).length} vars`
            )
          );
        })
      )
    ),
    h(
      "div",
      { className: "stack" },
      message ? h("div", { className: "alert success" }, message) : null,
      error ? h("div", { className: "alert error" }, error) : null,
      creating
        ? h(
            "form",
            { onSubmit: handleCreatePrompt, className: "card card-pad stack" },
            h(
              "div",
              { className: "section-header" },
              h("h3", { className: "card-title" }, "Create New Prompt"),
              h(
                "button",
                {
                  type: "button",
                  className: "link-btn",
                  onClick: () => setCreating(false),
                },
                "Cancel"
              )
            ),
            h(
              "div",
              { className: "grid-2" },
              h(
                "div",
                { className: "form-group" },
                h("label", { className: "label" }, "Prompt Name"),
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
                { className: "form-group" },
                h("label", { className: "label" }, "Task Type"),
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
              { className: "form-group" },
              h("label", { className: "label" }, "Description"),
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
              { className: "form-group" },
              h("label", { className: "label" }, "Template (use {{variable}} and {{instructions}})"),
              h("textarea", {
                rows: 5,
                required: true,
                className: "textarea mono-input",
                value: newTemplate,
                onChange: (e) => setNewTemplate(e.target.value),
              }),
              h(
                "span",
                { className: "metric-sub" },
                `Detected variables: ${detectedNewVars.length ? detectedNewVars.join(", ") : "None"}`
              )
            ),
            h(
              "div",
              { className: "grid-2" },
              h(
                "div",
                { className: "form-group" },
                h("label", { className: "label" }, "Additional Variables (comma-separated)"),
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
                { className: "form-group" },
                h("label", { className: "label" }, "Change Note"),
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
              null,
              h(
                "button",
                { type: "submit", className: "btn btn-primary", disabled: busy },
                busy ? "Saving..." : "Create Prompt"
              )
            )
          )
        : selectedPrompt
        ? h(
            "div",
            { className: "stack" },
            h(
              "form",
              { onSubmit: handleSaveMetadata, className: "card card-pad stack" },
              h(
                "div",
                { className: "section-header" },
                h(
                  "h3",
                  { className: "card-title" },
                  `Prompt Details (Latest: v${selectedPrompt.latest_version})`
                ),
                h(
                  "button",
                  { type: "submit", className: "btn btn-secondary btn-sm", disabled: busy },
                  "Save Metadata"
                )
              ),
              h(
                "div",
                { className: "grid-3" },
                h(
                  "div",
                  { className: "form-group" },
                  h("label", { className: "label" }, "Name"),
                  h("input", {
                    type: "text",
                    className: "input",
                    value: editName,
                    onChange: (e) => setEditName(e.target.value),
                  })
                ),
                h(
                  "div",
                  { className: "form-group" },
                  h("label", { className: "label" }, "Task Type"),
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
                  { className: "form-group" },
                  h("label", { className: "label" }, "Description"),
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
              { onSubmit: handleSaveNewVersion, className: "card card-pad stack" },
              h(
                "div",
                { className: "section-header" },
                h(
                  "h3",
                  { className: "card-title" },
                  `Edit Template & Publish Version v${selectedPrompt.latest_version + 1}`
                ),
                h(
                  "div",
                  { className: "row-actions" },
                  detectedEditVars.map((v) =>
                    h("span", { key: v, className: "badge mono" }, `{{${v}}}`)
                  )
                )
              ),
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
                  { className: "form-group" },
                  h("label", { className: "label" }, "Managed Variables (comma-separated)"),
                  h("input", {
                    type: "text",
                    className: "input",
                    value: editExtraVars,
                    onChange: (e) => setEditExtraVars(e.target.value),
                  })
                ),
                h(
                  "div",
                  { className: "form-group" },
                  h("label", { className: "label" }, "Version Change Note"),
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
                    : `Save New Version (v${selectedPrompt.latest_version + 1})`
                )
              )
            ),
            h(
              "div",
              { className: "card" },
              h(
                "div",
                { className: "card-header" },
                h("h3", { className: "card-title" }, "Version History")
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
                        h("td", { className: "mono" }, h("strong", null, `v${v.version}`)),
                        h("td", null, v.change_note),
                        h(
                          "td",
                          { className: "mono" },
                          v.variables.length ? v.variables.join(", ") : "—"
                        ),
                        h("td", { className: "metric-sub" }, v.created_at),
                        h(
                          "td",
                          null,
                          h(
                            "button",
                            {
                              type: "button",
                              className: "link-btn",
                              onClick: () => {
                                setInspectedVersion(v);
                                setEditTemplate(v.template);
                                setEditExtraVars(v.variables.join(", "));
                              },
                            },
                            "View / Load"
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
                    { className: "muted-box", style: { margin: "12px" } },
                    h(
                      "p",
                      { className: "label", style: { marginBottom: "8px" } },
                      `Inspecting v${inspectedVersion.version} Template Snapshot`
                    ),
                    h("pre", { className: "code-box" }, inspectedVersion.template)
                  )
                : null
            )
          )
        : h(
            "div",
            { className: "card empty-state" },
            "No prompts found. Click + New Prompt to create your first template."
          )
    )
  );
}
