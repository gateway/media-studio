import { guidanceColors } from "@/components/studio/studio-image-editor-toolbar";
import { useRef, useState, type KeyboardEvent } from "react";
import type { StudioLayerResult } from "@/lib/studio-layer-results";
import {
  createLayerStack,
  moveStackLayer,
  toggleStackLayer,
  transformStackLayer,
  type StackLayer,
} from "@/lib/studio-layer-stack";

import type { EditableImageGuidance, Mark } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";

type Snapshot = { layers: StackLayer[]; selected: string | null };
export function useStudioLayerSession(group: StudioLayerResult | StackLayer[], guidance?: EditableImageGuidance | null) {
  const [initial] = useState(() => {
    const layers = Array.isArray(group) ? group : createLayerStack(group);
    return layers.map((layer, index) => index === 0 && guidance
      ? { ...layer, guides: guidance.marks.map((mark) => ({ mode: guidance.mode, mark })) } : layer);
  });
  const [snapshot, setSnapshot] = useState<Snapshot>({
    layers: initial,
    selected: initial.find((layer) => layer.ordinal === 1)?.id ?? initial[0]?.id ?? null,
  });
  const current = useRef(snapshot);
  const before = useRef<{ snapshot: Snapshot; token: symbol } | null>(null);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [original, setOriginal] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  function restore(next: Snapshot) {
    current.current = next;
    setSnapshot(next);
  }
  function begin() {
    before.current ??= {
      snapshot: current.current,
      token: Symbol("layer edit"),
    };
    return before.current.token;
  }
  function commit() {
    const start = before.current?.snapshot;
    before.current = null;
    if (
      !start ||
      JSON.stringify(start.layers) === JSON.stringify(current.current.layers)
    )
      return;
    setPast((values) => [...values.slice(-59), start]);
    setFuture([]);
  }
  function cancel() {
    if (before.current) restore(before.current.snapshot);
    before.current = null;
  }
  function edit(layers: StackLayer[], selected = current.current.selected) {
    begin();
    restore({ layers, selected });
    setOriginal(false);
    commit();
  }
  function select(selected: string | null) {
    restore({ ...current.current, selected });
    setOriginal(false);
  }
  function transform(id: string, value: NonNullable<StackLayer["transform"]>) {
    restore({
      ...current.current,
      layers: transformStackLayer(current.current.layers, id, value),
    });
  }
  function travel(redo: boolean) {
    cancel();
    const values = redo ? future : past;
    const next = values.at(-1);
    if (!next) return;
    const previous = current.current;
    (redo ? setPast : setFuture)((items) => [...items, previous]);
    (redo ? setFuture : setPast)(values.slice(0, -1));
    restore(next);
    setOriginal(false);
  }
  function move(id: string, position: number) {
    const next = moveStackLayer(current.current.layers, id, position);
    edit(next, id);
    setAnnouncement(
      `${next.find((layer) => layer.id === id)!.label}, position ${next.findIndex((layer) => layer.id === id) + 1} of ${next.length}, front to back.`,
    );
  }
  function nudge(dx: number, dy: number) {
    const layer = current.current.layers.find(
      (item) => item.id === current.current.selected,
    );
    if (!layer || original) return;
    const t = layer.transform ?? { x: 0, y: 0, scale: 1 };
    edit(
      transformStackLayer(current.current.layers, layer.id, {
        ...t,
        x: t.x + dx,
        y: t.y + dy,
      }),
    );
  }
  return {
    initial,
    ...snapshot,
    original,
    setOriginal,
    announcement,
    select,
    move,
    toggle: (id: string) => edit(toggleStackLayer(current.current.layers, id)),
    lock: (id: string) =>
      edit(
        current.current.layers.map((layer) =>
          layer.id === id
            ? { ...layer, locked: !layer.locked }
            : layer,
        ),
      ),
    addHeadline: (width: number, height: number) => {
      const existing = current.current.layers.find((layer) => layer.headline);
      if (existing) { select(existing.id); return; }
      const id = crypto.randomUUID();
      edit([{ id, ordinal: -1, label: "Headline", originalPath: "", visible: true,
        headline: { text: "Your headline", color: guidanceColors[2].value, bounds: {
          x: width * .2, y: height * .1, width: width * .6, height: height * .12 } } },
        ...current.current.layers], id);
    },
    updateHeadline: (id: string, value: { text?: string; color?: string }) => {
      restore({ ...current.current, layers: current.current.layers.map((layer) =>
        layer.id === id && layer.headline && canEdit(layer) ? { ...layer, headline: { ...layer.headline, ...value } } : layer) });
    },
    removeHeadline: () => edit(current.current.layers.filter((layer) => !layer.headline)),
    mark: (id: string, mode: GuidanceMode, mark: Mark) => {
      restore({ ...current.current, layers: current.current.layers.map((layer) =>
        layer.id === id && canEdit(layer) ? { ...layer, guides: [...(layer.guides ?? []), { mode, mark }] } : layer) });
    },
    clearGuide: (id: string, mode: GuidanceMode) => edit(current.current.layers.map((layer) =>
      layer.id === id && canEdit(layer) ? { ...layer, guides: layer.guides?.filter((guide) => guide.mode !== mode) } : layer)),
    reset: () => edit(initial),
    begin,
    isGestureActive: (token: symbol) => before.current?.token === token,
    commit,
    cancel,
    transform,
    nudge,
    undo: () => travel(false),
    redo: () => travel(true),
    canUndo: past.length > 0,
    canRedo: future.length > 0,
  };
}

const nudgeDirections: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
export function layerSessionKeyDown(
  event: KeyboardEvent,
  session: ReturnType<typeof useStudioLayerSession>,
) {
  if (
    event.defaultPrevented ||
    event.altKey ||
    (event.target as HTMLElement).closest("input, textarea, select")
  )
    return;
  if (event.metaKey || event.ctrlKey) {
    historyKey(event, session);
    return;
  }
  const direction = nudgeDirections[event.key];
  if (!direction) return;
  event.preventDefault();
  const step = event.shiftKey ? 10 : 1;
  session.nudge(direction[0] * step, direction[1] * step);
}
function historyKey(
  event: KeyboardEvent,
  session: ReturnType<typeof useStudioLayerSession>,
) {
  if (event.key.toLowerCase() !== "z") return;
  event.preventDefault();
  if (event.shiftKey) session.redo();
  else session.undo();
}

function canEdit(layer: StackLayer) { return layer.visible && !layer.locked; }
