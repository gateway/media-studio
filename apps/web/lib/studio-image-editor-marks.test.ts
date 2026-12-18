import { expect, it } from "vitest";
import { markShape, type Mark } from "./studio-image-editor-marks";

const mark: Mark = { id: "paint", tool: "brush", color: "#ff0000", width: 2,
  start: { x: 2, y: 5 }, end: { x: 7, y: 5 }, points: [2, 5, 7, 5], text: "" };

it("preserves GPT alpha brush and restore semantics, and independent colored markup", () => {
  expect(markShape(mark, false, true).attrs).toMatchObject({ stroke: "#fff", globalCompositeOperation: "destination-out", points: [2, 5, 7, 5] });
  expect(markShape({ ...mark, tool: "restore" }, false, true).attrs).toMatchObject({ globalCompositeOperation: "source-over" });
  expect(markShape({ ...mark, tool: "pen" }, false, true).attrs).toMatchObject({ stroke: "#ff0000", globalCompositeOperation: "source-over" });
  expect(markShape(mark, false, false).attrs).toMatchObject({ globalCompositeOperation: "source-over" });
  expect(markShape({ ...mark, tool: "restore" }, false, false).attrs).toMatchObject({ globalCompositeOperation: "destination-out" });
});
