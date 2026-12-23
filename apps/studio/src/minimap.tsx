import { useRef } from "preact/hooks";
import type { NodeSize, StepNode } from "@grove/core";
import { NODE_WIDTH, nodeRect } from "@grove/core";

export interface ViewState {
  x: number;
  y: number;
  k: number;
}

export interface MinimapProps {
  nodes: StepNode[];
  view: ViewState;
  host: { w: number; h: number };
  sizeOf: (node: StepNode) => NodeSize;
  /** Recenter the open view on this world point. */
  onRecenter: (worldX: number, worldY: number) => void;
}

const BOX_W = 184;
const BOX_H = 136;
const PAD = 8;

export function Minimap({ nodes, view, host, sizeOf, onRecenter }: MinimapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  // Visible region in world coordinates.
  const k = view.k || 1;
  const vpW = (host.w || 1) / k;
  const vpH = (host.h || 1) / k;
  const vpX = -view.x / k;
  const vpY = -view.y / k;

  // World bounds: all cards plus the current viewport, with a little breathing room.
  const rects = nodes.map((node) => nodeRect(node, sizeOf));
  const xs = [vpX, vpX + vpW, ...rects.map((r) => r.x), ...rects.map((r) => r.x + r.w)];
  const ys = [vpY, vpY + vpH, ...rects.map((r) => r.y), ...rects.map((r) => r.y + r.h)];
  const minX = Math.min(...xs, 0) - 40;
  const minY = Math.min(...ys, 0) - 40;
  const maxX = Math.max(...xs, NODE_WIDTH) + 40;
  const maxY = Math.max(...ys, 140) + 40;
  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxY - minY);
  const scale = Math.min((BOX_W - PAD * 2) / worldW, (BOX_H - PAD * 2) / worldH);
  const ox = PAD - minX * scale;
  const oy = PAD - minY * scale;

  function toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    const localX = clientX - box.left;
    const localY = clientY - box.top;
    return { x: (localX - ox) / scale, y: (localY - oy) / scale };
  }

  function recenterAt(clientX: number, clientY: number) {
    const point = toWorld(clientX, clientY);
    onRecenter(point.x, point.y);
  }

  return (
    <div
      class="minimap"
      ref={ref}
      style={{ width: `${BOX_W}px`, height: `${BOX_H}px` }}
      title="Click or drag to move the view"
      aria-label="Canvas minimap"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (event.button !== 0) return;
        draggingRef.current = true;
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        recenterAt(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        recenterAt(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        draggingRef.current = false;
        event.stopPropagation();
        try { (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId); } catch { /* noop */ }
      }}
      onPointerCancel={() => { draggingRef.current = false; }}
      onWheel={(event) => event.stopPropagation()}
    >
      {rects.map((rect, index) => (
        <div
          key={nodes[index]?.id ?? index}
          class={`minimap-node ${nodes[index]?.kind === "finish" ? "finish" : ""}`}
          style={{
            left: `${ox + rect.x * scale}px`,
            top: `${oy + rect.y * scale}px`,
            width: `${Math.max(2, rect.w * scale)}px`,
            height: `${Math.max(2, rect.h * scale)}px`,
          }}
        />
      ))}
      <div
        class="minimap-viewport"
        style={{
          left: `${ox + vpX * scale}px`,
          top: `${oy + vpY * scale}px`,
          width: `${Math.max(4, vpW * scale)}px`,
          height: `${Math.max(4, vpH * scale)}px`,
        }}
      />
    </div>
  );
}
