"use client";

import "konva/lib/shapes/Image";
import { useEffect, useMemo } from "react";
import {
  Group,
  Image as KonvaImage,
  Layer,
  Stage,
} from "react-konva/lib/ReactKonvaCore";
import {
  imageViewTransform,
  useStudioImageEditorView,
} from "@/hooks/studio/use-studio-image-editor-view";
import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";
import {
  canTransformStackLayer,
  layerSourceBounds,
  layerPose,
  transformedLayerBounds,
  type LayerBounds,
  type StackLayer,
} from "@/lib/studio-layer-stack";

import { useStudioLayerDrawing, type LayerDrawingOptions } from "@/hooks/studio/use-studio-layer-drawing";
import {
  useStudioLayerPointer,
  type LayerCanvasEditing,
} from "@/hooks/studio/use-studio-layer-pointer";

export type CanvasProps = {
  editing?: LayerCanvasEditing;
  view?: ReturnType<typeof useStudioImageEditorView>;
  drawing?: LayerDrawingOptions;
  layers: StackLayer[];
  images: LoadedLayerStack | null;
  selected: string | null;
  original: boolean;
  source: HTMLImageElement | null;
  error: string;
  onSelect: (id: string | null) => void;
};
type CanvasTransform = { x: number; y: number; scale: number };

function useLayerCanvasView(
  images: LoadedLayerStack | null,
  source: HTMLImageElement | null,
  supplied?: ReturnType<typeof useStudioImageEditorView>,
) {
  const owned = useStudioImageEditorView();
  const view = supplied ?? owned;
  useLayerCanvasWheel(view);
  const first = images?.values().next().value;
  if (source) return sourceCanvasView(view, source);
  const size = first ? { width: first.width, height: first.height } : null;
  const transform = size
    ? imageViewTransform(view.size, size, view.view)
    : { x: 0, y: 0, scale: 1 };
  return { view, size, transform };
}

function sourceCanvasView(
  view: ReturnType<typeof useStudioImageEditorView>,
  source: HTMLImageElement,
) {
  const size = { width: source.naturalWidth, height: source.naturalHeight };
  return {
    view,
    size,
    transform: imageViewTransform(view.size, size, view.view),
  };
}

function selectedBounds({ selected, layers, images, original }: CanvasProps) {
  if (original || !selected) return null;
  const layer = layers.find((item) => item.id === selected);
  if (!layer?.visible) return null;
  const bounds = layerSourceBounds(layer, images?.get(selected));
  return bounds ? transformedLayerBounds(layer, bounds) : null;
}

function StackImages({
  original,
  source,
  layers,
  images,
  size,
}: Pick<CanvasProps, "original" | "source" | "layers"> & {
  images: LoadedLayerStack;
  size: { width: number; height: number };
}) {
  if (original && source) return <KonvaImage image={source} {...size} />;
  return [...layers]
    .reverse()
    .filter((layer) => layer.visible)
    .map((layer) => {
      if (layer.headline) return <StackHeadline key={layer.id} layer={layer} />;
      const pose = layerPose(layer, images.get(layer.id)?.bounds ?? null);
      return (
        <KonvaImage
          key={layer.id}
          image={images.get(layer.id)!.image}
          {...size}
          x={pose.centerX}
          y={pose.centerY}
          offsetX={pose.cx}
          offsetY={pose.cy}
          rotation={pose.rotation}
          opacity={pose.opacity}
          scaleX={pose.scale}
          scaleY={pose.scale}
        />
      );
    });
}

function StackOutline({
  bounds,
  transform,
  movable,
}: {
  movable: boolean;
  bounds: (LayerBounds & { rotation?: number }) | null;
  transform: CanvasTransform;
}) {
  if (!bounds) return null;
  return (
    <div
      className="studio-layer-bounds"
      aria-hidden="true"
      style={{
        left: transform.x + bounds.x * transform.scale,
        top: transform.y + bounds.y * transform.scale,
        width: bounds.width * transform.scale,
        height: bounds.height * transform.scale,
        transform: `rotate(${bounds.rotation ?? 0}deg)`,
      }}
    >
      {movable
        ? ["top-left", "top-right", "bottom-left", "bottom-right"].map(
            (corner) => (
              <span key={corner} className="studio-layer-handle-area" data-corner={corner}>
                <span className="studio-layer-rotate" data-layer-rotate={corner} />
                <span className="studio-layer-corner" data-layer-corner={corner} />
              </span>
            ),
          )
        : null}
    </div>
  );
}

function CanvasLoadStatus({ error }: { error: string }) {
  return (
    <span role={error ? "alert" : "status"}>{error || "Opening layers…"}</span>
  );
}

export function StudioLayerEditorCanvas(props: CanvasProps) {
  const { images, original } = props;
  const canvas = useLayerCanvasView(images, original ? props.source : null, props.view);
  const { view, size, transform } = canvas;
  const { feedback, ...pointer } = useStudioLayerPointer({ ...props, transform });
  const drawing = useStudioLayerDrawing(props, transform, view, size);
  const handlers = drawing.moving ? pointer : drawing.handlers;
  return <div className="studio-layer-canvas studio-image-editor-viewport" data-tool={drawing.tool} ref={view.viewport}
    aria-label={original ? "Original image" : "Layer composition"} data-testid="studio-layer-canvas" tabIndex={0}
    {...handlers} onDoubleClick={view.fit} title="Drag to move. Drag corners to resize, just outside to rotate. Shift snaps to 15°. Ctrl + wheel to zoom. Shift + wheel to pan. Double-click to fit.">
    <CanvasBoard {...{ size, transform }} />
    <CanvasPixels {...{ props, size, transform }} guide={drawing.guide} />
    {feedback && <output className="studio-layer-feedback" aria-live="polite">{feedback}</output>}
    <CanvasSelection props={props} transform={transform} moving={drawing.moving} />
  </div>;
}
function CanvasBoard({ size, transform }: { size: { width: number; height: number } | null; transform: CanvasTransform }) {
  return size ? <div className="studio-layer-board" data-guidance-alpha style={{ left: transform.x, top: transform.y, width: size.width * transform.scale, height: size.height * transform.scale }} /> : null;
}
function CanvasPixels({ props, size, transform, guide }: { props: CanvasProps; size: { width: number; height: number } | null; transform: CanvasTransform; guide: HTMLCanvasElement | null }) {
  if (!size || !props.images) return <CanvasLoadStatus error={props.error} />;
  return <Stage width={size.width * transform.scale} height={size.height * transform.scale} style={{ position: "absolute", left: transform.x, top: transform.y }}>
    <Layer listening={false}><Group scaleX={transform.scale} scaleY={transform.scale} clip={{ x: 0, y: 0, ...size }}>
      <StackImages {...props} images={props.images} size={size} />
      {!props.original && guide && <KonvaImage image={guide} {...size} opacity={props.drawing?.mode === "mask" ? .52 : 1} />}
    </Group></Layer>
  </Stage>;
}
function CanvasSelection({ props, transform, moving }: { props: CanvasProps; transform: CanvasTransform; moving: boolean }) {
  const selected = props.layers.find((layer) => layer.id === props.selected);
  return <StackOutline bounds={moving ? selectedBounds(props) : null} transform={transform} movable={Boolean(props.editing) && canTransformStackLayer(selected)} />;
}

function useLayerCanvasWheel(
  view: ReturnType<typeof useStudioImageEditorView>,
) {
  useEffect(() => {
    const element = view.viewport.current;
    function wheel(event: WheelEvent) {
      if (event.shiftKey && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        view.pan({ x: -event.deltaX, y: -event.deltaY });
        return;
      }
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = element!.getBoundingClientRect();
      view.zoom(Math.exp(-event.deltaY / 300), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    }
    element?.addEventListener("wheel", wheel, { passive: false });
    return () => element?.removeEventListener("wheel", wheel);
  }, [view]);
}

function StackHeadline({ layer }: { layer: StackLayer }) {
  const { text, color, bounds } = layer.headline!;
  const pose = layerPose(layer, bounds);
  // The local text raster uses the same canvas font and width fitting as export.
  const canvas = useMemo(() => {
    const out = document.createElement("canvas");
    out.width = Math.ceil(bounds.width); out.height = Math.ceil(bounds.height);
    const c = out.getContext("2d");
    if (c) { c.fillStyle = color; c.textAlign = "center"; c.textBaseline = "middle";
      c.font = `700 ${bounds.height * .7}px sans-serif`; c.fillText(text, out.width / 2, out.height / 2, bounds.width); }
    return out;
  }, [text, color, bounds]);
  return <KonvaImage image={canvas} x={pose.centerX} y={pose.centerY}
    offsetX={bounds.width / 2} offsetY={bounds.height / 2} scaleX={pose.scale} scaleY={pose.scale}
    rotation={pose.rotation} opacity={pose.opacity} width={bounds.width} height={bounds.height} />;
}
