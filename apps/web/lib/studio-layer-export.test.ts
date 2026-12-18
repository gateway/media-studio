// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { exportLayerStack } from "./studio-layer-export";
import { createLayerStack } from "./studio-layer-stack";
import { layerGroup } from "./studio-layer-test-fixtures";
import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";

afterEach(() => vi.restoreAllMocks());
function fixture() {
  const layers = createLayerStack(layerGroup());
  const images: LoadedLayerStack = new Map(
    layers.map((layer) => [
      layer.id,
      {
        image: { id: layer.id } as unknown as HTMLImageElement,
        width: 1024,
        height: 768,
        alpha: new Uint8Array(),
        hitThreshold: 8,
        bounds: { x: 100, y: 200, width: 200, height: 100 },
        thumbnail: "",
      },
    ]),
  );
  const context = { drawImage: vi.fn(), globalCompositeOperation: "" };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    context as unknown as CanvasRenderingContext2D,
  );
  const encode = vi
    .spyOn(HTMLCanvasElement.prototype, "toBlob")
    .mockImplementation(function (callback) {
      expect(this.width).toBe(1024);
      expect(this.height).toBe(768);
      callback(new Blob(["transparent PNG"], { type: "image/png" }));
    });
  return { layers, images, context, encode };
}

it("exports native dimensions, back to front, with the same subject-centered scale and no hidden image or editor chrome", async () => {
  const { layers, images, context, encode } = fixture();
  layers[1] = { ...layers[1], transform: { x: 40, y: -20, scale: 1.5 } };
  layers[0] = { ...layers[0], visible: false };
  layers[2].guides = [{ mode: "markup", mark: { id: "brush", tool: "pen", color: "#ff7667", width: 8,
    start: { x: 1, y: 1 }, end: { x: 5, y: 5 }, points: [1, 1, 5, 5], text: "" } }];
  const before = JSON.stringify(layers);
  const blob = await exportLayerStack(layers, images);
  expect(blob.type).toBe("image/png");
  expect(context.globalCompositeOperation).toBe("source-over");
  expect(context.drawImage.mock.calls).toEqual([
    [images.get("id-0")!.image, 0, 0, 1024, 768],
    [images.get("id-1")!.image, -60, -145, 1536, 1152],
  ]);
  expect(encode.mock.calls[0][1]).toBe("image/png");
  expect(JSON.stringify(layers)).toBe(before);
  expect(encode.mock.instances[0].width).toBe(0);
});

it("exports reordered layers in their current order", async () => {
  const { layers, images, context } = fixture();
  await exportLayerStack([layers[2], layers[0], layers[1]], images);
  expect(context.drawImage.mock.calls.map(([image]) => image.id)).toEqual([
    "id-1",
    "id-2",
    "id-0",
  ]);
});

it("retains the layout after an encoding failure and can retry", async () => {
  const { layers, images, encode } = fixture();
  const before = JSON.stringify(layers);
  encode.mockImplementationOnce((callback) => callback(null));
  await expect(exportLayerStack(layers, images)).rejects.toThrow(
    "Your changes are still here",
  );
  expect(JSON.stringify(layers)).toBe(before);
  expect((await exportLayerStack(layers, images)).type).toBe("image/png");
});

it("refuses empty visibility and incomplete sets instead of silently saving a different layout", async () => {
  const { layers, images } = fixture();
  await expect(
    exportLayerStack(
      layers.map((layer) => ({ ...layer, visible: false })),
      images,
    ),
  ).rejects.toThrow("Show at least one layer");
  images.delete("id-1");
  await expect(exportLayerStack(layers, images)).rejects.toThrow(
    "complete layer set",
  );
});

it("exports the local headline, opacity and rotation without guidance", async () => {
  const { layers, images, context } = fixture();
  const drawing = { ...context, save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(), scale: vi.fn(), fillText: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(drawing as unknown as CanvasRenderingContext2D);
  const headline = { id: "headline", ordinal: -1, label: "Headline", visible: true, originalPath: "", transform: { x: 10, y: 20, scale: 1.5, rotation: 45, opacity: .6 },
    headline: { text: "Set sail", color: "#5a86fe", bounds: { x: 20, y: 30, width: 200, height: 50 } } };
  await exportLayerStack([headline, ...layers], images);
  expect(drawing.fillText).toHaveBeenCalledWith("Set sail", 120, 55, 200);
  expect(drawing.rotate).toHaveBeenCalledWith(Math.PI / 4);
  expect(drawing.drawImage).toHaveBeenCalledTimes(3);
  expect(drawing.fillText).toHaveBeenCalledOnce();
});
