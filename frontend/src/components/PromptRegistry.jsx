import { useEffect, useMemo, useState } from "react";
import { api } from "../api";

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

  // Create new prompt state
  const [newName, setNewName] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [newTaskType, setNewTaskType] = useState("summary");
  const [newTemplate, setNewTemplate] = useState(
    "Write a concise output for {{audience}}.\n\nUser Instructions: {{instructions}}"
  );
  const [newExtraVars, setNewExtraVars] = useState("");
  const [newChangeNote, setNewChangeNote] = useState("Initial version");

  // Edit selected prompt state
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

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4 lg:col-span-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Prompts ({prompts.length})</h2>
          <button
            type="button"
            onClick={() => {
              setCreating(true);
              setError("");
              setMessage("");
            }}
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            + New Prompt
          </button>
        </div>

        <div className="divide-y divide-slate-200 rounded-md border border-slate-200">
          {prompts.map((p) => {
            const active = !creating && selectedPrompt?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setCreating(false);
                  setSelectedId(p.id);
                  setMessage("");
                  setError("");
                }}
                className={`w-full px-3 py-2.5 text-left ${
                  active ? "bg-slate-900 text-white" : "bg-white text-slate-900 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">{p.name}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
                      active ? "bg-slate-700 text-slate-100" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    v{p.latest_version}
                  </span>
                </div>
                <p className={`mt-0.5 text-xs ${active ? "text-slate-300" : "text-slate-500"}`}>
                  {p.task_type} • {(p.variables || []).length} vars
                </p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-5 lg:col-span-8">
        {message && (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {message}
          </div>
        )}
        {error && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {creating ? (
          <form
            onSubmit={handleCreatePrompt}
            className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Create New Prompt</h3>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Prompt Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Incident Summary Formatter"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Task Type</label>
                <select
                  value={newTaskType}
                  onChange={(e) => setNewTaskType(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                >
                  {(taskTypes || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                placeholder="What this prompt is used for"
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Template (use {`{{variable}}`} and {`{{instructions}}`})
              </label>
              <textarea
                rows={5}
                required
                value={newTemplate}
                onChange={(e) => setNewTemplate(e.target.value)}
                className="w-full rounded-md border border-slate-300 p-2.5 font-mono text-xs focus:border-slate-900 focus:outline-none"
              />
              <p className="mt-1 text-xs text-slate-500">
                Detected variables:{" "}
                {detectedNewVars.length ? detectedNewVars.join(", ") : "None"}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Additional Variables (comma-separated)
                </label>
                <input
                  type="text"
                  value={newExtraVars}
                  onChange={(e) => setNewExtraVars(e.target.value)}
                  placeholder="audience, tone"
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Change Note</label>
                <input
                  type="text"
                  value={newChangeNote}
                  onChange={(e) => setNewChangeNote(e.target.value)}
                  className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-slate-900 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busy ? "Saving..." : "Create Prompt"}
            </button>
          </form>
        ) : selectedPrompt ? (
          <>
            <form
              onSubmit={handleSaveMetadata}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">
                  Prompt Details (Latest: v{selectedPrompt.latest_version})
                </h3>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Save Metadata
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Name</label>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Task Type</label>
                  <select
                    value={editTaskType}
                    onChange={(e) => setEditTaskType(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                  >
                    {(taskTypes || []).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Description</label>
                  <input
                    type="text"
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>
            </form>

            <form
              onSubmit={handleSaveNewVersion}
              className="space-y-3 rounded-lg border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Edit Template &amp; Publish Version v{selectedPrompt.latest_version + 1}
                </h3>
                <div className="flex flex-wrap gap-1">
                  {detectedEditVars.map((v) => (
                    <span
                      key={v}
                      className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] text-slate-700"
                    >
                      {`{{${v}}}`}
                    </span>
                  ))}
                </div>
              </div>

              <textarea
                rows={6}
                required
                value={editTemplate}
                onChange={(e) => setEditTemplate(e.target.value)}
                className="w-full rounded-md border border-slate-300 p-2.5 font-mono text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              />

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Managed Variables (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={editExtraVars}
                    onChange={(e) => setEditExtraVars(e.target.value)}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Version Change Note
                  </label>
                  <input
                    type="text"
                    required
                    value={changeNote}
                    onChange={(e) => setChangeNote(e.target.value)}
                    placeholder="Describe what changed in this version"
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {busy ? "Publishing..." : `Save New Version (v${selectedPrompt.latest_version + 1})`}
              </button>
            </form>

            <div className="rounded-lg border border-slate-200 bg-white">
              <div className="border-b border-slate-200 px-4 py-3">
                <h3 className="text-sm font-semibold text-slate-900">Version History</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Version</th>
                      <th className="px-4 py-2 font-medium">Change Note</th>
                      <th className="px-4 py-2 font-medium">Variables</th>
                      <th className="px-4 py-2 font-medium">Created</th>
                      <th className="px-4 py-2 font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedPrompt.versions.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2 font-mono text-xs font-semibold text-slate-900">
                          v{v.version}
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-700">{v.change_note}</td>
                        <td className="px-4 py-2 font-mono text-xs text-slate-500">
                          {v.variables.length ? v.variables.join(", ") : "—"}
                        </td>
                        <td className="px-4 py-2 text-xs text-slate-500">{v.created_at}</td>
                        <td className="px-4 py-2">
                          <button
                            type="button"
                            onClick={() => {
                              setInspectedVersion(v);
                              setEditTemplate(v.template);
                              setEditExtraVars(v.variables.join(", "));
                            }}
                            className="text-xs font-medium text-slate-700 underline hover:text-slate-900"
                          >
                            View / Load
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {inspectedVersion && (
                <div className="border-t border-slate-200 bg-slate-50 p-4">
                  <p className="mb-1.5 text-xs font-medium text-slate-700">
                    Inspecting v{inspectedVersion.version} Template Snapshot
                  </p>
                  <pre className="whitespace-pre-wrap rounded border border-slate-200 bg-white p-3 font-mono text-xs text-slate-700">
                    {inspectedVersion.template}
                  </pre>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No prompts found. Click <strong>+ New Prompt</strong> to create your first template.
          </div>
        )}
      </div>
    </div>
  );
}
