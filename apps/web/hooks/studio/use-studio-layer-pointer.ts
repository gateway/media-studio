import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { LoadedLayerStack } from "./use-studio-layer-images";
import type { useStudioLayerSession } from "./use-studio-layer-session";
import {
  hitStackLayer,
  canTransformStackLayer,
  type LayerBounds,
  layerSourceBounds,
  transformedLayerBounds,
  type StackLayer,
} from "@/lib/studio-layer-stack";

type Point = { x: number; y: number };
type Editing = Pick<
  ReturnType<typeof useStudioLayerSession>,
  "begin" | "isGestureActive" | "commit" | "cancel" | "transform"
>;
export type LayerCanvasEditing = Editing;
type Drag = {
  gesture: symbol;
  pointer: number;
  start: Point;
  client: Point;
  id: string;
  initial: NonNullable<StackLayer["transform"]>;
  center: Point;
  corner: boolean;
  moved: boolean;
  rotate: boolean;
};
export function useStudioLayerPointer({
  layers,
  images,
  original,
  selected,
  transform,
  onSelect,
  editing,
}: {
  layers: StackLayer[];
  images: LoadedLayerStack | null;
  original: boolean;
  selected: string | null;
  transform: Point & { scale: number };
  onSelect: (id: string | null) => void;
  editing?: Editing;
}) {
  const drag = useRef<Drag | null>(null);
  const [feedback, setFeedback] = useState("");
  function point(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left - transform.x) / transform.scale,
      y: (event.clientY - rect.top - transform.y) / transform.scale,
    };
  }
  function activeDrag() {
    const d = drag.current;
    if (d && !editing!.isGestureActive(d.gesture)) {
      drag.current = null;
      return null;
    }
    return d;
  }
  function cancel() {
    const d = activeDrag();
    drag.current = null;
    setFeedback("");
    if (!d) return false;
    editing!.cancel();
    return true;
  }
  function start(event: ReactPointerEvent<HTMLDivElement>) {
    if (activeDrag()) {
      cancel();
      return;
    }
    if (!images) return;
    if (!canStart(original, transform.scale, event.button)) return;
    const p = point(event);
    const handle = pointerCorner(event);
    const id = handle ? selected : hitStackLayer(layers, images, p.x, p.y);
    onSelect(id);
    const layer = layers.find((item) => item.id === id);
    const bounds = layer ? layerSourceBounds(layer, images.get(layer.id)) : null;
    const next = createDrag(layer, bounds, p, handle, event);
    if (!next || !editing) return;
    drag.current = { ...next, gesture: editing.begin() };
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: ReactPointerEvent<HTMLDivElement>) {
    const d = activeDrag();
    if (!d || d.pointer !== event.pointerId) return;
    if (
      !d.moved &&
      Math.hypot(event.clientX - d.client.x, event.clientY - d.client.y) < 4
    )
      return;
    d.moved = true;
    const p = point(event);
    const dx = p.x - d.start.x,
      dy = p.y - d.start.y;
    if (d.rotate) {
      const rotation = pointerRotation(d, p, event.shiftKey);
      editing!.transform(d.id, { ...d.initial, rotation });
      setFeedback(`${rotation}°`);
    } else if (!d.corner)
      editing!.transform(d.id, {
        ...d.initial,
        x: d.initial.x + dx,
        y: d.initial.y + dy,
      });
    else {
      // Keep the subject center and aspect ratio.
      const ratio = Math.hypot(p.x - d.center.x, p.y - d.center.y) /
        Math.max(.01, Math.hypot(d.start.x - d.center.x, d.start.y - d.center.y));
      setFeedback(`${Math.round(Math.max(.25, Math.min(2, d.initial.scale * ratio)) * 100)}%`);
      editing!.transform(d.id, {
        ...d.initial,
        scale: d.initial.scale * ratio,
      });
    }
  }
  function finish(event: ReactPointerEvent<HTMLDivElement>) {
    const d = activeDrag();
    if (!d || d.pointer !== event.pointerId) return;
    move(event);
    drag.current = null;
    editing?.commit();
    setFeedback("");
  }
  return {
    feedback,
    onPointerDown: start,
    onPointerMove: move,
    onPointerUp: finish,
    onPointerCancel: () => cancel(),
    onLostPointerCapture: () => cancel(),
    onKeyDown: (event: React.KeyboardEvent) => {
      if (event.key === "Escape" && cancel()) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };
}

function canStart(original: boolean, scale: number, button: number) {
  return !original && Boolean(scale) && button === 0;
}
function pointerCorner(event: ReactPointerEvent<HTMLDivElement>) {
  const data = (event.target as HTMLElement).closest<HTMLElement>(
    "[data-layer-corner], [data-layer-rotate]",
  )?.dataset;
  return data?.layerRotate ? `rotate-${data.layerRotate}` : data?.layerCorner;
}
function createDrag(
  layer: StackLayer | undefined,
  bounds: LayerBounds | null | undefined,
  p: Point,
  handle: string | undefined,
  event: ReactPointerEvent<HTMLDivElement>,
): Omit<Drag, "gesture"> | null {
  if (!layer || !bounds || !canTransformStackLayer(layer)) return null;
  const b = transformedLayerBounds(layer, bounds);
  const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  return {
    pointer: event.pointerId,
    start: p,
    client: { x: event.clientX, y: event.clientY },
    id: layer.id,
    initial: layer.transform ?? { x: 0, y: 0, scale: 1 },
    center,
    corner: Boolean(handle),
    moved: false,
    rotate: Boolean(handle?.startsWith("rotate-")),
  };
}

function pointerRotation(d: Drag, p: Point, snap: boolean) {
  const start = Math.atan2(d.start.y - d.center.y, d.start.x - d.center.x);
  const end = Math.atan2(p.y - d.center.y, p.x - d.center.x);
  let rotation = (d.initial.rotation ?? 0) + (end - start) * 180 / Math.PI;
  rotation = snap ? Math.round(rotation / 15) * 15 : Math.round(rotation);
  return ((rotation + 540) % 360) - 180;
}
