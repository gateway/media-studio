// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createLayerStack } from "@/lib/studio-layer-stack";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import { loadLayerStack } from "./use-studio-layer-images";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function browserImages(sizes: number[][], failAt = -1) {
  let next = 0;
  const urls: string[] = [];
  const draws: unknown[][] = [];
  vi.stubGlobal(
    "Image",
    class {
      naturalWidth: number;
      naturalHeight: number;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      index = next++;
      constructor() {
        [this.naturalWidth, this.naturalHeight] = sizes[this.index] ?? [3, 2];
      }
      set src(url: string) {
        urls.push(url);
        queueMicrotask(() =>
          this.index === failAt ? this.onerror?.() : this.onload?.(),
        );
      }
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        clearRect: () => {},
        drawImage: (...args: unknown[]) => draws.push(args),
        getImageData: () => ({
          data: new Uint8ClampedArray([
            0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0,
            0, 0, 0,
          ]),
        }),
      }) as unknown as CanvasRenderingContext2D,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue(
    "data:cropped-thumbnail",
  );
  return { urls, draws };
}

it("opens original full-resolution files and crops only the separate thumbnails", async () => {
  const { urls, draws } = browserImages([
    [3, 2],
    [3, 2],
    [3, 2],
  ]);
  const result = await loadLayerStack(createLayerStack(layerGroup()));
  expect(urls).toEqual([
    "/api/control/files/outputs/full-2.png",
    "/api/control/files/outputs/full-1.png",
    "/api/control/files/outputs/full-0.png",
  ]);
  expect(result.get("id-1")).toMatchObject({
    width: 3,
    height: 2,
    bounds: { x: 1, y: 0, width: 1, height: 2 },
    thumbnail: "data:cropped-thumbnail",
  });
  expect(draws.filter((args) => args.length === 3)).toHaveLength(3);
  expect(draws.filter((args) => args.length === 9)).toHaveLength(3);
});

it("rejects a mismatched or unreadable PNG rather than opening a partial scene", async () => {
  browserImages([
    [3, 2],
    [2, 2],
  ]);
  await expect(loadLayerStack(createLayerStack(layerGroup()))).rejects.toThrow(
    "layer sizes do not match",
  );
  vi.restoreAllMocks();
  browserImages([[3, 2]], 0);
  await expect(loadLayerStack(createLayerStack(layerGroup()))).rejects.toThrow(
    "could not be opened",
  );
});
