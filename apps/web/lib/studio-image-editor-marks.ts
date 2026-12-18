import { Group } from "konva/lib/Group";
import { Arrow } from "konva/lib/shapes/Arrow";
import { Ellipse } from "konva/lib/shapes/Ellipse";
import { Line } from "konva/lib/shapes/Line";
import { Rect } from "konva/lib/shapes/Rect";
import { Text } from "konva/lib/shapes/Text";

import type { GuidanceMode } from "@/lib/studio-image-guidance";

export type Point = { x: number; y: number };
export type ImageSize = { width: number; height: number };
export type DrawingTool =
  "brush" | "restore" | "pen" | "arrow" | "rectangle" | "ellipse" | "text";
export type EditorTool = DrawingTool | "select" | "pan";

export type Mark = {
  id: string;
  tool: DrawingTool;
  color: string;
  width: number;
  start: Point;
  end: Point;
  points: number[];
  text: string;
};

export type ImageGuidance = {
  sourceId: string;
  mode: GuidanceMode;
  marks: Mark[];
  png: Blob;
};

export type EditableImageGuidance = Pick<ImageGuidance, "mode" | "marks">;

const maskPreviewColor = "#d5dd59";
const maskExportColor = "#fff";

export function extendMark(mark: Mark, end: Point): Mark {
  const points = pathTools.has(mark.tool)
    ? [...mark.points, end.x, end.y]
    : mark.points;
  return { ...mark, end, points };
}

const pathTools = new Set<DrawingTool>(["brush", "restore", "pen"]);

function markColor(mark: Mark, selected: boolean, exporting: boolean) {
  if (mark.tool === "brush" || mark.tool === "restore")
    return exporting ? maskExportColor : maskPreviewColor;
  return selected ? "#f2ed82" : mark.color;
}

function markBounds({ start, end }: Mark) {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

export function markShape(mark: Mark, selected: boolean, exporting: boolean) {
  const { start, end, width, id } = mark;
  const color = markColor(mark, selected, exporting);
  const style = {
    id,
    stroke: color,
    strokeWidth: width,
    hitStrokeWidth: Math.max(width, 12),
  };
  switch (mark.tool) {
    case "brush":
    case "restore":
    case "pen":
      return {
        kind: "line",
        attrs: {
          ...style,
          points: mark.points,
          lineCap: "round",
          lineJoin: "round",
          globalCompositeOperation: maskCompositeOperation(
            mark.tool,
            exporting,
          ),
        },
      } as const;
    case "arrow": {
      const points = [start.x, start.y, end.x, end.y];
      return {
        kind: "arrow",
        attrs: {
          ...style,
          points,
          fill: color,
          pointerLength: width * 3,
          pointerWidth: width * 3,
        },
      } as const;
    }
    case "rectangle":
      return {
        kind: "rect",
        attrs: { ...style, ...markBounds(mark) },
      } as const;
    case "ellipse": {
      const bounds = markBounds(mark);
      const radiusX = bounds.width / 2;
      const radiusY = bounds.height / 2;
      const { x, y } = bounds;
      return {
        kind: "ellipse",
        attrs: { ...style, x: x + radiusX, y: y + radiusY, radiusX, radiusY },
      } as const;
    }
    case "text":
      return {
        kind: "text",
        attrs: {
          id,
          ...start,
          text: mark.text,
          fill: color,
          fontFamily: "sans-serif",
          fontSize: width * 4,
          fontStyle: "bold",
        },
      } as const;
  }
}

function maskCompositeOperation(
  tool: DrawingTool,
  exporting: boolean,
): GlobalCompositeOperation {
  const erasing = exporting ? tool === "brush" : tool === "restore";
  return erasing ? "destination-out" : "source-over";
}

export function exportShape(mark: Mark, exporting = true) {
  const shape = markShape(mark, false, exporting);
  switch (shape.kind) {
    case "line":
      return new Line(shape.attrs);
    case "arrow":
      return new Arrow(shape.attrs);
    case "rect":
      return new Rect(shape.attrs);
    case "ellipse":
      return new Ellipse(shape.attrs);
    case "text":
      return new Text(shape.attrs);
  }
}

function hasUsableAlpha(canvas: HTMLCanvasElement, mode: GuidanceMode) {
  const pixels = canvas
    .getContext("2d")
    ?.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!pixels) return false;
  let transparent = false;
  let visible = mode === "mask";
  for (let offset = 3; offset < pixels.length; offset += 4) {
    const alpha = pixels[offset];
    transparent ||= alpha === 0;
    visible ||= alpha > 0;
    if (transparent && visible) return true;
  }
  return false;
}

export function exportGuidance(
  mode: GuidanceMode,
  marks: Mark[],
  size: ImageSize,
) {
  const group = new Group();
  if (mode === "mask") group.add(new Rect({ ...size, fill: maskExportColor }));
  for (const mark of marks) group.add(exportShape(mark));
  const canvas = group.toCanvas({ ...size, x: 0, y: 0, pixelRatio: 1 });
  group.destroy();
  if (!hasUsableAlpha(canvas, mode)) {
    throw new Error(
      mode === "mask"
        ? "Paint an area to change, or clear the selection."
        : "Add visible marks and leave part of the canvas transparent.",
    );
  }
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Could not export a PNG for this image size."));
    }, "image/png");
  });
}
