import { useEffect, useRef, useState } from "preact/hooks";
import type { NodeSize, StepNode } from "@grove/core";
import { estimatedNodeSize, nodeRect, rectsOverlap } from "@grove/core";
import { useStore } from "./hooks";
import { Minimap } from "./minimap";
import { store } from "./store";

interface DragNode {
  kind: "node";
  id: string;
  dx: number;
  dy: number;
  moved: boolean;
}
interface DragPan {
  kind: "pan";
  x: number;
  y: number;
  vx: number;
  vy: number;
}
interface DragPort {
  kind: "port";
  nodeId: string;
  exitId: string;
}
type Drag = DragNode | DragPan | DragPort;

function meta(node: StepNode): string {
  const bits: string[] = [];
  if (node.fields.length) bits.push(`${node.fields.length} field${node.fields.length === 1 ? "" : "s"}`);
  if (node.handoff === "clipboard" || node.handoff === "both") bits.push("copy");
  if (node.handoff === "autofill" || node.handoff === "both") bits.push("form");
  if (node.noteLine.trim()) bits.push("note");
  if (node.photo?.enabled) bits.push("photo");
  if (node.kind === "finish") return bits.join(" · ") || "End of the path";
  return bits.join(" · ") || "No note yet";
}

export function Canvas() {
  const snap = useStore();
  const profile = snap.library.profiles.find((item) => item.id === snap.activeId) ?? null;
  const hostRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef({ x: 48, y: 36, k: 1 });
  const dragRef = useRef<Drag | null>(null);
  const sizesRef = useRef<Map<string, NodeSize>>(new Map());
  const [view, setView] = useState(viewRef.current);
  const [edges, setEdges] = useState<{ id: string; d: string; hot: boolean }[]>([]);
  const [rubber, setRubber] = useState<string | null>(null);
  const [hostSize, setHostSize] = useState({ w: 0, h: 0 });

  function commitView(next: { x: number; y: number; k: number }) {
    viewRef.current = next;
    setView(next);
  }

  /** Recenter the open view on a world point (minimap click/drag). */
  function recenter(worldX: number, worldY: number) {
    const host = hostRef.current?.getBoundingClientRect();
    if (!host) return;
    const current = viewRef.current;
    commitView({
      k: current.k,
      x: host.width / 2 - worldX * current.k,
      y: host.height / 2 - worldY * current.k,
    });
  }

  /** Physical size of a rendered card in world pixels (unaffected by canvas zoom). */
  function sizeOf(node: StepNode): NodeSize {
    return sizesRef.current.get(node.id) ?? estimatedNodeSize(node);
  }

  /** Remember every card's real rendered size, then make sure none overlap. */
  function measureSizes(world: HTMLDivElement) {
    if (!profile) return;
    const sizes = new Map<string, NodeSize>();
    const k = viewRef.current.k || 1;
    for (const node of profile.nodes) {
      const el = world.querySelector(`[data-node="${CSS.escape(node.id)}"]`) as HTMLElement | null;
      if (!el) continue;
      // Real rendered size in world pixels, rounded up so we never under-measure.
      const rect = el.getBoundingClientRect();
      const w = Math.ceil(rect.width / k) || estimatedNodeSize(node).w;
      const h = Math.ceil(rect.height / k) || estimatedNodeSize(node).h;
      sizes.set(node.id, { w, h });
    }
    sizesRef.current = sizes;
  }

  /** Hard limit: no two cards may physically overlap on the canvas. */
  function enforceNoOverlap() {
    if (!profile || profile.nodes.length < 2) return;
    const rects = profile.nodes.map((node) => nodeRect(node, sizeOf));
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        if (a && b && rectsOverlap(a, b)) {
          store.resolveOverlaps(sizeOf);
          return;
        }
      }
    }
  }

  function measure() {
    const host = hostRef.current;
    const world = worldRef.current;
    if (!host || !world || !profile) return;
    const hostBox = host.getBoundingClientRect();
    const next: { id: string; d: string; hot: boolean }[] = [];
    setHostSize({ w: hostBox.width, h: hostBox.height });
    measureSizes(world);
    for (const node of profile.nodes) {
      for (const exit of node.exits) {
        if (!exit.targetId) continue;
        const port = world.querySelector(`[data-port="${CSS.escape(exit.id)}"]`);
        const target = world.querySelector(`[data-node="${CSS.escape(exit.targetId)}"]`);
        if (!port || !target) continue;
        const from = port.getBoundingClientRect();
        const to = target.getBoundingClientRect();
        const x1 = from.left + from.width / 2 - hostBox.left;
        const y1 = from.top + from.height / 2 - hostBox.top;
        const x2 = to.left - hostBox.left + 2;
        const y2 = to.top + 28 - hostBox.top;
        const bend = Math.max(42, Math.abs(x2 - x1) * 0.42);
        const lift = x2 < x1 ? 70 : 0;
        next.push({
          id: exit.id,
          d: `M ${x1} ${y1} C ${x1 + bend} ${y1 - lift}, ${x2 - bend} ${y2 - lift}, ${x2} ${y2}`,
          hot: node.id === snap.selectedId,
        });
      }
    }
    setEdges(next);
    enforceNoOverlap();
  }

  function fit() {
    const host = hostRef.current;
    if (!host || !profile?.nodes.length) return;
    const minX = Math.min(...profile.nodes.map((node) => node.x));
    const minY = Math.min(...profile.nodes.map((node) => node.y));
    const maxX = Math.max(...profile.nodes.map((node) => node.x + 260));
    const maxY = Math.max(...profile.nodes.map((node) => node.y + 150));
    const k = Math.min(1, (host.clientWidth - 96) / Math.max(240, maxX - minX), (host.clientHeight - 96) / Math.max(140, maxY - minY));
    const scale = Math.max(0.42, Math.min(1, k));
    commitView({
      k: scale,
      x: 48 - minX * scale,
      y: 40 - minY * scale,
    });
  }

  const fitRef = useRef(fit);
  fitRef.current = fit;
  const measureRef = useRef(measure);
  measureRef.current = measure;

  useEffect(() => {
    const onFit = () => fitRef.current();
    window.addEventListener("grove-fit", onFit);
    return () => window.removeEventListener("grove-fit", onFit);
  }, []);

  useEffect(() => {
    const onCompact = () => store.compact(sizeOf);
    window.addEventListener("grove-compact", onCompact);
    return () => window.removeEventListener("grove-compact", onCompact);
  }, []);

  useEffect(() => {
    const onMainBranch = () => store.mainBranch(sizeOf);
    window.addEventListener("grove-main-branch", onMainBranch);
    return () => window.removeEventListener("grove-main-branch", onMainBranch);
  }, []);

  useEffect(() => {
    fitRef.current();
  }, [profile?.id]);

  // Search result chosen: center the canvas on that step once it has mounted.
  useEffect(() => {
    if (!snap.focusToken || !profile) return;
    const node = profile.nodes.find((item) => item.id === snap.focusId);
    if (!node) return;
    const size = sizeOf(node);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => recenter(node.x + size.w / 2, node.y + size.h / 2));
    });
    return () => cancelAnimationFrame(frame);
  }, [snap.focusToken]);

  useEffect(() => {
    measure();
  }, [profile, view, snap.selectedId]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = host.getBoundingClientRect();
      const mx = event.clientX - rect.left;
      const my = event.clientY - rect.top;
      const current = viewRef.current;
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      const k = Math.min(1.7, Math.max(0.34, current.k * factor));
      const wx = (mx - current.x) / current.k;
      const wy = (my - current.y) / current.k;
      commitView({ k, x: mx - wx * k, y: my - wy * k });
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    const onResize = () => measureRef.current();
    window.addEventListener("resize", onResize);
    return () => {
      host.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  function worldPoint(clientX: number, clientY: number) {
    const host = hostRef.current?.getBoundingClientRect();
    const current = viewRef.current;
    if (!host) return { x: 0, y: 0 };
    return {
      x: (clientX - host.left - current.x) / current.k,
      y: (clientY - host.top - current.y) / current.k,
    };
  }

  function onPointerDown(event: PointerEvent) {
    if (!profile || event.button !== 0) return;
    const target = event.target as HTMLElement;
    const port = target.closest("[data-port]") as HTMLElement | null;
    const nodeEl = target.closest("[data-node]") as HTMLElement | null;
    hostRef.current?.setPointerCapture(event.pointerId);
    if (port && nodeEl?.dataset.node && port.dataset.port) {
      dragRef.current = { kind: "port", nodeId: nodeEl.dataset.node, exitId: port.dataset.port };
      store.selectNode(nodeEl.dataset.node);
      return;
    }
    if (nodeEl?.dataset.node) {
      const id = nodeEl.dataset.node;
      const node = profile.nodes.find((item) => item.id === id);
      const point = worldPoint(event.clientX, event.clientY);
      store.selectNode(id);
      dragRef.current = {
        kind: "node",
        id,
        dx: point.x - (node?.x ?? 0),
        dy: point.y - (node?.y ?? 0),
        moved: false,
      };
      return;
    }
    const current = viewRef.current;
    dragRef.current = { kind: "pan", x: event.clientX, y: event.clientY, vx: current.x, vy: current.y };
    store.selectNode(null);
  }

  function onPointerMove(event: PointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.kind === "pan") {
      commitView({ ...viewRef.current, x: drag.vx + event.clientX - drag.x, y: drag.vy + event.clientY - drag.y });
      return;
    }
    if (drag.kind === "node") {
      const point = worldPoint(event.clientX, event.clientY);
      const x = Math.round((point.x - drag.dx) / 8) * 8;
      const y = Math.round((point.y - drag.dy) / 8) * 8;
      if (!drag.moved) {
        store.armUndo();
        drag.moved = true;
      }
      store.moveNode(drag.id, x, y, sizeOf);
      return;
    }
    const host = hostRef.current?.getBoundingClientRect();
    const port = worldRef.current?.querySelector(`[data-port="${CSS.escape(drag.exitId)}"]`);
    if (!host || !port) return;
    const from = port.getBoundingClientRect();
    const x1 = from.left + from.width / 2 - host.left;
    const y1 = from.top + from.height / 2 - host.top;
    const x2 = event.clientX - host.left;
    const y2 = event.clientY - host.top;
    setRubber(`M ${x1} ${y1} L ${x2} ${y2}`);
  }

  function onPointerUp(event: PointerEvent) {
    const drag = dragRef.current;
    dragRef.current = null;
    setRubber(null);
    if (!drag) return;
    if (drag.kind === "node") {
      store.rearmUndo();
      if (drag.moved) store.commitMove();
    }
    if (drag.kind === "port") {
      const el = document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null;
      const target = el?.closest("[data-node]") as HTMLElement | null;
      const targetId = target?.dataset.node;
      if (targetId && targetId !== drag.nodeId) store.connect(drag.nodeId, drag.exitId, targetId);
    }
  }

  if (!profile) return null;

  return (
    <div
      class="canvas"
      ref={hostRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDragStart={(event) => event.preventDefault()}
    >
      <svg class="edges" aria-hidden="true">
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 1.2 L 8 5 L 0 8.8" fill="none" stroke="#8a8175" stroke-width="1.4" />
          </marker>
        </defs>
        {edges.map((edge) => (
          <path key={edge.id} d={edge.d} class={edge.hot ? "edge hot" : "edge"} markerEnd="url(#arrow)" />
        ))}
        {rubber && <path d={rubber} class="edge rubber" />}
      </svg>
      <div
        class="world"
        ref={worldRef}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
      >
        {profile.nodes.map((node) => (
          <article
            key={node.id}
            data-node={node.id}
            class={`node ${node.kind} ${node.id === snap.selectedId ? "on" : ""} ${node.id === snap.focusId ? "found" : ""}`}
            style={{ left: `${node.x}px`, top: `${node.y}px`, "--spine": profile.accent }}
          >
            <header>
              <span class="kicker">{node.id === profile.rootId ? "Start" : node.kind === "finish" ? "Finish" : "Step"}</span>
              <strong>{node.title || "Untitled"}</strong>
              <em>{meta(node)}</em>
              <button
                type="button"
                class="node-delete"
                title={profile.nodes.length <= 1 ? "A tree needs at least one step" : "Delete this step"}
                aria-label={`Delete ${node.title || "step"}`}
                disabled={profile.nodes.length <= 1}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  store.deleteNode(node.id);
                }}
              >
                ×
              </button>
            </header>
            {node.noteLine.trim() && <p>{node.noteLine}</p>}
            {!!node.exits.length && (
              <ul>
                {node.exits.map((exit) => (
                  <li key={exit.id}>
                    <span>{exit.label || "Branch"}</span>
                    <button
                      type="button"
                      class={exit.targetId ? "port live" : "port"}
                      data-port={exit.id}
                      title={exit.targetId ? "Drag to retarget this branch" : "Drag onto a step to connect"}
                      aria-label={`Connect ${exit.label}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
      {rubber && <div class="connect-hint">Drop on a step</div>}
      <Minimap
        nodes={profile.nodes}
        view={view}
        host={hostSize}
        sizeOf={sizeOf}
        onRecenter={recenter}
      />
    </div>
  );
}
