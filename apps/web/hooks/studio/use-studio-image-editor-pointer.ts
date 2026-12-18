import { useRef, useState, type PointerEvent } from "react";

import {
  extendMark,
  type EditorTool,
  type Mark,
  type Point,
  type ImageSize,
} from "@/lib/studio-image-editor-marks";

type ViewportEvent = PointerEvent<HTMLDivElement>;
type ToolState = {
  tool: EditorTool;
  color: string;
  stroke: number;
  text: string;
};
type PointerControls = {
  settings: ToolState;
  size: ImageSize | null;
  transform: Point & { scale: number };
  onSelect: (id: string | null) => void;
  hitTest: (point: Point) => string | null;
  onCommit: (mark: Mark) => void;
  onZoom: (factor: number, anchor: Point) => void;
  onPan: (delta: Point) => void;
  toLocal?: (point: Point) => Point;
};

function eventPoint(event: ViewportEvent): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function sourcePoint(
  point: Point,
  { x, y, scale }: PointerControls["transform"],
) {
  return { x: (point.x - x) / scale, y: (point.y - y) / scale };
}

function withinImage(point: Point, size: ImageSize | null) {
  return (
    size &&
    point.x >= 0 &&
    point.y >= 0 &&
    point.x < size.width &&
    point.y < size.height
  );
}

function clampToImage(point: Point, size: ImageSize) {
  return {
    x: Math.max(0, Math.min(size.width, point.x)),
    y: Math.max(0, Math.min(size.height, point.y)),
  };
}

function delta(next: Point, previous: Point): Point {
  return { x: next.x - previous.x, y: next.y - previous.y };
}

function pinch(points: Map<number, Point>) {
  const [first, second] = points.values();
  return {
    center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
    distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
  };
}

function startMark(
  { tool, color, stroke, text }: ToolState,
  point: Point,
): Mark | null {
  if (tool === "select" || tool === "pan") return null;
  if (tool === "text" && !text.trim()) return null;
  const { x, y } = point;
  return {
    id: crypto.randomUUID(),
    tool,
    color,
    width: stroke,
    start: point,
    end: point,
    points: [x, y, x + 0.01, y],
    text: text.trim(),
  };
}

export function useStudioImageEditorPointer({
  settings,
  size,
  transform,
  onSelect,
  hitTest,
  onCommit,
  onZoom,
  onPan,
  toLocal = (point) => point,
}: PointerControls) {
  const points = useRef(new Map<number, Point>());
  const drawing = useRef<Mark | null>(null);
  const [draft, setDraft] = useState<Mark | null>(null);

  function setDrawing(mark: Mark | null) {
    drawing.current = mark;
    setDraft(mark);
  }

  function onPointerDown(event: ViewportEvent) {
    if (event.button !== 0) return;
    event.currentTarget.focus?.({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = eventPoint(event);
    const pointers = points.current;
    pointers.set(event.pointerId, point);
    if (pointers.size > 1) {
      setDrawing(null);
      return;
    }
    if (settings.tool === "select") {
      onSelect(hitTest(point));
      return;
    }
    const start = toLocal(sourcePoint(point, transform));
    if (withinImage(start, size)) setDrawing(startMark(settings, start));
  }

  function movePinch(event: ViewportEvent, point: Point) {
    const previous = pinch(points.current);
    points.current.set(event.pointerId, point);
    const next = pinch(points.current);
    onZoom(next.distance / previous.distance, previous.center);
    onPan(delta(next.center, previous.center));
  }

  function onPointerMove(event: ViewportEvent) {
    const previous = points.current.get(event.pointerId);
    if (!previous) return;
    const point = eventPoint(event);
    if (points.current.size > 1) {
      movePinch(event, point);
      return;
    }
    points.current.set(event.pointerId, point);
    if (settings.tool === "pan") onPan(delta(point, previous));
    if (drawing.current && size) {
      const end = clampToImage(toLocal(sourcePoint(point, transform)), size);
      setDrawing(extendMark(drawing.current, end));
    }
  }

  function onPointerUp(event: ViewportEvent) {
    points.current.delete(event.pointerId);
    const mark = drawing.current;
    if (!mark || !size) return;
    const end = clampToImage(toLocal(sourcePoint(eventPoint(event), transform)), size);
    setDrawing(null);
    onCommit(extendMark(mark, end));
  }

  function onPointerCancel(event: ViewportEvent) {
    points.current.delete(event.pointerId);
    setDrawing(null);
  }

  function cancel() {
    const active = points.current.size > 0;
    points.current.clear();
    setDrawing(null);
    return active;
  }
  return { draft, cancel, onPointerDown, onPointerMove, onPointerUp, onPointerCancel };
}
