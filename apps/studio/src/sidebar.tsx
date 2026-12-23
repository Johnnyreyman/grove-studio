import { useEffect, useRef, useState } from "preact/hooks";
import { ACCENTS, searchSteps } from "@grove/core";
import type { StepSearchHit } from "@grove/core";
import { bridge, isDesktop } from "./api";
import { useStore, useUsb } from "./hooks";
import { Mark } from "./mark";
import { store } from "./store";

export function Sidebar() {
  const snap = useStore();
  const usb = useUsb();
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState("");
  const [jobType, setJobType] = useState("");
  const [accent, setAccent] = useState<string>(ACCENTS[0].hex);
  const [find, setFind] = useState("");
  const [findOpen, setFindOpen] = useState(false);
  const [hitIndex, setHitIndex] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId) ?? null;
  const hits = profile && find.trim() ? searchSteps(profile, find) : [];
  const authorized = usb?.devices?.filter((device) => device.state === "device").length ?? 0;

  useEffect(() => {
    const onFind = () => {
      store.setMode("build");
      setFindOpen(true);
      findRef.current?.focus();
      findRef.current?.select();
    };
    window.addEventListener("grove-find", onFind);
    return () => window.removeEventListener("grove-find", onFind);
  }, []);

  function create() {
    store.createProfile(name, jobType, accent);
    setCreating(false);
    setName("");
    setJobType("");
  }

  function jump(hit: StepSearchHit) {
    store.focusNode(hit.nodeId);
    setFindOpen(false);
  }

  return (
    <aside class="sidebar">
      <div class="brand">
        <Mark />
        <div>
          <strong>Grove</strong>
          <span>Studio</span>
        </div>
      </div>
      <p class="brand-line">Process trees that write the notes.</p>
      <nav class="side-tabs" aria-label="Studio tabs">
        <button class={snap.mode === "build" ? "on" : ""} onClick={() => store.setMode("build")}>Tree</button>
        <button class={snap.mode === "form" ? "on" : ""} onClick={() => store.setMode("form")}>Walk the form</button>
        <button class={snap.mode === "runs" ? "on" : ""} onClick={() => store.setMode("runs")}>Runs</button>
      </nav>
      {profile && (
        <div class="side-find">
          <div class="side-find-box">
            <input
              ref={findRef}
              type="search"
              value={find}
              placeholder="Find a step…"
              aria-label="Find a step"
              aria-expanded={findOpen && Boolean(find.trim())}
              onFocus={() => setFindOpen(true)}
              onBlur={() => setFindOpen(false)}
              onInput={(event) => {
                setFind(event.currentTarget.value);
                setHitIndex(0);
                setFindOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  setFindOpen(false);
                  event.currentTarget.blur();
                  return;
                }
                if (!hits.length) return;
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setFindOpen(true);
                  const step = event.key === "ArrowDown" ? 1 : -1;
                  setHitIndex((index) => (index + step + hits.length) % hits.length);
                  return;
                }
                if (event.key === "Enter" && findOpen) {
                  event.preventDefault();
                  const hit = hits[Math.min(hitIndex, hits.length - 1)];
                  if (hit) jump(hit);
                }
              }}
            />
            <kbd>Ctrl F</kbd>
          </div>
          {findOpen && find.trim() && (
            <div class="find-results" role="listbox" aria-label="Matching steps">
              <p class="find-count">
                {hits.length
                  ? `${hits.length} matching step${hits.length === 1 ? "" : "s"}`
                  : `No steps match “${find.trim()}”`}
              </p>
              {hits.map((hit, index) => (
                <button
                  key={hit.nodeId}
                  type="button"
                  role="option"
                  aria-selected={index === hitIndex}
                  class={index === hitIndex ? "find-hit on" : "find-hit"}
                  onPointerDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setHitIndex(index)}
                  onClick={() => jump(hit)}
                >
                  <span class="find-kind">
                    {hit.kind === "finish" ? "Finish" : hit.nodeId === profile.rootId ? "Start" : "Step"}
                  </span>
                  <span class="find-text">
                    <strong>{hit.title}</strong>
                    <small>{hit.detail}</small>
                  </span>
                </button>
              ))}
              {hits.length > 0 && <p class="find-hint">Enter to jump · Esc to close</p>}
            </div>
          )}
        </div>
      )}
      <div class="side-head">
        <span class="label">Trees</span>
        <button class="btn small" onClick={() => setCreating((open) => !open)}>New</button>
      </div>
      {creating && (
        <form class="create" onSubmit={(event) => { event.preventDefault(); create(); }}>
          <input value={name} placeholder="Tree name" onInput={(event) => setName(event.currentTarget.value)} />
          <input value={jobType} placeholder="Job type" onInput={(event) => setJobType(event.currentTarget.value)} />
          <div class="swatches">
            {ACCENTS.map((item) => (
              <button
                type="button"
                class={item.hex === accent ? "swatch on" : "swatch"}
                style={{ background: item.hex }}
                aria-label={item.id}
                onClick={() => setAccent(item.hex)}
              />
            ))}
          </div>
          <button class="btn primary" type="submit">Plant tree</button>
        </form>
      )}
      <div class="side-scroll">
        {snap.library.profiles.map((profile) => (
          <button
            key={profile.id}
            class={profile.id === snap.activeId ? "profile on" : "profile"}
            onClick={() => store.selectProfile(profile.id)}
          >
            <i style={{ background: profile.accent }} />
            <span>
              <strong>{profile.name}</strong>
              <em>{profile.jobType || "General"} · {profile.nodes.length} steps</em>
            </span>
          </button>
        ))}
        {!snap.library.profiles.length && <p class="side-empty">No trees yet. Plant one, or load the sample.</p>}
      </div>
      <div class="side-foot">
        <button class="btn quiet" onClick={() => store.addSample()}>Load sample</button>
        <button class="btn quiet" onClick={() => store.duplicateProfile()} disabled={!snap.activeId}>Duplicate</button>
        {confirming ? (
          <div class="confirm-row">
            <span>Delete this tree? The phone drops it on the next sync.</span>
            <button class="btn danger small" onClick={() => { store.deleteProfile(); setConfirming(false); }}>Delete</button>
            <button class="btn small" onClick={() => setConfirming(false)}>Keep</button>
          </div>
        ) : (
          <button class="btn quiet" onClick={() => setConfirming(true)} disabled={!snap.activeId}>Delete</button>
        )}
        <button class={`btn cable ${authorized ? "live" : ""}`} onClick={() => store.setSync(true)}>
          <span class="dot" />
          {isDesktop() ? (authorized ? `Cable · ${authorized} phone${authorized === 1 ? "" : "s"}` : "Cable") : "Cable"}
        </button>
      </div>
      <button class="import-link" onClick={async () => store.importFiles(await bridge().importFiles())}>Import a tree file</button>
    </aside>
  );
}
