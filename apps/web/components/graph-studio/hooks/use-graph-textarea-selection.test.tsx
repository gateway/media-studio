// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useGraphTextareaSelection } from "./use-graph-textarea-selection";

afterEach(() => { cleanup(); document.body.replaceChildren(); vi.restoreAllMocks(); });

it("restores the selected range and clamps both endpoints when text shrinks", () => {
  const textarea = document.createElement("textarea");
  document.body.append(textarea);
  textarea.value = "abcdefgh";
  textarea.focus();
  const textareaRef = { current: textarea };
  const selectionRef = { current: { start: 4, end: 7 } };
  const { rerender } = renderHook(({ value }) => useGraphTextareaSelection(value, textareaRef, selectionRef), { initialProps: { value: textarea.value } });
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([4, 7]);
  textarea.value = "abc";
  rerender({ value: textarea.value });
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([3, 3]);
  expect(document.activeElement).toBe(textarea);
});

it("does not write selection or steal focus for missing refs or a different active element", () => {
  const textarea = document.createElement("textarea");
  const other = document.createElement("input");
  document.body.append(textarea, other);
  textarea.value = "abc";
  other.focus();
  const write = vi.spyOn(textarea, "setSelectionRange");
  const { rerender } = renderHook(({ target, selection }) => useGraphTextareaSelection("abc", { current: target }, { current: selection }), {
    initialProps: { target: textarea as HTMLTextAreaElement | null, selection: { start: 1, end: 2 } as { start: number; end: number } | null },
  });
  expect(write).not.toHaveBeenCalled();
  textarea.focus();
  rerender({ target: textarea, selection: null });
  rerender({ target: null, selection: { start: 1, end: 2 } });
  expect(write).not.toHaveBeenCalled();
});
