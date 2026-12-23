import {
  blankProfile,
  cloneProfile,
  compactPositions,
  mainBranchPositions,
  deleteProfileFromLibrary,
  estimatedNodeSize,
  findFreePosition,
  isFreeSpot,
  makeExit,
  makeField,
  makeNode,
  migrateProfiles,
  nodeRect,
  nowIso,
  parseGroveFile,
  rectsOverlap,
  sampleServiceProfile,
  separateNodes,
  tidyPositions,
  touch,
  uid,
  uniqueKey,
  upsertProfile,
  upsertRun,
  validateProfile,
} from "@grove/core";
import type { FieldDef, Handoff, Library, Profile, Run, SizeOf, StepKind, StepNode, Tombstone } from "@grove/core";
import { bridge } from "./api";

export type Mode = "build" | "runs" | "form";

interface Snapshot {
  loaded: boolean;
  library: Library;
  activeId: string | null;
  selectedId: string | null;
  focusId: string | null;
  focusToken: number;
  mode: Mode;
  syncOpen: boolean;
  previewOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  notice: string;
}

type Listener = () => void;

function mapNode(profile: Profile, id: string, recipe: (node: StepNode) => StepNode): Profile {
  return {
    ...profile,
    nodes: profile.nodes.map((node) => (node.id === id ? recipe(node) : node)),
  };
}

class Store {
  library: Library = {
    format: "grove-library",
    formatVersion: 1,
    deviceId: "local",
    deviceName: "Grove Studio",
    profiles: [],
    tombstones: [],
    runs: [],
  };
  activeId: string | null = null;
  selectedId: string | null = null;
  focusId: string | null = null;
  focusToken = 0;
  mode: Mode = "build";
  syncOpen = false;
  previewOpen = false;
  loaded = false;
  notice = "";
  private dirty = false;
  private undoArmed = true;
  private past: string[] = [];
  private future: string[] = [];
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  snapshot(): Snapshot {
    return {
      loaded: this.loaded,
      library: this.library,
      activeId: this.activeId,
      selectedId: this.selectedId,
      focusId: this.focusId,
      focusToken: this.focusToken,
      mode: this.mode,
      syncOpen: this.syncOpen,
      previewOpen: this.previewOpen,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      notice: this.notice,
    };
  }

  profile(): Profile | null {
    return this.library.profiles.find((item) => item.id === this.activeId) ?? null;
  }

  node(): StepNode | null {
    return this.profile()?.nodes.find((item) => item.id === this.selectedId) ?? null;
  }

  issues() {
    const profile = this.profile();
    return profile ? validateProfile(profile) : [];
  }

  takeDirty(): boolean {
    const was = this.dirty;
    this.dirty = false;
    return was;
  }

  private emit() {
    for (const listener of this.listeners) listener();
  }

  private replaceProfile(profile: Profile, options: { history?: boolean; touch?: boolean } = {}) {
    const next = options.touch === false ? profile : touch(profile);
    this.library = upsertProfile({ ...this.library, seeded: true }, next);
    this.activeId = next.id;
    this.dirty = true;
    this.emit();
  }

  private pushUndo() {
    const profile = this.profile();
    if (!profile) return;
    this.past.push(JSON.stringify(profile));
    if (this.past.length > 60) this.past.shift();
    this.future = [];
  }

  armUndo() {
    if (!this.undoArmed) return;
    this.pushUndo();
    this.undoArmed = false;
  }

  rearmUndo() {
    this.undoArmed = true;
  }

  private edit(recipe: (profile: Profile) => Profile) {
    const profile = this.profile();
    if (!profile) return;
    this.replaceProfile(recipe(profile));
  }

  mutate(recipe: (profile: Profile) => Profile) {
    this.pushUndo();
    this.undoArmed = true;
    this.edit(recipe);
  }

  async boot() {
    const incoming = await bridge().load();
    const profiles = migrateProfiles(incoming.profiles);
    let next = { ...incoming, profiles };
    if (profiles.some((profile, index) => profile !== incoming.profiles[index])) this.dirty = true;
    if (!next.profiles.length && !next.seeded && !(next.tombstones ?? []).length) {
      next = { ...next, seeded: true, profiles: [sampleServiceProfile()] };
      this.dirty = true;
    }
    this.library = next;
    const saved = localStorage.getItem("grove.studio.active");
    this.activeId = next.profiles.some((item) => item.id === saved) ? saved : next.profiles[0]?.id ?? null;
    this.loaded = true;
    this.emit();
  }

  applyRemote(incoming: Library) {
    const tombs = new Map<string, Tombstone>();
    for (const item of [...this.library.tombstones, ...(incoming.tombstones ?? [])]) {
      const prev = tombs.get(item.id);
      if (!prev || item.revision >= prev.revision) tombs.set(item.id, item);
    }
    const profiles = new Map(this.library.profiles.map((item) => [item.id, item]));
    for (const profile of incoming.profiles ?? []) {
      const current = profiles.get(profile.id);
      if (!current || profile.revision > current.revision) profiles.set(profile.id, profile);
    }
    for (const [id, tombstone] of tombs) {
      const current = profiles.get(id);
      if (current && tombstone.revision >= current.revision) profiles.delete(id);
    }
    const runs = new Map<string, Run>();
    for (const run of [...this.library.runs, ...(incoming.runs ?? [])]) {
      const prev = runs.get(run.id);
      if (!prev || run.updatedAt >= prev.updatedAt) runs.set(run.id, run);
    }
    this.library = {
      ...this.library,
      deviceId: incoming.deviceId || this.library.deviceId,
      deviceName: incoming.deviceName || this.library.deviceName,
      seeded: Boolean(incoming.seeded || this.library.seeded),
      profiles: migrateProfiles([...profiles.values()]),
      tombstones: [...tombs.values()],
      runs: [...runs.values()].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1)),
    };
    if (this.activeId && !profiles.has(this.activeId)) this.activeId = this.library.profiles[0]?.id ?? null;
    this.emit();
  }

  selectProfile(id: string) {
    this.activeId = id;
    this.selectedId = null;
    this.focusId = null;
    this.past = [];
    this.future = [];
    localStorage.setItem("grove.studio.active", id);
    this.emit();
  }

  setMode(mode: Mode) {
    this.mode = mode;
    this.emit();
  }

  setSync(open: boolean) {
    this.syncOpen = open;
    this.emit();
  }

  setPreview(open: boolean) {
    this.previewOpen = open;
    this.emit();
  }

  selectNode(id: string | null) {
    this.selectedId = id;
    this.focusId = null;
    this.emit();
  }

  /** Jump to a step from search: open the tree canvas, select it, and center it. */
  focusNode(id: string) {
    const profile = this.profile();
    if (!profile?.nodes.some((node) => node.id === id)) return;
    this.mode = "build";
    this.selectedId = id;
    this.focusId = id;
    this.focusToken += 1;
    this.emit();
  }

  flash(notice: string) {
    this.notice = notice;
    this.emit();
  }

  createProfile(name: string, jobType: string, accent: string) {
    const profile = blankProfile(name, jobType, accent);
    this.library = upsertProfile({ ...this.library, seeded: true }, profile);
    this.activeId = profile.id;
    this.selectedId = profile.rootId;
    this.focusId = null;
    this.mode = "build";
    this.past = [];
    this.future = [];
    this.dirty = true;
    localStorage.setItem("grove.studio.active", profile.id);
    this.emit();
  }

  addSample() {
    const existing = this.library.profiles.find((item) => item.id === "prof_service_closeout");
    const profile = existing ? cloneProfile(sampleServiceProfile(), "Service closeout sample") : sampleServiceProfile();
    this.library = upsertProfile({ ...this.library, seeded: true }, profile);
    this.activeId = profile.id;
    this.selectedId = null;
    this.focusId = null;
    this.dirty = true;
    this.emit();
  }

  duplicateProfile() {
    const profile = this.profile();
    if (!profile) return;
    const copy = cloneProfile(profile);
    this.library = upsertProfile(this.library, copy);
    this.activeId = copy.id;
    this.selectedId = null;
    this.focusId = null;
    this.past = [];
    this.future = [];
    this.dirty = true;
    this.emit();
  }

  deleteProfile() {
    const id = this.activeId;
    if (!id) return;
    this.library = deleteProfileFromLibrary({ ...this.library, seeded: true }, id);
    this.activeId = this.library.profiles[0]?.id ?? null;
    this.selectedId = null;
    this.focusId = null;
    this.past = [];
    this.future = [];
    this.dirty = true;
    this.emit();
  }

  updateMeta(patch: Partial<Pick<Profile, "name" | "jobType" | "summary" | "accent">>) {
    this.armUndo();
    this.edit((profile) => ({ ...profile, ...patch }));
  }

  setFormOrder(formOrder: string[]) {
    this.mutate((profile) => ({ ...profile, formOrder }));
  }

  setNotesInForm(notesInForm: boolean) {
    this.mutate((profile) => ({ ...profile, notesInForm }));
  }

  updateNode(id: string, patch: Partial<StepNode>) {
    this.armUndo();
    this.edit((profile) => mapNode(profile, id, (node) => ({ ...node, ...patch })));
  }

  setKind(id: string, kind: StepKind) {
    this.mutate((profile) => mapNode(profile, id, (node) => {
      if (kind === "finish") return { ...node, kind, exits: [] };
      return { ...node, kind, exits: node.exits.length ? node.exits : [makeExit("Next")] };
    }));
  }

  setHandoff(id: string, handoff: Handoff) {
    this.mutate((profile) => mapNode(profile, id, (node) => ({ ...node, handoff })));
  }

  addNode(kind: StepKind, sizeOf: SizeOf = estimatedNodeSize) {
    const profile = this.profile();
    if (!profile) return;
    const selected = profile.nodes.find((node) => node.id === this.selectedId);
    // Never drop a new card on top of an existing one; find free canvas space.
    const placeholder = makeNode(kind, 0, 0);
    const spot = findFreePosition(
      profile.nodes,
      selected ? { x: selected.x + 336, y: selected.y } : { x: 80, y: 72 },
      sizeOf(placeholder),
      sizeOf,
    );
    const node = { ...placeholder, x: spot.x, y: spot.y };
    this.mutate((current) => {
      let nodes = [...current.nodes, node];
      if (selected && selected.kind !== "finish") {
        const empty = selected.exits.find((exit) => !exit.targetId);
        if (empty) {
          nodes = nodes.map((item) => item.id === selected.id
            ? { ...item, exits: item.exits.map((exit) => exit.id === empty.id ? { ...exit, targetId: node.id } : exit) }
            : item);
        }
      }
      return { ...current, nodes, rootId: current.rootId || node.id };
    });
    this.selectedId = node.id;
    this.emit();
  }

  duplicateNode(sizeOf: SizeOf = estimatedNodeSize) {
    const profile = this.profile();
    const node = this.node();
    if (!profile || !node) return;
    const copy = makeNode(node.kind, node.x, node.y, `${node.title} copy`);
    copy.instructions = node.instructions;
    copy.noteLine = node.noteLine;
    copy.handoff = node.handoff;
    copy.clipboardTemplate = node.clipboardTemplate;
    copy.clipboardLabel = node.clipboardLabel;
    copy.fields = node.fields.map((field) => ({ ...field, id: uid("fld"), options: [...(field.options ?? [])] }));
    copy.mappings = node.mappings.map((mapping) => ({ ...mapping, id: uid("map") }));
    copy.exits = node.kind === "finish" ? [] : node.exits.map((exit) => ({ ...exit, id: uid("ex"), targetId: null }));
    // Place the duplicate in free space rather than on top of the original.
    const spot = findFreePosition(
      profile.nodes,
      { x: node.x + 28, y: node.y + 28 },
      sizeOf(copy),
      sizeOf,
    );
    copy.x = spot.x;
    copy.y = spot.y;
    this.mutate((current) => ({ ...current, nodes: [...current.nodes, copy] }));
    this.selectedId = copy.id;
    this.emit();
  }

  deleteNode(id: string) {
    const profile = this.profile();
    if (!profile) return;
    if (profile.nodes.length <= 1) {
      this.flash("A tree needs at least one step.");
      return;
    }
    if (this.selectedId === id) this.selectedId = null;
    this.mutate((current) => {
      const nodes = current.nodes
        .filter((node) => node.id !== id)
        .map((node) => ({
          ...node,
          exits: node.exits.map((exit) => exit.targetId === id ? { ...exit, targetId: null } : exit),
        }));
      const rootId = current.rootId === id ? nodes[0]?.id ?? "" : current.rootId;
      return { ...current, nodes, rootId };
    });
    this.flash("Step deleted. Undo with Ctrl+Z.");
  }

  /**
   * Move a card, refusing any position that would overlap another card.
   * `sizeOf` supplies physical card sizes (the canvas passes measured values).
   */
  moveNode(id: string, x: number, y: number, sizeOf: SizeOf = estimatedNodeSize) {
    const profile = this.profile();
    if (!profile) return;
    const node = profile.nodes.find((item) => item.id === id);
    if (!node) return;
    const nx = Math.round(Number.isFinite(x) ? x : node.x);
    const ny = Math.round(Number.isFinite(y) ? y : node.y);
    if (nx === node.x && ny === node.y) return;
    const size = sizeOf(node);
    // Hard limit: a card can never sit on top of another card.
    const rect = { x: nx, y: ny, w: size.w, h: size.h };
    const blocked = profile.nodes.some(
      (other) => other.id !== id && rectsOverlap(rect, nodeRect(other, sizeOf)),
    );
    if (blocked) return;
    this.library = upsertProfile(this.library, {
      ...profile,
      nodes: profile.nodes.map((item) => item.id === id ? { ...item, x: nx, y: ny } : item),
    });
    this.dirty = true;
    this.emit();
  }

  commitMove() {
    const profile = this.profile();
    if (!profile) return;
    this.replaceProfile(profile);
  }

  setRoot(id: string) {
    this.mutate((profile) => ({ ...profile, rootId: id }));
  }

  tidy() {
    this.mutate((profile) => ({ ...profile, nodes: tidyPositions(profile) }));
  }

  /** Pack cards tightly with minimal gaps; still no overlaps. */
  compact(sizeOf: SizeOf = estimatedNodeSize) {
    this.mutate((profile) => ({ ...profile, nodes: compactPositions(profile, sizeOf) }));
  }

  /** Main branch mode: straight main branch, branch cards lined up via their original branch. */
  mainBranch(sizeOf: SizeOf = estimatedNodeSize) {
    this.mutate((profile) => ({ ...profile, nodes: mainBranchPositions(profile, sizeOf) }));
  }

  /** Push any physically overlapping cards apart; no-op when nothing overlaps. */
  resolveOverlaps(sizeOf: SizeOf = estimatedNodeSize) {
    const profile = this.profile();
    if (!profile) return;
    const nodes = separateNodes(profile.nodes, sizeOf);
    if (nodes === profile.nodes) return;
    this.edit((current) => ({ ...current, nodes }));
  }

  connect(nodeId: string, exitId: string, targetId: string | null) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      exits: node.exits.map((exit) => exit.id === exitId ? { ...exit, targetId } : exit),
    })));
  }

  addExit(nodeId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      exits: [...node.exits, makeExit(node.exits.length ? "Otherwise" : "Next")],
    })));
  }

  updateExit(nodeId: string, exitId: string, patch: Partial<StepNode["exits"][number]>) {
    this.armUndo();
    this.edit((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      exits: node.exits.map((exit) => exit.id === exitId ? { ...exit, ...patch } : exit),
    })));
  }

  removeExit(nodeId: string, exitId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      exits: node.exits.filter((exit) => exit.id !== exitId),
    })));
  }

  addField(nodeId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => {
      const taken = profile.nodes.flatMap((item) => item.fields.map((field) => field.key));
      return { ...node, fields: [...node.fields, makeField("Detail", taken)] };
    }));
  }

  updateField(nodeId: string, fieldId: string, patch: Partial<FieldDef>) {
    this.armUndo();
    this.edit((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      fields: node.fields.map((field) => {
        if (field.id !== fieldId) return field;
        const next: FieldDef = { ...field, ...patch };
        if (patch.label != null && !field.keyTouched && patch.key == null) {
          const taken = profile.nodes.flatMap((item) => item.fields.filter((other) => other.id !== field.id).map((other) => other.key));
          next.key = uniqueKey(patch.label, taken);
        }
        if (patch.key != null) next.keyTouched = true;
        return next;
      }),
    })));
  }

  removeField(nodeId: string, fieldId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      fields: node.fields.filter((field) => field.id !== fieldId),
    })));
  }

  moveField(nodeId: string, fieldId: string, direction: -1 | 1) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => {
      const index = node.fields.findIndex((field) => field.id === fieldId);
      const swap = index + direction;
      if (index < 0 || swap < 0 || swap >= node.fields.length) return node;
      const fields = node.fields.slice();
      const current = fields[index];
      const other = fields[swap];
      if (!current || !other) return node;
      fields[index] = other;
      fields[swap] = current;
      return { ...node, fields };
    }));
  }

  addMapping(nodeId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      mappings: [...node.mappings, { id: uid("map"), formField: "", template: "", label: "" }],
    })));
  }

  updateMapping(nodeId: string, mappingId: string, patch: Partial<StepNode["mappings"][number]>) {
    this.armUndo();
    this.edit((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      mappings: node.mappings.map((mapping) => mapping.id === mappingId ? { ...mapping, ...patch } : mapping),
    })));
  }

  removeMapping(nodeId: string, mappingId: string) {
    this.mutate((profile) => mapNode(profile, nodeId, (node) => ({
      ...node,
      mappings: node.mappings.filter((mapping) => mapping.id !== mappingId),
    })));
  }

  undo() {
    const profile = this.profile();
    const raw = this.past.pop();
    if (!profile || !raw) return;
    this.future.push(JSON.stringify(profile));
    const restored = JSON.parse(raw) as Profile;
    restored.revision = Math.max(restored.revision, profile.revision) + 1;
    restored.updatedAt = nowIso();
    this.undoArmed = true;
    this.replaceProfile(restored, { touch: false });
  }

  redo() {
    const profile = this.profile();
    const raw = this.future.pop();
    if (!profile || !raw) return;
    this.past.push(JSON.stringify(profile));
    const restored = JSON.parse(raw) as Profile;
    restored.revision = Math.max(restored.revision, profile.revision) + 1;
    restored.updatedAt = nowIso();
    this.replaceProfile(restored, { touch: false });
  }

  importFiles(files: unknown[]) {
    let trees = 0;
    let runs = 0;
    for (const file of files) {
      try {
        const parsed = parseGroveFile(file);
        for (const profile of parsed.profiles) {
          const current = this.library.profiles.find((item) => item.id === profile.id);
          if (current && current.revision > profile.revision) continue;
          this.library = upsertProfile(this.library, { ...profile, sample: false });
          this.activeId = profile.id;
          trees += 1;
        }
        for (const run of parsed.runs) {
          this.library = upsertRun(this.library, run);
          runs += 1;
        }
      } catch (error) {
        this.notice = error instanceof Error ? error.message : "Could not read that file.";
      }
    }
    this.library = { ...this.library, seeded: true };
    this.dirty = true;
    this.notice = `Imported ${trees} tree${trees === 1 ? "" : "s"}${runs ? ` and ${runs} run${runs === 1 ? "" : "s"}` : ""}.`;
    this.emit();
  }

  saveRun(run: Run) {
    this.library = upsertRun(this.library, run);
    this.dirty = true;
    this.notice = "Walk saved in Runs.";
    this.emit();
  }
}

export const store = new Store();
