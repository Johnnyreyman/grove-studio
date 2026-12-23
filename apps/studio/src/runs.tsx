import { useState } from "preact/hooks";
import { elapsedMs, filledFields, formatDuration, formatWhen, stepTimes, walkFormEntries } from "@grove/core";
import { copyNotes } from "./api";
import { useStore } from "./hooks";
import { store } from "./store";

export function Runs() {
  const snap = useStore();
  const runs = snap.library.runs.filter((run) => !snap.activeId || run.profileId === snap.activeId || snap.mode === "runs");
  const scoped = snap.library.runs.filter((run) => run.profileId === snap.activeId);
  const list = scoped.length ? scoped : snap.library.runs;
  const [openId, setOpenId] = useState<string | null>(list[0]?.id ?? null);
  const open = list.find((run) => run.id === openId) ?? null;
  const openProfile = open ? snap.library.profiles.find((item) => item.id === open.profileId) ?? null : null;
  const formItems = open?.notes && openProfile ? walkFormEntries(openProfile, open, open.notes) : open?.notes?.autofill ?? [];
  void runs;

  return (
    <div class="runs">
      <div class="run-list">
        {list.map((run) => (
          <button key={run.id} class={run.id === openId ? "run on" : "run"} onClick={() => setOpenId(run.id)}>
            <strong>{run.profileName}</strong>
            <em>{run.finishedAt ? `${formatDuration(elapsedMs(run.startedAt, run.finishedAt))} · ${formatWhen(run.finishedAt)}` : "In progress"} · {run.deviceName}</em>
          </button>
        ))}
        {!list.length && <p class="side-empty">No walks yet. They show up here after Grove Field syncs, or after you save a walk from Studio.</p>}
      </div>
      <div class="run-detail">
        {open?.notes ? (
          <>
            <div class="row-actions">
              <button class="btn primary" onClick={() => copyNotes(open.notes?.text ?? "")}>Copy notes</button>
              {!!open.notes.formSheet && (
                <button class="btn" onClick={() => copyNotes(open.notes?.formSheet ?? "")}>Copy form fields</button>
              )}
            </div>
            <pre class="ticket">{open.notes.text}</pre>
            {!!(open.notes.steps ?? stepTimes(open)).length && (
              <ul class="fill-list">
                {(open.notes.steps ?? stepTimes(open)).map((step, index) => (
                  <li key={`${step.stepId}-${index}`}>
                    <span>{step.stepTitle}</span>
                    <strong>{step.label}</strong>
                  </li>
                ))}
              </ul>
            )}
            {!!(open.notes.filled ?? filledFields(open)).length && (
              <>
                <span class="label">Filled fields &amp; branches</span>
                <ul class="fill-list summary">
                  {(open.notes.filled ?? filledFields(open)).map((entry, index) => (
                    <li key={`${entry.stepId}-${entry.label}-${index}`}>
                      <span>
                        {entry.label}
                        <small>{entry.kind === "branch" ? entry.time : `${entry.stepTitle} · ${entry.time}`}</small>
                      </span>
                      <strong>{entry.value}</strong>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!!formItems.length && (
              <ul class="fill-list">
                {formItems.map((entry) => (
                  <li key={entry.formField}>
                    <span>{entry.label || entry.formField}</span>
                    <strong>{entry.value}</strong>
                    <button class="text-btn" onClick={() => copyNotes(entry.value)}>Copy</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : open ? (
          <p class="side-empty">This walk isn’t finished, so there aren’t notes yet.</p>
        ) : (
          <p class="side-empty">Select a walk.</p>
        )}
        <button class="text-btn" onClick={() => store.setMode("build")}>Back to the tree</button>
      </div>
    </div>
  );
}
