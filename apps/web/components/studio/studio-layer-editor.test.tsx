// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import StudioLayerEditor from "./studio-layer-editor";

const canvas = vi.hoisted(() => vi.fn());
vi.mock("./studio-layer-editor-canvas", () => ({
  StudioLayerEditorCanvas: (props: { original: boolean }) => {
    canvas(props);
    return (
      <div data-testid="composition">
        {props.original ? "Source pixels" : "Stack pixels"}
      </div>
    );
  },
}));
vi.mock("@/hooks/studio/use-studio-layer-images", () => ({
  useStudioLayerImages: () => ({
    images: new Map(
      Array.from({ length: 6 }, (_, index) => [
        `id-${index}`,
        { width: 1536, height: 1024, thumbnail: `data:thumbnail-${index}` },
      ]),
    ),
    error: "",
    source: {},
    sourceError: "",
  }),
}));
const originalWidth = window.innerWidth;
let frame: FrameRequestCallback | undefined;
beforeEach(() => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "PointerEvent",
    class extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, options: PointerEventInit) {
        super(type, options);
        this.pointerId = options.pointerId ?? 1;
        this.pointerType = options.pointerType ?? "mouse";
      }
    },
  );
  HTMLElement.prototype.setPointerCapture = vi.fn();
});
afterEach(() => {
  cleanup();
  canvas.mockClear();
  vi.unstubAllGlobals();
  frame = undefined;
  Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
});
function open(count = 3) {
  const close = vi.fn();
  const group = layerGroup(count);
  render(
    <StudioLayerEditor group={group} sourceUrl="/source.png" onClose={close} />,
  );
  const stack = screen.getByRole("list", { name: "Layers, front to back" });
  const rows = () => within(stack).getAllByRole("listitem");
  return { close, group, stack, rows };
}

it("opens compact with actual thumbnails and eyes, retains hidden selection/order across expand, collapse and original comparison", () => {
  const { rows, group } = open();
  const dialog = screen.getByRole("dialog", { name: "Edit image" });
  expect(dialog.classList.contains("studio-image-editor")).toBe(true);
  expect(dialog.closest(".studio-layer-editor-backdrop")?.parentElement).toBe(
    document.body,
  );
  expect(dialog.getAttribute("data-compact")).toBe("true");
  expect(screen.getByText("Original image preserved")).toBeTruthy();
  expect(rows().map((row) => row.getAttribute("data-layer-id"))).toEqual([
    "id-2",
    "id-1",
    "id-0",
  ]);
  expect(
    rows().map((row) => row.querySelector("img")?.getAttribute("src")),
  ).toEqual(["data:thumbnail-2", "data:thumbnail-1", "data:thumbnail-0"]);
  fireEvent.click(screen.getByRole("button", { name: "Mug", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Hide Mug" }));
  expect(
    screen
      .getByRole("button", { name: "Mug", exact: true })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Expand layers" }));
  expect(
    screen
      .getByRole("button", { name: "Collapse layers" })
      .getAttribute("aria-expanded"),
  ).toBe("true");
  fireEvent.click(
    screen.getByRole("button", { name: "Original", exact: true }),
  );
  expect(screen.getByTestId("composition").textContent).toBe("Source pixels");
  fireEvent.click(screen.getByRole("button", { name: "Collapse layers" }));
  fireEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
  expect(screen.getByRole("button", { name: "Show Mug" })).toBeTruthy();
  expect(rows()[1].getAttribute("data-selected")).toBe("true");
  expect(canvas.mock.lastCall?.[0].layers[1]).toMatchObject({
    id: "id-1",
    visible: false,
  });
  fireEvent.click(screen.getByRole("button", { name: "Show Mug" }));
  expect(rows()[1].getAttribute("data-hidden")).toBeNull();
  expect(group.slots.map((slot) => slot.ordinal)).toEqual([0, 1, 2]);
  expect(within(screen.getByRole("group", { name: "Canvas view" })).getAllByRole("button")).toHaveLength(3);
  expect(screen.getByRole("button", { name: "Save copy" })).toBeTruthy();
});

it("reorders six rows using keyboard and buttons, announces position and keeps focus on the moved object", () => {
  const { rows } = open(6);
  const mug = screen.getByRole("button", { name: "Mug", exact: true });
  mug.focus();
  fireEvent.click(mug);
  fireEvent.keyDown(mug, { key: "ArrowUp", altKey: true });
  expect(rows().map((row) => row.getAttribute("data-layer-id"))).toEqual([
    "id-5",
    "id-4",
    "id-3",
    "id-1",
    "id-2",
    "id-0",
  ]);
  expect(document.activeElement).toBe(mug);
  expect(screen.getByRole("status", { name: "Layer order" }).textContent).toContain(
    "Mug, position 4 of 6",
  );
  fireEvent.click(screen.getByRole("button", { name: "Move layer backward" }));
  expect(rows()[4].getAttribute("data-layer-id")).toBe("id-1");
  fireEvent.click(
    screen.getByRole("button", { name: "Background", exact: true }),
  );
  expect(
    (
      screen.getByRole("button", {
        name: "Move layer backward",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.keyDown(
    screen.getByRole("button", { name: "Background", exact: true }),
    { key: "ArrowLeft", altKey: true },
  );
  expect(rows()[4].getAttribute("data-layer-id")).toBe("id-0");
});

it("drags rows both ways with insertion feedback and edge scrolling, and cancels without changing order", () => {
  const { stack, rows, close } = open();
  const rect = (top: number, height: number) => ({
    top,
    bottom: top + height,
    left: 0,
    right: 90,
    width: 90,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
  stack.style.flexDirection = "column";
  stack.getBoundingClientRect = () => rect(0, 180);
  function measure() {
    rows().forEach((row, index) => {
      row.getBoundingClientRect = () => rect(index * 60, 60);
    });
  }
  function drag(name: string, start: number, end: number, cancel = false) {
    measure();
    const pick = screen.getByRole("button", { name, exact: true });
    fireEvent.pointerDown(pick, {
      pointerId: 4,
      pointerType: "touch",
      button: 0,
      clientX: 40,
      clientY: start,
    });
    fireEvent.pointerMove(pick, { pointerId: 4, clientX: 40, clientY: end });
    act(() => frame?.(0));
    expect(stack.querySelector("[data-insertion]")).toBeTruthy();
    if (cancel) fireEvent.keyDown(pick, { key: "Escape" });
    else fireEvent.pointerUp(pick, { pointerId: 4, clientX: 40, clientY: end });
  }
  drag("Ball", 30, 175);
  expect(rows().map((row) => row.getAttribute("data-layer-id"))).toEqual([
    "id-1",
    "id-0",
    "id-2",
  ]);
  expect(stack.scrollTop).toBeGreaterThan(0);
  drag("Ball", 150, 10);
  expect(rows()[0].getAttribute("data-layer-id")).toBe("id-2");
  drag("Ball", 30, 175, true);
  expect(rows()[0].getAttribute("data-layer-id")).toBe("id-2");
  expect(stack.querySelector("[data-insertion]")).toBeNull();
  expect(close).not.toHaveBeenCalled();
});

it("contains focus, closes with Escape, and restores the opening control", () => {
  const trigger = document.createElement("button");
  document.body.append(trigger);
  trigger.focus();
  const { close } = open();
  expect(document.activeElement).toBe(screen.getByRole("dialog"));
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Preview edit" }),
  );
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(close).toHaveBeenCalledOnce();
  cleanup();
  expect(document.activeElement).toBe(trigger);
  trigger.remove();
});

it("keeps a long layer name accessible and reveals its full text on hover and keyboard focus outside the scrolling rail", () => {
  const group = layerGroup();
  const label =
    "A red ceramic mug with a long description that would otherwise stretch the layer row";
  group.slots[1].label = label;
  render(
    <StudioLayerEditor
      group={group}
      sourceUrl="/source.png"
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Expand layers" }));
  const pick = screen.getByRole("button", { name: label, exact: true });
  expect(pick.querySelector(".studio-layer-name")?.textContent).toBe("Mug");
  fireEvent.mouseEnter(pick);
  expect(
    document.querySelector(".studio-layer-name-tooltip .control-tooltip")
      ?.textContent,
  ).toBe(label);
  expect(
    document.querySelector(".studio-layer-name-tooltip")?.parentElement,
  ).toBe(document.body);
  fireEvent.mouseLeave(pick);
  expect(document.querySelector(".studio-layer-name-tooltip")).toBeNull();
  fireEvent.focus(pick);
  expect(
    document.querySelector(".studio-layer-name-tooltip .control-tooltip")
      ?.textContent,
  ).toBe(label);
  fireEvent.blur(pick);
  expect(document.querySelector(".studio-layer-name-tooltip")).toBeNull();
});

it("nudges by output pixels, locks position and cancels a scale gesture without adding undo entries", () => {
  open();
  const dialog = screen.getByRole("dialog");
  const current = () => canvas.mock.lastCall![0];
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  fireEvent.keyDown(dialog, { key: "ArrowDown", shiftKey: true });
  expect(current().layers[1].transform).toEqual({ x: 1, y: 10, scale: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Expand layers" }));
  fireEvent.click(screen.getByRole("button", { name: "Lock position" }));
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(current().layers[1].transform.x).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Unlock position" }));
  const scale = screen.getByRole("slider", { name: "Layer scale" });
  fireEvent.pointerDown(scale);
  fireEvent.change(scale, { target: { value: "150" } });
  fireEvent.change(scale, { target: { value: "175" } });
  fireEvent.pointerCancel(scale);
  expect(current().layers[1].transform.scale).toBe(1);
  fireEvent.pointerDown(scale);
  fireEvent.change(scale, { target: { value: "150" } });
  fireEvent.change(scale, { target: { value: "175" } });
  fireEvent.pointerUp(scale);
  fireEvent.click(screen.getByRole("button", { name: "Undo", exact: true }));
  expect(current().layers[1].transform.scale).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Redo", exact: true }));
  expect(current().layers[1].transform.scale).toBe(1.75);
  fireEvent.click(
    screen.getByRole("button", { name: "Background", exact: true }),
  );
  expect((screen.getByRole("slider", { name: "Layer scale" }) as HTMLInputElement).disabled).toBe(true);
});
