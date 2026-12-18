// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useStudioSharedEditor } from "./use-studio-shared-editor";
const originalWidth = window.innerWidth;
afterEach(() => { cleanup(); Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth }); });
it.each([[320, true], [390, true], [859, true], [860, false], [1024, false], [1440, false]] as const)("starts width %s with compact layers %s and the compact tool rail", (width, compact) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  const { result } = renderHook(() => useStudioSharedEditor());
  expect(result.current.compact).toBe(compact);
  expect(result.current.slim).toBe(true);
});
it("restores the expanded desktop layers after Focus even if the Focus panel was changed", () => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 1024 });
  const { result } = renderHook(() => useStudioSharedEditor());
  act(() => result.current.setSlim(false));
  act(() => result.current.toggleFocus());
  expect(result.current.compact).toBe(true);
  act(() => result.current.setCompact(false));
  act(() => result.current.toggleFocus());
  expect(result.current.compact).toBe(false);
  expect(result.current.slim).toBe(false);
});
