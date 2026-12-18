import type { Mark } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";
import type { StudioLayerResult } from "@/lib/studio-layer-results";

export type LayerBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export type StackLayer = {
  id: string;
  ordinal: number;
  label: string;
  originalPath: string;
  visible: boolean;
  transform?: { x: number; y: number; scale: number; rotation?: number; opacity?: number };
  headline?: { text: string; color: string; bounds: LayerBounds };
  guides?: { mode: GuidanceMode; mark: Mark }[];
  locked?: boolean;
};
export type LayerPixels = {
  width: number;
  height: number;
  alpha: Uint8Array;
  bounds: LayerBounds | null;
  hitThreshold: number;
};

/** Front first; provider ordinals and labels remain attached to the output identity. */
export function createLayerStack(group: StudioLayerResult): StackLayer[] {
  if (!group.complete) return [];
  return group.slots
    .map((slot) => ({
      id: slot.assetId!,
      ordinal: slot.ordinal,
      label: slot.label,
      originalPath: slot.originalPath!,
      visible: true,
      locked: slot.ordinal === 0,
    }))
    .reverse();
}

export function moveStackLayer(
  stack: StackLayer[],
  id: string,
  position: number,
) {
  const from = stack.findIndex((layer) => layer.id === id);
  if (from < 0) return stack;
  const to = Math.max(0, Math.min(stack.length - 1, position));
  if (from === to) return stack;
  const next = [...stack];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
}

export function toggleStackLayer(stack: StackLayer[], id: string) {
  return stack.map((layer) =>
    layer.id === id ? { ...layer, visible: !layer.visible } : layer,
  );
}

export function readLayerPixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): LayerPixels {
  const alpha = new Uint8Array(width * height);
  // Provider PNGs can have scattered almost invisible pixels far from the subject.
  // Fall back to nonzero alpha only when the entire layer is legitimately faint.
  let peak = 0;
  for (let index = 0; index < alpha.length; index++) {
    alpha[index] = rgba[index * 4 + 3];
    peak = Math.max(peak, alpha[index]);
  }
  const hitThreshold = peak > 8 ? 8 : 0;
  let left = width,
    top = height,
    right = -1,
    bottom = -1;
  for (let index = 0; index < alpha.length; index++) {
    if (alpha[index] <= hitThreshold) continue;
    const x = index % width,
      y = Math.floor(index / width);
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return {
    width,
    height,
    alpha,
    hitThreshold,
    bounds:
      right < 0
        ? null
        : {
            x: left,
            y: top,
            width: right - left + 1,
            height: bottom - top + 1,
          },
  };
}

export function hitStackLayer(
  stack: StackLayer[],
  pixels: ReadonlyMap<string, LayerPixels>,
  x: number,
  y: number,
) {
  return (
    stack.find((layer) => hitLayer(layer, pixels.get(layer.id), x, y))?.id ?? null
  );
}

export function layerPose(layer: StackLayer, bounds: LayerBounds | null) {
  const transform = layer.transform ?? { x: 0, y: 0, scale: 1 };
  const cx = bounds ? bounds.x + bounds.width / 2 : 0;
  const cy = bounds ? bounds.y + bounds.height / 2 : 0;
  return {
    x: transform.x + cx * (1 - transform.scale),
    y: transform.y + cy * (1 - transform.scale),
    scale: transform.scale,
    rotation: transform.rotation ?? 0,
    opacity: transform.opacity ?? 1,
    cx, cy, centerX: cx + transform.x, centerY: cy + transform.y,
  };
}

export function transformedLayerBounds(layer: StackLayer, bounds: LayerBounds) {
  const pose = layerPose(layer, bounds);
  return {
    x: pose.x + bounds.x * pose.scale,
    y: pose.y + bounds.y * pose.scale,
    width: bounds.width * pose.scale,
    height: bounds.height * pose.scale,
    rotation: pose.rotation,
  };
}

export function transformStackLayer(
  stack: StackLayer[],
  id: string,
  transform: NonNullable<StackLayer["transform"]>,
) {
  return stack.map((layer) =>
    layer.id === id && canTransformStackLayer(layer)
      ? {
          ...layer,
          transform: {
            ...transform,
            scale: Math.max(0.25, Math.min(2, transform.scale)),
          },
        }
      : layer,
  );
}

function insideLayer(data: LayerPixels, x: number, y: number) {
  return x >= 0 && y >= 0 && x < data.width && y < data.height;
}

export function canTransformStackLayer(layer: StackLayer | undefined) {
  if (!layer) return false;
  return layer.visible && !layer.locked;
}

/** Source coordinates for pixels and guidance; inverse of the rendered layer pose. */
export function layerLocalPoint(layer: StackLayer, bounds: LayerBounds | null, point: { x: number; y: number }) {
  const pose = layerPose(layer, bounds);
  const angle = -pose.rotation * Math.PI / 180;
  const x = point.x - pose.cx - (layer.transform?.x ?? 0);
  const y = point.y - pose.cy - (layer.transform?.y ?? 0);
  return { x: pose.cx + (x * Math.cos(angle) - y * Math.sin(angle)) / pose.scale,
    y: pose.cy + (x * Math.sin(angle) + y * Math.cos(angle)) / pose.scale };
}
export function layerWorldPoint(layer: StackLayer, bounds: LayerBounds | null, point: { x: number; y: number }) {
  const pose = layerPose(layer, bounds);
  const angle = pose.rotation * Math.PI / 180;
  const x = (point.x - pose.cx) * pose.scale, y = (point.y - pose.cy) * pose.scale;
  return { x: pose.cx + (layer.transform?.x ?? 0) + x * Math.cos(angle) - y * Math.sin(angle),
    y: pose.cy + (layer.transform?.y ?? 0) + x * Math.sin(angle) + y * Math.cos(angle) };
}

function hitLayer(layer: StackLayer, data: LayerPixels | undefined, x: number, y: number) {
  if (!layer.visible || layer.transform?.opacity === 0) return false;
  const bounds = layerSourceBounds(layer, data);
  const point = layerLocalPoint(layer, bounds, { x, y });
  if (layer.headline) return insideBounds(point, layer.headline.bounds);
  if (!data) return false;
  const px = Math.floor(point.x), py = Math.floor(point.y);
  return insideLayer(data, px, py) && data.alpha[py * data.width + px] > data.hitThreshold;
}
function insideBounds(point: { x: number; y: number }, bounds: LayerBounds) {
  return point.x >= bounds.x && point.y >= bounds.y && point.x <= bounds.x + bounds.width && point.y <= bounds.y + bounds.height;
}

export function layerSourceBounds(layer: StackLayer, data?: Pick<LayerPixels, "bounds">) {
  return layer.headline?.bounds ?? data?.bounds ?? null;
}

export function layerDisplayName(label: string) {
  if (label.length <= 32) return label;
  const subjects: [RegExp, string][] = [
    [/^(?:a |the )?(?:(?:clean|reconstructed|original|tabletop) )*(?:background|backdrop)\b/i, "Background"],
    [/\bsail\s?boat\b/i, "Sailboat"], [/\bspinning top\b/i, "Spinning top"],
    [/\bmug\b/i, "Mug"], [/\bball\b/i, "Ball"],
  ];
  return subjects.find(([pattern]) => pattern.test(label))?.[1] ?? label;
}
