import { useEffect, useRef, useState, type RefObject } from "react";

import type { ImageEditorSource } from "@/lib/studio-image-guidance";
import type { ImageSize, Point } from "@/lib/studio-image-editor-marks";
import { blobToImageElement } from "@/lib/studio-composer-file-utils";

type View = Point & { zoom: number };
const fitView: View = { x: 0, y: 0, zoom: 1 };

export function useStudioImageEditorView() {
  const viewport = useRef<HTMLDivElement>(null);
  const size = useViewportSize(viewport);
  const [view, setView] = useState(fitView);
  function zoom(
    factor: number,
    anchor = { x: size.width / 2, y: size.height / 2 },
  ) {
    setView((previous) => {
      const zoom = Math.max(1, Math.min(8, previous.zoom * factor));
      const relativeX = anchor.x - size.width / 2;
      const relativeY = anchor.y - size.height / 2;
      const ratio = zoom / previous.zoom;
      if (zoom === 1) return fitView;
      return {
        zoom,
        x: relativeX - (relativeX - previous.x) * ratio,
        y: relativeY - (relativeY - previous.y) * ratio,
      };
    });
  }
  function pan(delta: Point) {
    setView((previous) => ({
      ...previous,
      x: previous.x + delta.x,
      y: previous.y + delta.y,
    }));
  }
  return { viewport, size, view, zoom, pan, fit: () => setView(fitView) };
}

function useViewportSize(ref: RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState<ImageSize>({ width: 0, height: 0 });
  useEffect(() => {
    const viewport = ref.current;
    if (!viewport) return;
    const measure = () =>
      setSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    measure();
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

export function imageViewTransform(
  size: ImageSize,
  image: ImageSize,
  { zoom, x, y }: View,
) {
  const scale =
    Math.min(size.width / image.width, size.height / image.height) * zoom;
  return {
    scale,
    x: (size.width - image.width * scale) / 2 + x,
    y: (size.height - image.height * scale) / 2 + y,
  };
}

export function loadEditorImage(original: ImageEditorSource["original"]) {
  const error = "Could not load the original image.";
  if (typeof original !== "string") return blobToImageElement(original, error);
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(error));
    image.src = original;
  });
}

export function useStudioImageEditorSource(source: ImageEditorSource) {
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState("");
  const { original } = source;
  useEffect(() => {
    let active = true;
    loadEditorImage(original).then(
      (result) => {
        if (active) setImage(result);
      },
      (error: Error) => {
        if (active) setLoadError(error.message);
      },
    );
    return () => {
      active = false;
    };
  }, [original]);
  return { image, loadError };
}
