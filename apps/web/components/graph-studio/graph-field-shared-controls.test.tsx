// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, expectTypeOf, it, vi } from "vitest";
import { GraphNodeFieldControl } from "./graph-node-field";
import { GraphMarkdownNoteField } from "./graph-markdown-note";
import type { GraphNodeDefinition, GraphNodeData } from "./types";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const base: GraphNodeDefinition = { type: "memory", title: "Memory", category: "Memory", source: {}, execution: {}, limits: {}, ui: {}, ports: { inputs: [], outputs: [] }, fields: [] };

it("keeps Graph callback requiredness and field types", () => {
  type Props = ComponentProps<typeof GraphNodeFieldControl>;
  expectTypeOf<Props["onFieldChange"]>().toEqualTypeOf<GraphNodeData["onFieldChange"]>();
  expectTypeOf<Props["onSetFields"]>().toEqualTypeOf<GraphNodeData["onSetFields"] | undefined>();
  expectTypeOf<Props["field"]>().toEqualTypeOf<GraphNodeData["definition"]["fields"][number]>();
  expectTypeOf<Props["disabled"]>().toEqualTypeOf<boolean | undefined>();
});

it.each([false, true])("preserves picker trigger semantics and disabled=%s for generic and lazy pickers", (disabled) => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("No external access")));
  const field = { id: "preset_id", label: "Preset", type: "preset_picker", options: Array.from({ length: 31 }, (_, i) => ({ value: String(i), label: `Preset ${i}` })) };
  for (const lazy of [false, true]) {
    const definition = { ...base, source: { lazy_catalog: lazy }, fields: [field] };
    const { unmount } = render(<GraphNodeFieldControl nodeId="n" definition={definition} nodeFields={{}} field={field} value="" disabled={disabled} onFieldChange={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: lazy ? "Select presetSearch presets" : "Select preset32 options" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("listbox");
    expect(trigger.closest(".nodrag")).toBeTruthy();
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    fireEvent(trigger, click);
    expect(trigger.getAttribute("aria-expanded")).toBe(String(!disabled));
    expect(click.defaultPrevented).toBe(!disabled);
    unmount();
  }
});

it("retains markdown editing selection across controlled updates without emitting extra changes", () => {
  const change = vi.fn();
  const { rerender } = render(<GraphMarkdownNoteField value="" className="note" onChange={change} />);
  const textarea = screen.getByRole("textbox", { name: "Note" }) as HTMLTextAreaElement;
  textarea.focus();
  fireEvent.change(textarea, { target: { value: "abcdef", selectionStart: 2, selectionEnd: 5 } });
  rerender(<GraphMarkdownNoteField value="abcdef" className="note" onChange={change} />);
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([2, 5]);
  rerender(<GraphMarkdownNoteField value="a" className="note" onChange={change} />);
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([1, 1]);
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.blur(textarea);
  const preview = screen.getByRole("textbox", { name: "Note" });
  expect(preview.getAttribute("aria-readonly")).toBe("true");
  expect(preview.tagName).toBe("DIV");
  fireEvent.click(preview);
  expect(screen.getByRole("textbox", { name: "Note" }).tagName).toBe("TEXTAREA");
});
