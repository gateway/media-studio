import { Group } from "konva/lib/Group";
import { exportShape, type Mark } from "./studio-image-editor-marks";
import { layerPose, layerSourceBounds, layerWorldPoint, type StackLayer, type LayerBounds } from "./studio-layer-stack";
import type { GuidanceMode } from "./studio-image-guidance";
import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";

export function activeLayerGuides(layer: StackLayer, mode: GuidanceMode) {
  return (layer.guides ?? []).filter((guide) => guide.mode === mode).map(({ mark }) => mark);
}
/** Isolate each object's eraser before compositing: it cannot erase another object's guide. */
export function layerGuideCanvas(layers: StackLayer[], images: LoadedLayerStack, mode: GuidanceMode) {
  const size = images.values().next().value;
  if (!size) throw new Error("Wait for the image to open.");
  const out = document.createElement("canvas");
  out.width = size.width; out.height = size.height;
  const context = out.getContext("2d");
  if (!context) throw new Error("Image editing is unavailable in this browser.");
  for (const layer of [...layers].reverse().filter((item) => item.visible)) {
    const group = guideGroup(layer, images);
    for (const mark of activeLayerGuides(layer, mode)) group.add(exportShape(mark, false));
    const canvas = group.toCanvas({ x: 0, y: 0, width: size.width, height: size.height, pixelRatio: 1 });
    context.drawImage(canvas, 0, 0);
    group.destroy(); canvas.width = 0; canvas.height = 0;
  }
  return out;
}
/** Stored masks retain the established transparent-edit convention. NB conversion stays backend-owned. */
export function formatLayerMask(canvas: HTMLCanvasElement, convention: "transparent" | "white-on-black") {
  const context = canvas.getContext("2d")!;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const alpha = pixels.data[i + 3];
    const color = convention === "transparent" ? 255 : alpha;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = color;
    pixels.data[i + 3] = convention === "transparent" ? 255 - alpha : 255;
  }
  context.putImageData(pixels, 0, 0);
  return canvas;
}
export function canvasPng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob); else reject(new Error("Could not export the image. Your draft is still here."));
  }, "image/png"));
}
export function worldLayerMarks(layers: StackLayer[], images: LoadedLayerStack, mode: GuidanceMode) {
  return layers.filter((layer) => layer.visible).flatMap((layer) => {
    const bounds = layerSourceBounds(layer, images.get(layer.id));
    return activeLayerGuides(layer, mode).map((mark) => worldMark(mark, layer, bounds));
  });
}
function worldMark(mark: Mark, layer: StackLayer, bounds: LayerBounds | null): Mark {
  const point = (x: number, y: number) => layerWorldPoint(layer, bounds, { x, y });
  const source = flattenedShape(mark, layer);
  const points: number[] = [];
  for (let i = 0; i < source.points.length; i += 2) { const p = point(source.points[i], source.points[i + 1]); points.push(p.x, p.y); }
  return { ...source, start: point(mark.start.x, mark.start.y), end: point(mark.end.x, mark.end.y), points,
    width: mark.width * (layer.transform?.scale ?? 1) };
}

function guideGroup(layer: StackLayer, images: LoadedLayerStack) {
  const pose = layerPose(layer, layerSourceBounds(layer, images.get(layer.id)));
  return new Group({ x: pose.centerX, y: pose.centerY,
    offsetX: pose.cx, offsetY: pose.cy, rotation: pose.rotation, scaleX: pose.scale, scaleY: pose.scale });
}

/** The saved mark contract has no rotation field; store rotated outlines as their actual paths. */
function flattenedShape(mark: Mark, layer: StackLayer): Mark {
  if (!layer.transform?.rotation) return mark;
  const { start: a, end: b } = mark;
  if (mark.tool === "rectangle") return { ...mark, tool: "pen", points: [a.x, a.y, b.x, a.y, b.x, b.y, a.x, b.y, a.x, a.y] };
  if (mark.tool !== "ellipse") return mark;
  const points: number[] = [];
  for (let step = 0; step <= 48; step++) {
    const angle = step * Math.PI / 24;
    points.push((a.x + b.x) / 2 + (b.x - a.x) / 2 * Math.cos(angle), (a.y + b.y) / 2 + (b.y - a.y) / 2 * Math.sin(angle));
  }
  return { ...mark, tool: "pen", points };
}

export function cutoutSelectorIssue(layers: StackLayer[], mode: GuidanceMode, selector = false) {
  if (!selector || mode !== "markup") return null;
  const rotated = layers.some((layer) => layer.visible && hasRotatedSelector(layer));
  return rotated ? "Cutout rectangles and ellipses must stay unrotated. Set Rotation to 0° before applying or using this guidance in Composer. Your selector draft is preserved." : null;
}
function hasRotatedSelector(layer: StackLayer) {
  if ((layer.transform?.rotation ?? 0) % 360 === 0) return false;
  return activeLayerGuides(layer, "markup").some((mark) => ["rectangle", "ellipse"].includes(mark.tool));
}
