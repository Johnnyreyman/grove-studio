import { useEffect } from "preact/hooks";
import { bridge } from "./api";
import { Canvas } from "./canvas";
import { FormOrder } from "./formorder";
import { useStore } from "./hooks";
import { Inspector } from "./inspector";
import { Preview } from "./preview";
import { Runs } from "./runs";
import { Sidebar } from "./sidebar";
import { store } from "./store";
import { SyncPanel } from "./syncpanel";

export function App() {
  const snap = useStore();
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId) ?? null;
  const showInspector = Boolean(profile && snap.mode === "build");

  useEffect(() => {
    const stopSave = store.subscribe(() => {
      if (store.takeDirty()) {
        bridge().save(store.library).catch((error) => {
          store.flash(error instanceof Error ? error.message : "Could not save.");
        });
      }
    });
    const stopRemote = bridge().onLibrary((library) => store.applyRemote(library));
    store.boot().catch((error) => {
      store.flash(error instanceof Error ? error.message : "Could not open the library.");
    });
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable);
      const meta = event.metaKey || event.ctrlKey;
      if (meta && event.key.toLowerCase() === "f") {
        event.preventDefault();
        window.dispatchEvent(new Event("grove-find"));
        return;
      }
      if (meta && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
        return;
      }
      if (typing) return;
      if ((event.key === "Delete" || event.key === "Backspace") && store.node()) {
        event.preventDefault();
        const id = store.node()?.id;
        if (id) store.deleteNode(id);
      }
      if (meta && event.key.toLowerCase() === "d") {
        event.preventDefault();
        store.duplicateNode();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      stopSave();
      stopRemote();
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (!snap.loaded) {
    return <div class="boot">Opening the grove…</div>;
  }

  return (
    <div class={showInspector ? "shell with-inspector" : "shell"}>
      <Sidebar />
      <section class="work">
        {profile && (
          <header class="toolbar">
            <div>
              <strong>{profile.name}</strong>
              <span>{profile.jobType}</span>
            </div>
            <div class="tools">
              {snap.mode === "build" && (
                <>
                  <button class="btn" onClick={() => window.dispatchEvent(new Event("grove-find"))}>Find step</button>
                  <button class="btn" onClick={() => store.addNode("step")}>Add step</button>
                  <button class="btn" onClick={() => store.addNode("finish")}>Add finish</button>
                  <button class="btn" onClick={() => store.tidy()}>Tidy</button>
                  <button class="btn" onClick={() => window.dispatchEvent(new Event("grove-compact"))}>Compact</button>
                  <button class="btn" onClick={() => window.dispatchEvent(new Event("grove-main-branch"))}>Main branch</button>
                  <button class="btn" onClick={() => window.dispatchEvent(new Event("grove-fit"))}>Fit</button>
                  <button class="btn" disabled={!store.node()} onClick={() => store.duplicateNode()}>Duplicate</button>
                  <button class="btn" onClick={() => store.undo()} disabled={!snap.canUndo}>Undo</button>
                  <button class="btn" onClick={() => store.redo()} disabled={!snap.canRedo}>Redo</button>
                </>
              )}
              <button class="btn" onClick={() => store.setPreview(true)}>Preview walk</button>
              <button class="btn primary" onClick={async () => {
                const saved = await bridge().exportProfile(profile);
                if (saved) store.flash(`Saved ${saved.split(/[/\\]/).pop()}. Import that file in Grove Field.`);
              }}>Export config</button>
            </div>
          </header>
        )}
        {profile && snap.mode === "build" && <Canvas />}
        {profile && snap.mode === "form" && <FormOrder />}
        {profile && snap.mode === "runs" && <Runs />}
        {!profile && (
          <div class="welcome">
            <p class="label">Grove Studio</p>
            <h1>Plant a process. Harvest the notes.</h1>
            <p>Build a tree for a job you repeat. Each step can ask a question, branch, copy a line to the clipboard, or name the form field it fills. Grove Field walks that tree on the phone and hands you the write-up.</p>
            <div class="row-actions">
              <button class="btn primary" onClick={() => store.createProfile("New closeout", "", "#1e6b45")}>New tree</button>
              <button class="btn" onClick={() => store.addSample()}>Open the sample</button>
            </div>
          </div>
        )}
        <footer class="statusbar">
          <span>{snap.notice || (profile ? `${profile.nodes.length} steps` : "No tree open")}</span>
          <span>{profile?.sample ? "Sample · edit it and it becomes yours" : ""}</span>
        </footer>
      </section>
      {showInspector && <Inspector />}
      {snap.syncOpen && <SyncPanel />}
      {snap.previewOpen && <Preview />}
    </div>
  );
}
