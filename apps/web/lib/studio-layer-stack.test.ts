import { layerDisplayName } from "./studio-layer-stack";
import { expect, it } from "vitest";
import {
  createLayerStack,
  hitStackLayer,
  moveStackLayer,
  readLayerPixels,
  toggleStackLayer,
} from "./studio-layer-stack";

import { layerGroup } from "./studio-layer-test-fixtures";

function pixels(alpha: number[]) {
  return readLayerPixels(
    new Uint8ClampedArray(alpha.flatMap((value) => [20, 30, 40, value])),
    3,
    2,
  );
}

it("maps provider background zero to the bottom without modifying the returned group", () => {
  const group = layerGroup();
  const stack = createLayerStack(group);
  expect(stack.map((layer) => layer.ordinal)).toEqual([2, 1, 0]);
  expect(group.slots.map((slot) => slot.ordinal)).toEqual([0, 1, 2]);
  expect(createLayerStack({ ...group, complete: false })).toEqual([]);
});

it("selects the front visible subject through transparent pixels, including an overlapping pair", () => {
  const stack = createLayerStack(layerGroup());
  const data = new Map([
    ["id-0", pixels([255, 255, 255, 255, 255, 255])],
    ["id-1", pixels([0, 255, 255, 0, 0, 0])],
    ["id-2", pixels([0, 0, 255, 0, 0, 0])],
  ]);
  expect(hitStackLayer(stack, data, 1.8, 0.5)).toBe("id-1");
  expect(hitStackLayer(stack, data, 2.4, 0.5)).toBe("id-2");
  expect(hitStackLayer(moveStackLayer(stack, "id-1", 0), data, 2.4, 0.5)).toBe(
    "id-1",
  );
  expect(hitStackLayer(toggleStackLayer(stack, "id-2"), data, 2.4, 0.5)).toBe(
    "id-1",
  );
  expect(hitStackLayer(stack, data, 0.4, 1.5)).toBe("id-0");
  expect(hitStackLayer(stack, data, -0.1, 0)).toBeNull();
  expect(hitStackLayer(stack, data, 3, 1)).toBeNull();
  expect(
    hitStackLayer(
      stack.map((layer) => ({ ...layer, visible: false })),
      data,
      2,
      0,
    ),
  ).toBeNull();
});

it("keeps names, identity and hidden position across forward/backward moves and boundary requests", () => {
  const initial = createLayerStack(layerGroup(6));
  const hidden = toggleStackLayer(initial, "id-3");
  const forward = moveStackLayer(hidden, "id-3", 0);
  expect(forward[0]).toMatchObject({
    id: "id-3",
    ordinal: 3,
    label: "Layer 3",
    visible: false,
  });
  const backward = moveStackLayer(forward, "id-3", 5);
  expect(backward.at(-1)?.id).toBe("id-3");
  expect(toggleStackLayer(backward, "id-3").at(-1)?.visible).toBe(true);
  expect(moveStackLayer(backward, "id-3", 900)).toBe(backward);
  expect(moveStackLayer(backward, "unknown", 0)).toBe(backward);
  expect(initial.every((layer) => layer.visible)).toBe(true);
});

it("measures native visible bounds without cropping image coordinates or discarding faint pixels", () => {
  const data = pixels([0, 1, 255, 0, 0, 0]);
  expect(data.bounds).toEqual({ x: 2, y: 0, width: 1, height: 1 });
  expect(data.alpha).toEqual(new Uint8Array([0, 1, 255, 0, 0, 0]));
  expect(pixels([0, 0, 0, 0, 0, 0]).bounds).toBeNull();
});

it.each([
  ["Isolated toy sailboat with a beige sail on a transparent background", "Sailboat"],
  ["A colorful spinning top with red and blue stripes on transparent pixels", "Spinning top"],
  ["Reconstructed background with the sailboat and top removed", "Background"],
  ["A red ceramic mug with a long description", "Mug"],
  ["Original lettering", "Original lettering"],
])("uses a concise visual name for %s while leaving source metadata intact", (label, display) => {
  expect(layerDisplayName(label)).toBe(display);
});
