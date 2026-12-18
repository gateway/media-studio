import { useMemo, type KeyboardEvent } from "react";
import { useStudioImageEditorPointer } from "./use-studio-image-editor-pointer";
import type { useStudioImageEditorView } from "./use-studio-image-editor-view";
import type { LoadedLayerStack } from "./use-studio-layer-images";
import { guidanceColors } from "@/components/studio/studio-image-editor-toolbar";
import { layerLocalPoint, layerSourceBounds, type StackLayer } from "@/lib/studio-layer-stack";
import { layerGuideCanvas } from "@/lib/studio-layer-guidance";
import type { EditorTool, Mark, Point } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";

export type LayerDrawingOptions = { tool: EditorTool; mode: GuidanceMode; stroke: number; color: string; onCommit: (id: string, mode: GuidanceMode, mark: Mark) => void };
type DrawingProps = { layers: StackLayer[]; images: LoadedLayerStack | null; selected: string | null; original: boolean; drawing?: LayerDrawingOptions };
const idle: LayerDrawingOptions = { tool: "select", mode: "mask", stroke: 56, color: guidanceColors[0].value, onCommit: () => {} };
export function useStudioLayerDrawing(props: DrawingProps, transform: Point & { scale: number }, view: ReturnType<typeof useStudioImageEditorView>, size: { width: number; height: number } | null) {
  const { images, layers, selected, original } = props;
  const drawing = props.drawing ?? idle;
  const layer = layers.find((item) => item.id === selected);
  const blocked = !layer || !layer.visible || layer.locked || original;
  const { mode, tool } = drawing;
  const { draft, cancel, ...handlers } = useStudioImageEditorPointer({
    settings: { tool: blocked && tool !== "pan" ? "select" : tool, stroke: drawing.stroke, color: drawing.color, text: "" },
    size, transform, onSelect: () => {}, hitTest: () => null,
    toLocal: (point) => localPoint(layer, images, point),
    onCommit: (mark) => { if (layer && !blocked) drawing.onCommit(layer.id, mode, mark); }, onZoom: view.zoom, onPan: view.pan,
  });
  const guide = useMemo(() => drawGuide(layers, images, layer, draft, mode), [images, layers, layer, draft, mode]);
  return { tool, moving: tool === "select", handlers: { ...handlers, onLostPointerCapture: handlers.onPointerCancel,
    onKeyDown: (event: KeyboardEvent) => drawingKeyDown(event, cancel) }, guide };
}
function localPoint(layer: StackLayer | undefined, images: LoadedLayerStack | null, point: Point) {
  return layer ? layerLocalPoint(layer, layerSourceBounds(layer, images?.get(layer.id)), point) : point;
}
function drawGuide(layers: StackLayer[], images: LoadedLayerStack | null, layer: StackLayer | undefined, draft: Mark | null, mode: GuidanceMode) {
  if (!images) return null;
  const current = draft && layer ? layers.map((item) => item.id === layer.id
    ? { ...item, guides: [...(item.guides ?? []), { mode, mark: draft }] } : item) : layers;
  if (!current.some((item) => item.guides?.length)) return null;
  return layerGuideCanvas(current, images, mode);
}
function drawingKeyDown(event: KeyboardEvent, cancel: () => boolean) {
  if (event.key === "Escape" && cancel()) { event.preventDefault(); event.stopPropagation(); }
  if (event.key.toLowerCase() === "z" && (event.metaKey || event.ctrlKey)) cancel();
}
