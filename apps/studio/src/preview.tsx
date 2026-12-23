import { useEffect, useState } from "preact/hooks";
import { currentStep, exampleVars, formatDuration, recordStep, startRun, templateParts } from "@grove/core";
import type { Profile, Run } from "@grove/core";
import { copyNotes } from "./api";
import { useStore } from "./hooks";
import { store } from "./store";

function fieldLabels(profile: Profile): Map<string, string> {
  const labels = new Map<string, string>();
  for (const node of profile.nodes) {
    for (const field of node.fields) {
      if (!labels.has(field.key)) labels.set(field.key, field.label.trim() || field.key);
    }
  }
  return labels;
}

export function Preview() {
  const snap = useStore();
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId);
  const [run, setRun] = useState<Run | null>(profile ? startRun(profile, "Studio walk") : null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (run?.finishedAt) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [run?.finishedAt, run?.id]);
  if (!profile || !run) return null;
  const elapsed = formatDuration((run.finishedAt ? new Date(run.finishedAt).getTime() : now) - new Date(run.startedAt).getTime());
  const step = currentStep(profile, run);
  const vars = step ? {
    ...exampleVars(profile),
    ...Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])),
  } : {};
  const instructionParts = step ? templateParts(step.instructions, vars) : [];
  const labels = fieldLabels(profile);
  const hasInstructionCopy = instructionParts.some((part) => Boolean(part.key && part.value && labels.has(part.key)));

  function advance(exitId: string | null) {
    const result = recordStep(profile!, run!, draft, exitId);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRun(result.run);
    setDraft({});
    setError("");
  }

  return (
    <div class="modal-back" onClick={() => store.setPreview(false)}>
      <div class="modal walk" onClick={(event) => event.stopPropagation()}>
        <header class="modal-head">
          <div>
            <span class="label">Walk · {elapsed}</span>
            <strong>{profile.name}</strong>
          </div>
          <button class="btn small" onClick={() => store.setPreview(false)}>Close</button>
        </header>
        {!step && run.notes && (
          <div class="walk-body">
            <pre class="ticket">{run.notes.text}</pre>
            <div class="row-actions">
              <button class="btn primary" onClick={async () => { await copyNotes(run.notes?.text ?? ""); store.flash("Notes copied."); }}>Copy notes</button>
              <button class="btn" onClick={() => { store.saveRun(run); store.setPreview(false); store.setMode("runs"); }}>Save in Runs</button>
            </div>
          </div>
        )}
        {step && (
          <div class="walk-body">
            <h2>{step.title}</h2>
            {step.instructions.trim() && (
              <p class="instructions">
                {instructionParts.map((part, index) => {
                  const label = part.key ? labels.get(part.key) : undefined;
                  const value = part.value;
                  if (!label || !value) return part.text;
                  return (
                    <button
                      key={`${part.key}-${index}`}
                      type="button"
                      class="inline-copy"
                      title={`Copy ${label}`}
                      aria-label={`Copy ${label}: ${value}`}
                      onClick={async () => {
                        const ok = await copyNotes(value);
                        store.flash(ok ? `${label} copied.` : "Copy failed.");
                      }}
                    >
                      {value}
                      <span class="copy-mark" aria-hidden="true">⧉</span>
                    </button>
                  );
                })}
              </p>
            )}
            {hasInstructionCopy && <p class="copy-hint">Tap a highlighted value to copy it.</p>}
            {step.fields.map((field) => (
              <label key={field.id} class="walk-field">
                <span>{field.label}{field.required ? " *" : ""}</span>
                {field.type === "fieldkit" && <small>From FieldKit ticket</small>}
                {field.type === "longtext" ? (
                  <textarea rows={3} value={draft[field.key] ?? ""} onInput={(event) => setDraft({ ...draft, [field.key]: event.currentTarget.value })} />
                ) : field.type === "choice" ? (
                  <select value={draft[field.key] ?? ""} onChange={(event) => setDraft({ ...draft, [field.key]: event.currentTarget.value })}>
                    <option value="">Choose</option>
                    {(field.options ?? []).map((option) => <option key={option}>{option}</option>)}
                  </select>
                ) : field.type === "yesno" ? (
                  <select value={draft[field.key] ?? ""} onChange={(event) => setDraft({ ...draft, [field.key]: event.currentTarget.value })}>
                    <option value="">Choose</option>
                    <option>Yes</option>
                    <option>No</option>
                  </select>
                ) : (
                  <input
                    type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "time" ? "time" : "text"}
                    value={draft[field.key] ?? ""}
                    onInput={(event) => setDraft({ ...draft, [field.key]: event.currentTarget.value })}
                  />
                )}
              </label>
            ))}
            {error && <p class="form-error">{error}</p>}
            <div class="row-actions">
              {run.path.length > 0 && (
                <button class="btn" onClick={() => { setRun({ ...run, path: run.path.slice(0, -1), finishedAt: null, notes: null }); setError(""); }}>Back</button>
              )}
              {step.kind === "finish" || step.exits.length === 0 ? (
                <button class="btn primary" onClick={() => advance(null)}>Build notes</button>
              ) : step.exits.map((exit) => (
                <button key={exit.id} class="btn primary" onClick={() => advance(exit.id)}>{exit.label || "Continue"}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
