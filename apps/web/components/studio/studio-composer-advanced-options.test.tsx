// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { composerAdvancedVisibleCount, StudioComposerAdvancedOptions } from "./studio-composer-advanced-options";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const base = { heights: [41, 41, 41], columns: 1, gap: 8, summaryHeight: 28,
  promptHeight: 589, groupHeight: 28, overflow: 0 };

it("promotes only fields fitting the prompt allocation, with responsive row packing", () => {
  expect(composerAdvancedVisibleCount(base)).toBe(1);
  expect(composerAdvancedVisibleCount({ ...base, columns: 2 })).toBe(3);
  expect(composerAdvancedVisibleCount({ ...base, promptHeight: 200 })).toBe(0);
});

it("keeps the same capacity after promotion and accounts for rail overflow", () => {
  expect(composerAdvancedVisibleCount({ ...base, promptHeight: 540, groupHeight: 77 })).toBe(1);
  expect(composerAdvancedVisibleCount({ ...base, overflow: 450 })).toBe(0);
});

it("removes the disclosure row when every field fits and measures unequal rows", () => {
  expect(composerAdvancedVisibleCount({ ...base, heights: [70, 41], promptHeight: 800 })).toBe(2);
  expect(composerAdvancedVisibleCount({ ...base, heights: [70, 41], promptHeight: 400 })).toBe(0);
});

function layoutHarness() {
  let baseline = 589;
  let columns = 1;
  const queue = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  vi.stubGlobal("innerWidth", 1565);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { queue.set(++nextId, callback); return nextId; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => queue.delete(id));
  const observers: ResizeObserverCallback[] = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: ResizeObserverCallback) { observers.push(callback); }
    observe() { /* Test delivers size changes explicitly. */ }
    disconnect() { /* No native observer in jsdom. */ }
  });
  const nativeStyle = window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
    if (element.classList.contains("studio-composer-advanced-options")) {
      return { gridTemplateColumns: "subgrid [] []", rowGap: "8px" } as CSSStyleDeclaration;
    }
    if (element.classList.contains("studio-composer-controls-bar")) {
      return { gridTemplateColumns: Array.from({ length: columns }, () => "180px").join(" ") } as CSSStyleDeclaration;
    }
    return nativeStyle(element);
  });
  function groupHeight() {
    const group = document.querySelector(".studio-composer-advanced-options");
    const count = group?.querySelectorAll('.studio-composer-advanced-field[data-hidden="false"]').length ?? 0;
    const summary = group?.querySelector('.studio-composer-advanced-summary[data-hidden="false"]') ? 28 : 0;
    const rows = Math.ceil(count / columns);
    return rows * 41 + Math.max(0, rows - 1) * 8 + summary + (rows && summary ? 8 : 0);
  }
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    let height = 0;
    if (this.classList.contains("studio-composer-advanced-field")) height = 41;
    if (this.classList.contains("studio-composer-advanced-summary")) height = 28;
    if (this.classList.contains("studio-composer-advanced-options")) height = groupHeight();
    if (this.classList.contains("studio-prompt-textarea")) height = baseline - groupHeight() + 28;
    return { x: 0, y: 0, top: 0, left: 0, right: 180, bottom: 1000, width: 180, height, toJSON: () => ({}) };
  });
  function flush() {
    act(() => {
      const callbacks = [...queue.values()];
      queue.clear();
      callbacks.forEach((callback) => callback(0));
    });
  }
  function resize(height: number, tracks = 1) {
    baseline = height; columns = tracks;
    fireEvent.resize(window);
    flush();
  }
  function notify() {
    act(() => observers.forEach((callback) => callback([], {} as ResizeObserver)));
    flush();
  }
  return { flush, resize, notify, pending: () => queue.size };
}

const fields = ["Quality", "Complexity", "Moderation"].map((label) =>
  <label key={label}>{label}<input aria-label={label} defaultValue="original" /></label>);

function Fixture({ openPicker = null }: { openPicker?: string | null }) {
  return <div className="studio-create-stage-immersive"><div>
    <div className="studio-composer-rail"><div className="studio-composer-content">
      <textarea className="studio-prompt-textarea" aria-label="Prompt" defaultValue="User prompt" />
      <div className="studio-composer-controls-bar">
        <StudioComposerAdvancedOptions fields={fields} openPicker={openPicker} />
      </div>
    </div></div>
  </div></div>;
}

it("adapts height and columns without duplicate controls, remounts or feedback", () => {
  const layout = layoutHarness();
  render(<Fixture />); layout.flush();
  const quality = screen.getByRole<HTMLInputElement>("textbox", { name: "Quality" });
  fireEvent.change(quality, { target: { value: "saved draft" } });
  expect(screen.queryByRole("textbox", { name: "Complexity" })).toBeNull();
  layout.notify(); layout.notify();
  expect(layout.pending()).toBe(0);
  layout.resize(1000);
  expect(screen.queryByRole("button", { name: "Advanced settings" })).toBeNull();
  expect(screen.getByRole("textbox", { name: "Quality" })).toBe(quality);
  expect(quality.value).toBe("saved draft");
  expect(screen.getAllByLabelText("Quality")).toHaveLength(1);
  layout.resize(200);
  expect(screen.queryByRole("textbox", { name: "Quality" })).toBeNull();
  const disclosure = screen.getByRole("button", { name: "Advanced settings" });
  fireEvent.click(disclosure);
  expect(screen.getByRole("textbox", { name: "Quality" })).toBe(quality);
  expect(disclosure.nextElementSibling?.contains(quality)).toBe(true);
  expect(quality.value).toBe("saved draft");
  layout.resize(400, 2);
  expect(screen.getByRole("textbox", { name: "Moderation" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Advanced settings" }));
  layout.flush();
  expect(screen.getByRole("textbox", { name: "Complexity" })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Moderation" })).toBeNull();
});

it("keeps focused fields and open pickers stable until the interaction finishes", () => {
  const layout = layoutHarness();
  const view = render(<Fixture />); layout.flush();
  const quality = screen.getByRole<HTMLInputElement>("textbox", { name: "Quality" });
  act(() => quality.focus());
  layout.resize(200);
  expect(document.activeElement).toBe(quality);
  expect(quality.closest('[data-hidden="true"]')).toBeNull();
  act(() => quality.blur()); layout.flush();
  expect(screen.queryByRole("textbox", { name: "Quality" })).toBeNull();
  layout.resize(589);
  view.rerender(<Fixture openPicker="quality" />); layout.flush();
  layout.resize(200);
  expect(screen.getByRole("textbox", { name: "Quality" })).toBe(quality);
  view.rerender(<Fixture />); layout.flush();
  expect(screen.queryByRole("textbox", { name: "Quality" })).toBeNull();
});

it("keeps mobile options in the existing disclosure and preserves the prompt", () => {
  const layout = layoutHarness();
  render(<Fixture />); layout.flush();
  vi.stubGlobal("innerWidth", 390); layout.resize(1000);
  expect(screen.queryByRole("textbox", { name: "Quality" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Advanced settings" }));
  expect(screen.getByRole("textbox", { name: "Moderation" })).toBeTruthy();
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Prompt" }).value).toBe("User prompt");
});
