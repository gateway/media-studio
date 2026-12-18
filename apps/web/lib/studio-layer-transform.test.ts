import { expect, it } from "vitest";
import {
  createLayerStack,
  hitStackLayer,
  layerPose,
  readLayerPixels,
  transformedLayerBounds,
  transformStackLayer,
} from "./studio-layer-stack";
import { imageViewTransform } from "@/hooks/studio/use-studio-image-editor-view";
import { layerGroup } from "./studio-layer-test-fixtures";

function subject(
  width: number,
  height: number,
  box: number[],
  noise: number[],
) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of [
    [box[0], box[1]],
    [box[2], box[3]],
  ])
    rgba[(y * width + x) * 4 + 3] = 255;
  for (const [x, y] of [
    [noise[0], noise[1]],
    [noise[2], noise[3]],
  ])
    rgba[(y * width + x) * 4 + 3] = 8;
  const before = rgba.slice();
  const pixels = readLayerPixels(rgba, width, height);
  expect(rgba.every((value, index) => value === before[index])).toBe(true);
  return pixels;
}

it("excludes measured provider alpha noise from both bounds and hits while preserving every pixel", () => {
  const stack = createLayerStack(layerGroup());
  const top = subject(1024, 1024, [630, 459, 930, 790], [34, 0, 999, 880]);
  const boat = subject(1024, 1024, [140, 282, 588, 775], [2, 28, 877, 804]);
  expect(top.bounds).toEqual({ x: 630, y: 459, width: 301, height: 332 });
  expect(boat.bounds).toEqual({ x: 140, y: 282, width: 449, height: 494 });
  expect(top.alpha[34]).toBe(8);
  const data = new Map([
    ["id-2", top],
    ["id-1", boat],
  ]);
  expect(hitStackLayer(stack, data, 34, 0)).toBeNull();
  expect(hitStackLayer(stack, data, 140, 282)).toBe("id-1");
  expect(hitStackLayer(stack, data, 630, 459)).toBe("id-2");
  const faint = readLayerPixels(
    new Uint8ClampedArray([1, 2, 3, 1, 1, 2, 3, 8]),
    2,
    1,
  );
  expect(faint.bounds).toEqual({ x: 0, y: 0, width: 2, height: 1 });
  expect(hitStackLayer(stack, new Map([["id-2", faint]]), 0, 0)).toBe("id-2");
});

it.each([1, 2.5])(
  "keeps native bounds, scale center and hit coordinates at zoom %s on a non-square panned view",
  (zoom) => {
    const stack = createLayerStack(layerGroup());
    const pixels = subject(1200, 800, [140, 282, 588, 775], [2, 28, 877, 790]);
    const layer = stack.find((item) => item.id === "id-1")!;
    const view = imageViewTransform({ width: 600, height: 400 }, pixels, {
      zoom,
      x: 17,
      y: -23,
    });
    expect(view.scale).toBe(zoom * 0.5);
    const bounds = pixels.bounds!;
    const screen = {
      x: view.x + bounds.x * view.scale,
      y: view.y + bounds.y * view.scale,
      width: bounds.width * view.scale,
      height: bounds.height * view.scale,
    };
    expect(screen).toEqual(
      zoom === 1
        ? { x: 87, y: 118, width: 224.5, height: 247 }
        : { x: -258, y: 29.5, width: 561.25, height: 617.5 },
    );
    const changed = transformStackLayer(stack, layer.id, {
      x: 100,
      y: -70,
      scale: 1.5,
    });
    const transformed = changed.find((item) => item.id === layer.id)!;
    const b = transformedLayerBounds(transformed, bounds);
    expect(b.x + b.width / 2).toBe(bounds.x + bounds.width / 2 + 100);
    expect(b.y + b.height / 2).toBe(bounds.y + bounds.height / 2 - 70);
    const pose = layerPose(transformed, bounds);
    const native = {
      x: pose.x + 140 * pose.scale + 0.1,
      y: pose.y + 282 * pose.scale + 0.1,
    };
    const display = {
      x: view.x + native.x * view.scale,
      y: view.y + native.y * view.scale,
    };
    expect(
      hitStackLayer(
        changed,
        new Map([[layer.id, pixels]]),
        (display.x - view.x) / view.scale,
        (display.y - view.y) / view.scale,
      ),
    ).toBe(layer.id);
    expect(layer.transform).toBeUndefined();
    expect(pixels.bounds).toEqual(bounds);
  },
);

it("locks background and hidden objects and clamps scale to 25–200 percent", () => {
  const stack = createLayerStack(layerGroup());
  expect(
    transformStackLayer(stack, "id-0", { x: 12, y: 30, scale: 2 }),
  ).toEqual(stack);
  expect(
    transformStackLayer(
      stack.map((l) => ({ ...l, visible: false })),
      "id-1",
      { x: 12, y: 30, scale: 2 },
    ).every((l) => !l.transform),
  ).toBe(true);
  expect(
    transformStackLayer(stack, "id-1", { x: 12, y: 30, scale: 9 })[1].transform
      ?.scale,
  ).toBe(2);
  expect(
    transformStackLayer(stack, "id-1", { x: 12, y: 30, scale: -9 })[1].transform
      ?.scale,
  ).toBe(0.25);
});
