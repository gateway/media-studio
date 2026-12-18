import type { ImageEditorSource } from "@/lib/studio-image-guidance";
import { loadEditorImage } from "./use-studio-image-editor-view";
import { useEffect, useState } from "react";
import { toControlApiDataPreviewPath } from "@/lib/media-paths";
import {
  readLayerPixels,
  type LayerPixels,
  type StackLayer,
} from "@/lib/studio-layer-stack";

export type LoadedStackLayer = LayerPixels & {
  image: HTMLImageElement;
  thumbnail: string;
};
export type LoadedLayerStack = Map<string, LoadedStackLayer>;

export function loadStackImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(
        new Error(
          "An image could not be opened. Close and reopen the editor to try again.",
        ),
      );
    image.src = url;
  });
}

function layerThumbnail(image: HTMLImageElement, pixels: LayerPixels) {
  const canvas = document.createElement("canvas");
  canvas.width = 96;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  const bounds = pixels.bounds ?? {
    x: 0,
    y: 0,
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
  const side = Math.max(bounds.width, bounds.height) * 1.08;
  context.drawImage(
    image,
    bounds.x + (bounds.width - side) / 2,
    bounds.y + (bounds.height - side) / 2,
    side,
    side,
    0,
    0,
    96,
    96,
  );
  return canvas.toDataURL("image/png");
}

export async function loadLayerStack(
  layers: StackLayer[],
  reference?: ImageEditorSource,
): Promise<LoadedLayerStack> {
  const loaded: LoadedLayerStack = new Map();
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("Image editing is unavailable in this browser.");
  let dimensions = "";
  for (const layer of layers) {
    const image = await loadLayerImage(layer, reference);
    const { naturalWidth: width, naturalHeight: height } = image;
    const next = `${width}x${height}`;
    if (!width || !height || (dimensions && next !== dimensions))
      throw new Error(
        "The layer sizes do not match. This set cannot be edited.",
      );
    dimensions = next;
    canvas.width = width;
    canvas.height = height;
    context.clearRect(0, 0, width, height);
    context.drawImage(image, 0, 0);
    const pixels = readLayerPixels(
      context.getImageData(0, 0, width, height).data,
      width,
      height,
    );
    loaded.set(layer.id, {
      ...pixels,
      image,
      thumbnail: layerThumbnail(image, pixels),
    });
  }
  canvas.width = 0;
  canvas.height = 0;
  return loaded;
}

export function useStudioLayerImages(
  initial: StackLayer[],
  sourceUrl: string | null,
  reference?: ImageEditorSource,
) {
  const [images, setImages] = useState<LoadedLayerStack | null>(null);
  const [error, setError] = useState("");
  const [source, setSource] = useState<HTMLImageElement | null>(null);
  const [sourceError, setSourceError] = useState("");
  useEffect(() => {
    let active = true;
    loadLayerStack(initial, reference).then(
      (result) => {
        if (active) setImages(result);
      },
      (failure: Error) => {
        if (active) setError(failure.message);
      },
    );
    return () => {
      active = false;
    };
  }, [initial, reference]);
  useEffect(() => {
    if (!sourceUrl) return;
    let active = true;
    (reference ? loadEditorImage(reference.original) : loadStackImage(sourceUrl)).then(
      (image) => {
        if (active) setSource(image);
      },
      () => {
        if (active) setSourceError("The original image could not be opened.");
      },
    );
    return () => {
      active = false;
    };
  }, [sourceUrl, reference]);
  return { images, error, source, sourceError };
}

function loadLayerImage(layer: StackLayer, reference?: ImageEditorSource) {
  if (reference) return loadEditorImage(reference.original);
  const url = toControlApiDataPreviewPath(layer.originalPath);
  if (!url) throw new Error("A layer file is unavailable.");
  return loadStackImage(url);
}
