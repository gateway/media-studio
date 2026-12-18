// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import { useStudioLayerSession } from "./use-studio-layer-session";

it("records each gesture once and undoes move, scale, visibility, order, lock and reset across selection changes", () => {
  const group = layerGroup();
  const before = JSON.stringify(group);
  const { result } = renderHook(() => useStudioLayerSession(group));
  const initial = result.current.layers;
  act(() => {
    result.current.begin();
    result.current.transform("id-1", { x: 5, y: 6, scale: 1 });
    result.current.transform("id-1", { x: 25, y: 30, scale: 1 });
    result.current.commit();
  });
  act(() => result.current.select("id-2"));
  act(() => result.current.undo());
  expect(result.current.layers).toEqual(initial);
  expect(result.current.selected).toBe("id-1");
  expect(result.current.canUndo).toBe(false);
  act(() => result.current.redo());
  expect(result.current.layers[1].transform).toEqual({
    x: 25,
    y: 30,
    scale: 1,
  });
  act(() => {
    result.current.begin();
    result.current.transform("id-1", { x: 25, y: 30, scale: 1.7 });
    result.current.commit();
  });
  act(() => result.current.toggle("id-1"));
  act(() => result.current.move("id-1", 0));
  act(() => result.current.reset());
  expect(result.current.layers).toEqual(initial);
  act(() => result.current.undo());
  expect(result.current.layers[0]).toMatchObject({
    id: "id-1",
    visible: false,
    transform: { scale: 1.7 },
  });
  act(() => result.current.undo());
  expect(result.current.layers[1].id).toBe("id-1");
  act(() => result.current.undo());
  expect(result.current.layers[1].visible).toBe(true);
  act(() => result.current.undo());
  expect(result.current.layers[1].transform?.scale).toBe(1);
  act(() => result.current.select("id-1"));
  act(() => result.current.lock("id-1"));
  act(() => result.current.nudge(10, 0));
  expect(result.current.layers[1].transform?.x).toBe(25);
  act(() => result.current.undo());
  expect(result.current.layers[1].locked).toBe(false);
  expect(result.current.canRedo).toBe(true);
  expect(JSON.stringify(group)).toBe(before);
});

it("cancels previews, ignores no-op clicks and clears redo after a new edit", () => {
  const { result } = renderHook(() => useStudioLayerSession(layerGroup()));
  act(() => {
    result.current.begin();
    result.current.commit();
  });
  expect(result.current.canUndo).toBe(false);
  act(() => {
    result.current.begin();
    result.current.transform("id-1", { x: 9000, y: -9000, scale: 0.3 });
    result.current.cancel();
  });
  expect(result.current.layers[1].transform).toBeUndefined();
  expect(result.current.canUndo).toBe(false);
  act(() => result.current.nudge(1, 10));
  expect(result.current.layers[1].transform).toEqual({ x: 1, y: 10, scale: 1 });
  act(() => result.current.undo());
  act(() => result.current.toggle("id-2"));
  expect(result.current.canRedo).toBe(false);
});

it("shares text, transforms and object-specific guide history and clears only the active guide", () => {
  const { result } = renderHook(() => useStudioLayerSession(layerGroup()));
  const mark = { id: "paint", tool: "brush" as const, color: "#ff7667", width: 8, start: { x: 3, y: 4 }, end: { x: 6, y: 8 }, points: [3, 4, 6, 8], text: "" };
  act(() => result.current.nudge(10, 0));
  act(() => { result.current.begin(); result.current.mark("id-1", "mask", mark); result.current.commit(); });
  act(() => { result.current.begin(); result.current.mark("id-1", "markup", { ...mark, id: "ink", tool: "pen" }); result.current.commit(); });
  act(() => result.current.clearGuide("id-1", "mask"));
  expect(result.current.layers[1].guides?.map(({ mode }) => mode)).toEqual(["markup"]);
  act(() => result.current.undo()); act(() => result.current.undo()); act(() => result.current.undo());
  expect(result.current.layers[1].guides).toBeUndefined(); expect(result.current.layers[1].transform?.x).toBe(10);
  act(() => result.current.undo()); expect(result.current.layers[1].transform).toBeUndefined();
  act(() => result.current.addHeadline(1024, 1024));
  const text = result.current.layers[0];
  act(() => { result.current.begin(); result.current.updateHeadline(text.id, { text: "Set sail" }); result.current.commit(); });
  act(() => result.current.lock(text.id));
  act(() => { result.current.begin(); result.current.updateHeadline(text.id, { text: "Blocked" }); result.current.mark(text.id, "mask", mark); result.current.commit(); });
  expect(result.current.layers[0].headline?.text).toBe("Set sail"); expect(result.current.layers[0].guides).toBeUndefined();
  act(() => result.current.undo()); expect(result.current.layers[0].locked).toBeFalsy();
  act(() => result.current.removeHeadline()); expect(result.current.layers.some((layer) => layer.headline)).toBe(false);
  act(() => result.current.undo()); expect(result.current.layers[0].headline?.text).toBe("Set sail");
});


it("undoes and redoes Brush erasing independently of Mask without discarding either guide", () => {
  const { result } = renderHook(() => useStudioLayerSession(layerGroup()));
  const ink = { id: "ink", tool: "pen" as const, color: "#ff7667", width: 12,
    start: { x: 10, y: 10 }, end: { x: 20, y: 20 }, points: [10, 10, 20, 20], text: "" };
  act(() => { result.current.begin(); result.current.mark("id-1", "mask", { ...ink, id: "mask", tool: "brush" }); result.current.commit(); });
  act(() => { result.current.begin(); result.current.mark("id-1", "markup", ink); result.current.commit(); });
  act(() => { result.current.begin(); result.current.mark("id-1", "markup", { ...ink, id: "erase", tool: "restore" }); result.current.commit(); });
  expect(result.current.layers[1].guides?.map(({ mark }) => mark.tool)).toEqual(["brush", "pen", "restore"]);
  act(() => result.current.undo());
  expect(result.current.layers[1].guides?.map(({ mark }) => mark.tool)).toEqual(["brush", "pen"]);
  act(() => result.current.redo());
  expect(result.current.layers[1].guides?.map(({ mark }) => mark.tool)).toEqual(["brush", "pen", "restore"]);
});
