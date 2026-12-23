import { useEffect, useRef, useState } from "preact/hooks";
import { ACCENTS, BUILTIN_KEYS, FIELD_KIT_SOURCES, exampleVars, fillsForm, isFormField, parseChoiceOptions, renderTemplate } from "@grove/core";
import type { FieldDef, FieldKitKey, FieldType, Handoff } from "@grove/core";
import { useStore } from "./hooks";
import { store } from "./store";

const HANDOFFS: { id: Handoff; label: string }[] = [
  { id: "none", label: "Notes only" },
  { id: "clipboard", label: "Copy line" },
  { id: "autofill", label: "Fill form" },
  { id: "both", label: "Copy and fill" },
];

const FIELD_TYPES: { id: FieldType; label: string }[] = [
  { id: "text", label: "Text" },
  { id: "longtext", label: "Long text" },
  { id: "number", label: "Number" },
  { id: "choice", label: "Choice" },
  { id: "yesno", label: "Yes / no" },
  { id: "date", label: "Date" },
  { id: "time", label: "Time" },
  { id: "fieldkit", label: "FieldKit" },
];

function fieldKitPatch(field: FieldDef, source: FieldKitKey): Partial<FieldDef> {
  const detail = FIELD_KIT_SOURCES.find((item) => item.id === source)!;
  const autoLabel = !field.keyTouched && FIELD_KIT_SOURCES.some((item) => item.label === field.label);
  return {
    fieldKit: source,
    placeholder: detail.placeholder,
    ...(autoLabel || field.label === "Detail" ? { label: detail.label } : {}),
  };
}

function fieldTypePatch(field: FieldDef, type: FieldType): Partial<FieldDef> {
  if (type !== "fieldkit") return { type, fieldKit: undefined };
  const source: FieldKitKey = field.fieldKit ?? "ticket";
  return { type, formField: true, ...fieldKitPatch(field, source) };
}

function insertToken(
  element: HTMLTextAreaElement | null,
  token: string,
  value: string,
  apply: (next: string) => void,
) {
  const snippet = `{{${token}}}`;
  if (!element) {
    apply(`${value}${snippet}`);
    return;
  }
  const start = element.selectionStart ?? value.length;
  const end = element.selectionEnd ?? value.length;
  apply(value.slice(0, start) + snippet + value.slice(end));
  requestAnimationFrame(() => {
    element.focus();
    const caret = start + snippet.length;
    element.setSelectionRange(caret, caret);
  });
}

function ChoiceOptionsEditor({ options, onChange, onBlur }: {
  options: string[];
  onChange: (options: string[]) => void;
  onBlur: () => void;
}) {
  const saved = (options ?? []).join("\n");
  const [text, setText] = useState(saved);
  const savedRef = useRef(saved);
  useEffect(() => {
    if (saved !== savedRef.current) {
      savedRef.current = saved;
      setText(saved);
    }
  }, [saved]);
  return (
    <>
      <textarea
        rows={5}
        value={text}
        aria-label="Choice options, one per line"
        placeholder={"One option per line\nExample: Phone\nEmail\nIn person"}
        onBlur={onBlur}
        onInput={(event) => {
          const next = event.currentTarget.value;
          setText(next);
          const parsed = parseChoiceOptions(next);
          savedRef.current = parsed.join("\n");
          onChange(parsed);
        }}
      />
      <p class="hint">Press Enter for another option. Blank lines are ignored; nothing is prefilled.</p>
    </>
  );
}

export function Inspector() {
  const snap = useStore();
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId) ?? null;
  const node = profile?.nodes.find((item) => item.id === snap.selectedId) ?? null;
  const instructionsRef = useRef<HTMLTextAreaElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const clipRef = useRef<HTMLTextAreaElement>(null);
  if (!profile) return null;
  const issues = store.issues();
  const keys = profile.nodes.flatMap((item) => item.fields.map((field) => field.key)).filter(Boolean);
  const example = exampleVars(profile);
  const notePreview = node?.noteLine.trim() ? renderTemplate(node.noteLine, example).text : "";
  const instructionsPreview = node?.instructions.trim() ? renderTemplate(node.instructions, example).text : "";

  return (
    <aside class="inspector">
      <div class="inspector-scroll">
        <section class="block">
          <span class="label">Tree</span>
          <input
            value={profile.name}
            aria-label="Tree name"
            onBlur={() => store.rearmUndo()}
            onInput={(event) => store.updateMeta({ name: event.currentTarget.value })}
          />
          <input
            value={profile.jobType}
            aria-label="Job type"
            placeholder="Job type"
            onBlur={() => store.rearmUndo()}
            onInput={(event) => store.updateMeta({ jobType: event.currentTarget.value })}
          />
          <textarea
            value={profile.summary}
            aria-label="Summary"
            placeholder="What this tree is for"
            rows={2}
            onBlur={() => store.rearmUndo()}
            onInput={(event) => store.updateMeta({ summary: event.currentTarget.value })}
          />
          <div class="swatches">
            {ACCENTS.map((item) => (
              <button
                type="button"
                key={item.id}
                class={item.hex === profile.accent ? "swatch on" : "swatch"}
                style={{ background: item.hex }}
                aria-label={item.id}
                onClick={() => store.mutate((current) => ({ ...current, accent: item.hex }))}
              />
            ))}
          </div>
        </section>

        {!node && (
          <section class="block quiet-block">
            <p>Select a step to edit what it asks, what it writes, and where it goes. Drag a hollow dot onto another step to connect a branch.</p>
          </section>
        )}

        {node && (
          <>
            <section class="block">
              <div class="block-head">
                <span class="label">Step</span>
                <div class="head-actions">
                  {node.id !== profile.rootId && (
                    <button class="text-btn" onClick={() => store.setRoot(node.id)}>Make start</button>
                  )}
                  <button
                    class="text-btn danger"
                    disabled={profile.nodes.length <= 1}
                    title={profile.nodes.length <= 1 ? "A tree needs at least one step" : "Delete this step. Undo with Ctrl+Z."}
                    onClick={() => store.deleteNode(node.id)}
                  >
                    Delete step
                  </button>
                </div>
              </div>
              <input
                value={node.title}
                aria-label="Step title"
                onBlur={() => store.rearmUndo()}
                onInput={(event) => store.updateNode(node.id, { title: event.currentTarget.value })}
              />
              <div class="segmented">
                <button class={node.kind === "step" ? "on" : ""} onClick={() => store.setKind(node.id, "step")}>Step</button>
                <button class={node.kind === "finish" ? "on" : ""} onClick={() => store.setKind(node.id, "finish")}>Finish</button>
              </div>
              <textarea
                ref={instructionsRef}
                value={node.instructions}
                aria-label="Instructions"
                placeholder="What to do on the job. Use {{ticket}} to add a field value."
                rows={4}
                onBlur={() => store.rearmUndo()}
                onInput={(event) => store.updateNode(node.id, { instructions: event.currentTarget.value })}
              />
              <div class="chips">
                {[...keys, ...BUILTIN_KEYS.filter((key) => !keys.includes(key))].map((key) => (
                  <button
                    key={key}
                    class="chip"
                    onClick={() => insertToken(instructionsRef.current, key, node.instructions, (instructions) => store.updateNode(node.id, { instructions }))}
                  >
                    {key}
                  </button>
                ))}
              </div>
              <p class="example">{instructionsPreview || "Field tokens like {{ticket}} are filled in on the phone."}</p>
            </section>

            <section class="block">
              <span class="label">Note line</span>
              <textarea
                ref={noteRef}
                value={node.noteLine}
                aria-label="Note line"
                placeholder="Ticket {{ticket}} closed for {{customer}}."
                rows={3}
                onBlur={() => store.rearmUndo()}
                onInput={(event) => store.updateNode(node.id, { noteLine: event.currentTarget.value })}
              />
              <div class="chips">
                {[...keys, ...BUILTIN_KEYS.filter((key) => !keys.includes(key))].map((key) => (
                  <button key={key} class="chip" onClick={() => insertToken(noteRef.current, key, node.noteLine, (noteLine) => store.updateNode(node.id, { noteLine }))}>
                    {key}
                  </button>
                ))}
              </div>
              <p class="example">{notePreview || "This step won’t add a line until you write one."}</p>
            </section>

            <section class="block">
              <span class="label">Photo</span>
              <label class="check">
                <input
                  type="checkbox"
                  checked={!!node.photo?.enabled}
                  onChange={(event) => store.updateNode(node.id, {
                    photo: {
                      enabled: event.currentTarget.checked,
                      required: node.photo?.required ?? false,
                      note: node.photo?.note ?? false,
                      filename: node.photo?.filename ?? "",
                    },
                  })}
                />
                Save a photo to the camera roll
              </label>
              {node.photo?.enabled && (
                <>
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={!!node.photo.required}
                      onChange={(event) => store.updateNode(node.id, {
                        photo: { ...node.photo!, required: event.currentTarget.checked },
                      })}
                    />
                    Required before continuing
                  </label>
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={!!node.photo.note}
                      onChange={(event) => store.updateNode(node.id, {
                        photo: { ...node.photo!, note: event.currentTarget.checked },
                      })}
                    />
                    Mention the photo in the notes
                  </label>
                  <input
                    value={node.photo.filename}
                    aria-label="Photo filename"
                    placeholder="Filename. Blank uses the step title."
                    onBlur={() => store.rearmUndo()}
                    onInput={(event) => store.updateNode(node.id, {
                      photo: { ...node.photo!, filename: event.currentTarget.value },
                    })}
                  />
                  <p class="hint">Saved in the camera roll as “{node.photo.filename.trim() || node.title || "this step"}.jpg”. Use any field token, such as {"{{ticket}}"} or {"{{title}}"}, to build the name.</p>
                </>
              )}
            </section>

            <section class="block">
              <span class="label">When this step is done</span>
              <div class="segmented wrap">
                {HANDOFFS.map((item) => (
                  <button key={item.id} class={node.handoff === item.id ? "on" : ""} onClick={() => store.setHandoff(node.id, item.id)}>
                    {item.label}
                  </button>
                ))}
              </div>
              {(node.handoff === "clipboard" || node.handoff === "both") && (
                <>
                  <input
                    value={node.clipboardLabel}
                    aria-label="Copy button label"
                    placeholder="Button label"
                    onBlur={() => store.rearmUndo()}
                    onInput={(event) => store.updateNode(node.id, { clipboardLabel: event.currentTarget.value })}
                  />
                  <textarea
                    ref={clipRef}
                    value={node.clipboardTemplate}
                    aria-label="Clipboard line"
                    placeholder="Leave blank to copy the note line"
                    rows={3}
                    onBlur={() => store.rearmUndo()}
                    onInput={(event) => store.updateNode(node.id, { clipboardTemplate: event.currentTarget.value })}
                  />
                  <p class="hint">Copied to the clipboard so you can paste it into a form. The note line is still kept for the finished write-up.</p>
                </>
              )}
              {(node.handoff === "autofill" || node.handoff === "both") && (
                <p class="hint">Check the fields above to add them to the walking form. Grove Field shows each value by its label, one at a time, so you can paste it into the form.</p>
              )}
              {!fillsForm(node) && (node.fields.some(isFormField) || !!node.mappings.length) && (
                <p class="hint">Checked form fields stay on this step, but only <strong>Fill form</strong> or <strong>Copy and fill</strong> will walk them into a form.</p>
              )}
            </section>

            <section class="block">
              <div class="block-head">
                <span class="label">Fields</span>
                <button class="text-btn" onClick={() => store.addField(node.id)}>Add</button>
              </div>
              {node.fields.map((field, index) => (
                <div class="field-card" key={field.id}>
                  <div class="split">
                    <input
                      value={field.label}
                      aria-label="Field label"
                      onBlur={() => store.rearmUndo()}
                      onInput={(event) => store.updateField(node.id, field.id, { label: event.currentTarget.value })}
                    />
                    <select
                      value={field.type}
                      aria-label="Field type"
                      onChange={(event) => store.updateField(node.id, field.id, fieldTypePatch(field, event.currentTarget.value as FieldType))}
                    >
                      {FIELD_TYPES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                    </select>
                  </div>
                  <div class="split">
                    <label>Key
                      <input
                        class="mono"
                        value={field.key}
                        onBlur={() => store.rearmUndo()}
                        onInput={(event) => store.updateField(node.id, field.id, { key: event.currentTarget.value })}
                      />
                    </label>
                  </div>
                  {field.type === "fieldkit" && (
                    <>
                      <label>FieldKit value
                        <select
                          aria-label="FieldKit value"
                          value={field.fieldKit ?? "ticket"}
                          onChange={(event) => store.updateField(node.id, field.id, fieldKitPatch(field, event.currentTarget.value as FieldKitKey))}
                        >
                          {FIELD_KIT_SOURCES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                        </select>
                      </label>
                      <p class="hint">Filled in automatically from the linked FieldKit ticket when a walk opens from Tickets. In Grove Field on the phone it works like a normal text field.</p>
                    </>
                  )}
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={isFormField(field)}
                      onChange={(event) => store.updateField(node.id, field.id, { formField: event.currentTarget.checked })}
                    />
                    Add this field to the walking form
                  </label>
                  <label class="check">
                    <input
                      type="checkbox"
                      checked={field.required}
                      onChange={(event) => store.updateField(node.id, field.id, { required: event.currentTarget.checked })}
                    />
                    Required
                  </label>
                  {field.type === "choice" && (
                    <ChoiceOptionsEditor
                      options={field.options ?? []}
                      onBlur={() => store.rearmUndo()}
                      onChange={(options) => store.updateField(node.id, field.id, { options })}
                    />
                  )}
                  <input
                    value={field.placeholder ?? ""}
                    placeholder="Example value"
                    onBlur={() => store.rearmUndo()}
                    onInput={(event) => store.updateField(node.id, field.id, { placeholder: event.currentTarget.value })}
                  />
                  <div class="card-actions">
                    <button class="text-btn" disabled={index === 0} onClick={() => store.moveField(node.id, field.id, -1)}>Up</button>
                    <button class="text-btn" disabled={index === node.fields.length - 1} onClick={() => store.moveField(node.id, field.id, 1)}>Down</button>
                    <button class="text-btn danger" onClick={() => store.removeField(node.id, field.id)}>Remove</button>
                  </div>
                </div>
              ))}
              {!node.fields.length && <p class="hint">No questions on this step. Add a field if the notes need something only the person on the job knows.</p>}
            </section>

            {(node.handoff === "autofill" || node.handoff === "both") && (
              <section class="block">
                <div class="block-head">
                  <span class="label">Composed form fields</span>
                  <button class="text-btn" onClick={() => store.addMapping(node.id)}>Add</button>
                </div>
                {node.mappings.map((mapping) => (
                  <div class="field-card" key={mapping.id}>
                    <input
                      class="mono"
                      value={mapping.formField}
                      placeholder="closeout_summary"
                      aria-label="Form field"
                      onBlur={() => store.rearmUndo()}
                      onInput={(event) => store.updateMapping(node.id, mapping.id, { formField: event.currentTarget.value })}
                    />
                    <textarea
                      value={mapping.template}
                      rows={2}
                      placeholder="{{ticket}} · {{finding}}"
                      onBlur={() => store.rearmUndo()}
                      onInput={(event) => store.updateMapping(node.id, mapping.id, { template: event.currentTarget.value })}
                    />
                    <button class="text-btn danger" onClick={() => store.removeMapping(node.id, mapping.id)}>Remove</button>
                  </div>
                ))}
              </section>
            )}

            {node.kind === "step" && (
              <section class="block">
                <div class="block-head">
                  <span class="label">Branches</span>
                  <button class="text-btn" onClick={() => store.addExit(node.id)}>Add</button>
                </div>
                {node.exits.map((exit) => (
                  <div class="field-card" key={exit.id}>
                    <input
                      value={exit.label}
                      aria-label="Branch label"
                      onBlur={() => store.rearmUndo()}
                      onInput={(event) => store.updateExit(node.id, exit.id, { label: event.currentTarget.value })}
                    />
                    <select
                      value={exit.targetId ?? ""}
                      aria-label="Branch target"
                      onChange={(event) => store.connect(node.id, exit.id, event.currentTarget.value || null)}
                    >
                      <option value="">Not connected</option>
                      {profile.nodes.filter((item) => item.id !== node.id).map((item) => (
                        <option key={item.id} value={item.id}>{item.title || "Untitled"}</option>
                      ))}
                    </select>
                    <input
                      value={exit.noteLine ?? ""}
                      placeholder="Note if this branch is taken"
                      onBlur={() => store.rearmUndo()}
                      onInput={(event) => store.updateExit(node.id, exit.id, { noteLine: event.currentTarget.value })}
                    />
                    <button class="text-btn danger" onClick={() => store.removeExit(node.id, exit.id)}>Remove branch</button>
                  </div>
                ))}
              </section>
            )}
          </>
        )}

        {!!issues.length && (
          <section class="block">
            <span class="label">Checks</span>
            <ul class="issues">
              {issues.map((issue, index) => (
                <li key={`${issue.message}-${index}`}>
                  <button class={issue.level} onClick={() => issue.nodeId && store.selectNode(issue.nodeId)}>
                    {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}
