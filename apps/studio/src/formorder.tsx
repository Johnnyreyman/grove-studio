import { orderedWalkingFormOptions } from "@grove/core";
import { useStore } from "./hooks";
import { store } from "./store";

export function FormOrder() {
  const snap = useStore();
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId) ?? null;
  if (!profile) {
    return (
      <div class="welcome">
        <p class="label">Walk the form</p>
        <h1>Open a tree first</h1>
        <p>Pick a tree in the sidebar, then set the order its values appear when Grove Field walks you through a form.</p>
      </div>
    );
  }

  const options = orderedWalkingFormOptions(profile);
  const move = (index: number, by: number) => {
    const target = index + by;
    if (target < 0 || target >= options.length) return;
    const next = options.map((option) => option.formField);
    [next[index], next[target]] = [next[target]!, next[index]!];
    store.setFormOrder(next);
  };

  return (
    <div class="form-page">
      <header class="form-page-head">
        <div>
          <p class="label">Walk the form</p>
          <h1>Set the paste order</h1>
          <p>Grove Field walks these values one at a time. Put them in the order of the form you fill out; anything left out follows the tree.</p>
        </div>
        <button class="btn" disabled={!profile.formOrder?.length} onClick={() => store.setFormOrder([])}>Use walk order</button>
      </header>

      <div class="form-options">
        <label class="check">
          <input
            type="checkbox"
            checked={!!profile.notesInForm}
            onChange={(event) => store.setNotesInForm(event.currentTarget.checked)}
          />
          Add the finished notes to the walking form
        </label>
        <p class="hint">Grove Field will offer the notes as one more value to copy, in the order you set below.</p>
      </div>

      {options.length ? (
        <ol class="form-order-list">
          {options.map((option, index) => (
            <li class={option.kind === "notes" ? "form-order-item notes" : "form-order-item"} key={option.formField}>
              <span class="order-number">{index + 1}</span>
              <span class="order-detail">
                <strong>{option.label}</strong>
                <small>{option.stepTitle} · {option.kind === "mapping" ? "composed value" : option.kind === "notes" ? "finished notes" : "field"}</small>
              </span>
              <span class="card-actions">
                <button class="btn small" disabled={index === 0} aria-label={`Move ${option.label} up`} onClick={() => move(index, -1)}>Up</button>
                <button class="btn small" disabled={index === options.length - 1} aria-label={`Move ${option.label} down`} onClick={() => move(index, 1)}>Down</button>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <div class="form-empty">
          <p>No form values yet. In the <strong>Tree</strong> tab, check <strong>Add this field to the walking form</strong> on a field or add a composed form field.</p>
          <button class="btn primary" onClick={() => store.setMode("build")}>Back to the tree</button>
        </div>
      )}

      <p class="hint">Changes save with the tree and travel to Grove Field when you sync or export the config.</p>
    </div>
  );
}
