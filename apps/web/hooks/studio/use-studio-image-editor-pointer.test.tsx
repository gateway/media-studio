// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import type { PointerEvent } from "react";
import { expect, it, vi } from "vitest";

import { useStudioImageEditorPointer } from "@/hooks/studio/use-studio-image-editor-pointer";

function touchPointer(pointerId: number, clientX: number, clientY: number) {
  const currentTarget = {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture: vi.fn(),
  };
  return {
    pointerId,
    clientX,
    clientY,
    currentTarget,
    pointerType: "touch",
    button: 0,
  } as unknown as PointerEvent<HTMLDivElement>;
}

function renderPointer() {
  const onCommit = vi.fn();
  const onZoom = vi.fn();
  const onPan = vi.fn();
  return {
    onCommit,
    onZoom,
    onPan,
    ...renderHook(() =>
      useStudioImageEditorPointer({
        settings: { tool: "brush", color: "olive", stroke: 32, text: "" },
        size: { width: 200, height: 200 },
        transform: { x: 10, y: 20, scale: 2 },
        hitTest: () => null,
        onSelect: vi.fn(),
        onCommit,
        onZoom,
        onPan,
      }),
    ),
  };
}

it("converts a touch brush stroke from the viewport to original pixels", () => {
  const { result, onCommit } = renderPointer();
  const start = touchPointer(1, 50, 60);
  act(() => {
    result.current.onPointerDown(start);
    result.current.onPointerMove(touchPointer(1, 70, 80));
    result.current.onPointerUp(touchPointer(1, 90, 100));
  });
  expect(start.currentTarget.setPointerCapture).toHaveBeenCalledWith(1);
  expect(onCommit).toHaveBeenCalledWith(
    expect.objectContaining({
      tool: "brush",
      start: { x: 20, y: 20 },
      end: { x: 40, y: 40 },
    }),
  );
});

it("cancels the mark when a second touch turns a stroke into a pinch and pan", () => {
  const { result, onCommit, onZoom, onPan } = renderPointer();
  act(() => {
    result.current.onPointerDown(touchPointer(1, 50, 60));
    result.current.onPointerDown(touchPointer(2, 90, 60));
    result.current.onPointerMove(touchPointer(2, 110, 60));
    result.current.onPointerUp(touchPointer(2, 110, 60));
    result.current.onPointerUp(touchPointer(1, 50, 60));
  });
  expect(onZoom).toHaveBeenCalledWith(1.5, { x: 70, y: 60 });
  expect(onPan).toHaveBeenCalledWith({ x: 10, y: 0 });
  expect(onCommit).not.toHaveBeenCalled();
  expect(result.current.draft).toBeNull();
});

it("cancels an unfinished stroke so a later pointer release cannot commit it", () => {
  const { result, onCommit } = renderPointer();
  act(() => result.current.onPointerDown(touchPointer(1, 50, 60)));
  act(() => { result.current.cancel(); });
  act(() => result.current.onPointerUp(touchPointer(1, 90, 100)));
  expect(result.current.draft).toBeNull(); expect(onCommit).not.toHaveBeenCalled();
});
