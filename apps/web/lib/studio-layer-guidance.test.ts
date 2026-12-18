import { expect, it } from "vitest";
import { formatLayerMask, worldLayerMarks } from "./studio-layer-guidance";
import { layerLocalPoint, layerWorldPoint, type StackLayer } from "./studio-layer-stack";
import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";
import type { Mark } from "./studio-image-editor-marks";
const bounds = { x: 100, y: 200, width: 300, height: 400 };
const mark: Mark = { id: "sail", tool: "brush", color: "#ff7667", width: 12, start: { x: 120, y: 240 }, end: { x: 140, y: 260 }, points: [120, 240, 140, 260], text: "" };
const layer: StackLayer = { id: "boat", ordinal: 1, label: "Boat", visible: true, originalPath: "boat.png", transform: { x: 87, y: -26, scale: 1.5, rotation: 75 }, guides: [{ mode: "mask", mark }] };
it("keeps paint aligned with the moved, scaled and rotated object independently of viewport geometry", () => {
  const world = layerWorldPoint(layer, bounds, mark.start);
  const local = layerLocalPoint(layer, bounds, world);
  expect(local.x).toBeCloseTo(mark.start.x); expect(local.y).toBeCloseTo(mark.start.y);
  const images = new Map([[layer.id, { bounds }]]) as LoadedLayerStack;
  const exported = worldLayerMarks([layer], images, "mask");
  expect(exported[0].start).toEqual(world); expect(exported[0].width).toBe(18);
  expect(worldLayerMarks([layer], images, "markup")).toEqual([]);
  expect(worldLayerMarks([{ ...layer, visible: false }], images, "mask")).toEqual([]);
  expect(mark.start).toEqual({ x: 120, y: 240 });
});
it.each(["transparent", "white-on-black"] as const)("encodes the same selection using %s pixels including antialiased edges", (convention) => {
  const data = new Uint8ClampedArray([0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 128]);
  const context = { getImageData: () => ({ data }), putImageData: () => {} };
  formatLayerMask({ width: 3, height: 1, getContext: () => context } as unknown as HTMLCanvasElement, convention);
  expect([...data]).toEqual(convention === "transparent" ? [255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 127] : [0, 0, 0, 255, 255, 255, 255, 255, 128, 128, 128, 255]);
});
