import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";
import { layerPose, type StackLayer } from "@/lib/studio-layer-stack";

/** Selection, comparison and position locks do not change the exported layout. */
export function layerExportKey(layers: StackLayer[]) {
  return JSON.stringify(
    layers.map(({ id, visible, transform, headline }) => ({ id, visible, transform, headline })),
  );
}

/** Draw original PNGs on a fresh transparent canvas, independently of the editor view. */
export async function exportLayerStack(
  layers: StackLayer[],
  images: LoadedLayerStack,
) {
  const size = images.values().next().value;
  if (!size || !layers.some((layer) => layer.visible))
    throw new Error("Show at least one layer before saving.");
  const canvas = document.createElement("canvas");
  canvas.width = size.width;
  canvas.height = size.height;
  try {
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Image saving is unavailable in this browser.");
    context.globalCompositeOperation = "source-over";
    for (const layer of [...layers].reverse()) {
      if (layer.headline) { drawHeadline(context, layer); continue; }
      const loaded = loadedLayer(images, layer.id, size);
      if (!layer.visible) continue;
      drawStackImage(context, layer, loaded);
    }
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else
          reject(
            new Error(
              "Could not create the PNG. Your changes are still here. Try again.",
            ),
          );
      }, "image/png");
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function loadedLayer(
  images: LoadedLayerStack,
  id: string,
  size: { width: number; height: number },
) {
  const loaded = images.get(id);
  if (!loaded || loaded.width !== size.width || loaded.height !== size.height)
    throw new Error("The complete layer set must be opened before saving.");
  return loaded;
}

function applyPose(context: CanvasRenderingContext2D, layer: StackLayer, bounds: import("./studio-layer-stack").LayerBounds | null) {
  const pose = layerPose(layer, bounds);
  context.globalAlpha = pose.opacity;
  context.translate(pose.cx + (layer.transform?.x ?? 0), pose.cy + (layer.transform?.y ?? 0));
  context.rotate(pose.rotation * Math.PI / 180);
  context.scale(pose.scale, pose.scale);
  context.translate(-pose.cx, -pose.cy);
}
function drawStackImage(context: CanvasRenderingContext2D, layer: StackLayer, loaded: NonNullable<LoadedLayerStack extends Map<string, infer T> ? T : never>) {
  const pose = layerPose(layer, loaded.bounds);
  if (!pose.rotation && pose.opacity === 1) {
    context.drawImage(loaded.image, pose.x, pose.y, loaded.width * pose.scale, loaded.height * pose.scale);
    return;
  }
  context.save();
  applyPose(context, layer, loaded.bounds);
  context.drawImage(loaded.image, 0, 0);
  context.restore();
}
export function drawHeadline(context: CanvasRenderingContext2D, layer: StackLayer) {
  if (!layer.visible || !layer.headline) return;
  const { text, color, bounds } = layer.headline;
  context.save();
  applyPose(context, layer, bounds);
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.font = `700 ${bounds.height * .7}px sans-serif`;
  context.fillText(text, bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, bounds.width);
  context.restore();
}
