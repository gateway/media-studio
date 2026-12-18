"use client";

import "konva/lib/shapes/Image";
import type { Layer as KonvaLayer } from "konva/lib/Layer";
import type { Stage as KonvaStage } from "konva/lib/Stage";
import { useEffect, useRef } from "react";
import {
  Arrow,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
} from "react-konva/lib/ReactKonvaCore";

import { useStudioImageEditorPointer } from "@/hooks/studio/use-studio-image-editor-pointer";
import {
  imageViewTransform,
  useStudioImageEditorView,
} from "@/hooks/studio/use-studio-image-editor-view";
import {
  markShape,
  type ImageSize,
  type Mark,
  type EditorTool,
} from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";

export type EditorCanvasProps = {
  mode: GuidanceMode;
  image: HTMLImageElement | null;
  loadError: string;
  settings: { tool: EditorTool; color: string; stroke: number; text: string };
  marks: Mark[];
  selection: string | null;
  onSelect: (id: string | null) => void;
  onCommit: (mark: Mark) => void;
  view: ReturnType<typeof useStudioImageEditorView>;
};

function EditorCanvasMark({
  mark,
  selected,
}: {
  mark: Mark;
  selected: boolean;
}) {
  const shape = markShape(mark, selected, false);
  switch (shape.kind) {
    case "line":
      return <Line {...shape.attrs} />;
    case "arrow":
      return <Arrow {...shape.attrs} />;
    case "rect":
      return <Rect {...shape.attrs} />;
    case "ellipse":
      return <Ellipse {...shape.attrs} />;
    case "text":
      return <Text {...shape.attrs} />;
  }
}

function sourceSize(image: HTMLImageElement): ImageSize {
  return { width: image.naturalWidth, height: image.naturalHeight };
}

export function StudioImageEditorCanvas({
  mode,
  image,
  loadError,
  settings,
  marks,
  selection,
  onSelect,
  onCommit,
  view,
}: EditorCanvasProps) {
  const stage = useRef<KonvaStage>(null);
  const imageSize = image ? sourceSize(image) : null;
  const transform = imageSize
    ? imageViewTransform(view.size, imageSize, view.view)
    : { x: 0, y: 0, scale: 1 };
  const { draft, cancel: _cancel, ...pointerHandlers } = useStudioImageEditorPointer({
    settings,
    size: imageSize,
    transform,
    onSelect,
    onCommit,
    hitTest: (point) => stage.current?.getIntersection(point)?.id() ?? null,
    onZoom: view.zoom,
    onPan: view.pan,
  });
  const { viewport, zoom } = view;
  useEffect(() => {
    const element = viewport.current;
    function onWheel(event: WheelEvent) {
      if (!element || !event.ctrlKey) return;
      event.preventDefault();
      const bounds = element.getBoundingClientRect();
      zoom(event.deltaY < 0 ? 1.12 : 1 / 1.12, {
        x: event.clientX - bounds.x,
        y: event.clientY - bounds.y,
      });
    }
    element?.addEventListener("wheel", onWheel, { passive: false });
    return () => element?.removeEventListener("wheel", onWheel);
  }, [viewport, zoom]);

  return (
    <div
      className="studio-image-editor-viewport"
      ref={viewport}
      data-tool={settings.tool}
      data-testid="studio-image-editor-canvas"
      {...pointerHandlers}
      onLostPointerCapture={pointerHandlers.onPointerCancel}
    >
      {image && imageSize ? (
        <Stage ref={stage} {...view.size}>
          <Layer listening={false}>
            <Group
              x={transform.x}
              y={transform.y}
              scaleX={transform.scale}
              scaleY={transform.scale}
            >
              <KonvaImage image={image} {...imageSize} />
            </Group>
          </Layer>
          <Layer
            listening={settings.tool === "select"}
            ref={(layer: KonvaLayer | null) => {
              if (layer)
                layer.getNativeCanvasElement().style.opacity =
                  mode === "mask" ? "0.52" : "1";
            }}
          >
            <Group
              x={transform.x}
              y={transform.y}
              scaleX={transform.scale}
              scaleY={transform.scale}
              clip={{ x: 0, y: 0, ...imageSize }}
            >
              {marks.map((mark) => (
                <EditorCanvasMark
                  key={mark.id}
                  mark={mark}
                  selected={mark.id === selection}
                />
              ))}
              {draft && <EditorCanvasMark mark={draft} selected={false} />}
            </Group>
          </Layer>
        </Stage>
      ) : (
        <span role="status">{loadError || "Loading original image…"}</span>
      )}
    </div>
  );
}
