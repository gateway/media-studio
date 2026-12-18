// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { useStudioLayerSession } from "@/hooks/studio/use-studio-layer-session";
import { createLayerStack, readLayerPixels } from "@/lib/studio-layer-stack";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import { StudioLayerEditorCanvas } from "./studio-layer-editor-canvas";

const state = vi.hoisted(() => ({
  size: { width: 800, height: 600 },
  draws: vi.fn(),
  stage: vi.fn(),
  zoom: vi.fn(),
  pan: vi.fn(),
  fit: vi.fn(),
}));
vi.mock("react-konva/lib/ReactKonvaCore", () => ({
  Stage: (props: { children: ReactNode; width: number; height: number }) => {
    state.stage(props);
    return <div>{props.children}</div>;
  },
  Layer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Group: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Image: (props: unknown) => {
    state.draws(props);
    return null;
  },
}));
vi.mock("@/hooks/studio/use-studio-image-editor-view", async (original) => {
  const actual =
    await original<
      typeof import("@/hooks/studio/use-studio-image-editor-view")
    >();
  return {
    ...actual,
    useStudioImageEditorView: () => ({
      size: state.size,
      zoom: state.zoom,
      pan: state.pan,
      fit: state.fit,
      viewport: { current: null },
      view: { x: 0, y: 0, zoom: 1 },
    }),
  };
});
afterEach(() => {
  cleanup();
  state.size = { width: 800, height: 600 };
  state.draws.mockClear();
  state.stage.mockClear();
  state.zoom.mockClear();
  state.pan.mockClear();
  state.fit.mockClear();
  vi.unstubAllGlobals();
});
function setup() {
  const layers = createLayerStack(layerGroup());
  const images = new Map(
    layers.map((layer) => [
      layer.id,
      {
        ...readLayerPixels(
          new Uint8ClampedArray([
            0,
            0,
            0,
            layer.ordinal === 2 ? 0 : 255,
            0,
            0,
            0,
            255,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
          ]),
          2,
          2,
        ),
        image: { src: `full-${layer.id}` } as HTMLImageElement,
        thumbnail: "thumbnail",
      },
    ]),
  );
  const select = vi.fn();
  const props = {
    layers,
    images,
    selected: "id-1",
    original: false,
    source: null,
    error: "",
    onSelect: select,
  };
  return { props, select };
}

it("paints full canvases back to front with a square stage and native subject bounds, refitting without changing coordinates", () => {
  const { props } = setup();
  const view = render(<StudioLayerEditorCanvas {...props} />);
  expect(state.stage.mock.lastCall?.[0]).toMatchObject({
    width: 600,
    height: 600,
  });
  expect(state.draws.mock.calls.map(([draw]) => draw.image.src)).toEqual([
    "full-id-0",
    "full-id-1",
    "full-id-2",
  ]);
  expect(
    state.draws.mock.calls.every(
      ([draw]) =>
        draw.width === 2 && draw.height === 2 && draw.crop === undefined,
    ),
  ).toBe(true);
  const bounds = view.container.querySelector<HTMLElement>(
    ".studio-layer-bounds",
  )!;
  expect(bounds.style.width).toBe("600px");
  expect(bounds.style.height).toBe("300px");
  state.size = { width: 300, height: 420 };
  view.rerender(<StudioLayerEditorCanvas {...props} />);
  expect(state.stage.mock.lastCall?.[0]).toMatchObject({
    width: 300,
    height: 300,
  });
  expect(props.layers.map((layer) => layer.ordinal)).toEqual([2, 1, 0]);
  expect(props.images.get("id-1")!.bounds).toEqual({
    x: 0,
    y: 0,
    width: 2,
    height: 1,
  });
});

it("uses alpha at native coordinates, skips hidden layers and ignores selection in Original view", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  const { props, select } = setup();
  const view = render(<StudioLayerEditorCanvas {...props} />);
  // Fitted board starts at x=100, with each native pixel spanning 300 display pixels.
  fireEvent.pointerDown(screen.getByTestId("studio-layer-canvas"), {
    clientX: 250,
    clientY: 150,
  });
  expect(select).toHaveBeenLastCalledWith("id-1");
  fireEvent.pointerDown(screen.getByTestId("studio-layer-canvas"), {
    clientX: 550,
    clientY: 150,
  });
  expect(select).toHaveBeenLastCalledWith("id-2");
  state.draws.mockClear();
  view.rerender(
    <StudioLayerEditorCanvas
      {...props}
      layers={props.layers.map((layer) => ({
        ...layer,
        visible: layer.id !== "id-2",
      }))}
    />,
  );
  expect(state.draws.mock.calls.map(([draw]) => draw.image.src)).toEqual([
    "full-id-0",
    "full-id-1",
  ]);
  fireEvent.pointerDown(screen.getByTestId("studio-layer-canvas"), {
    clientX: 550,
    clientY: 150,
  });
  expect(select).toHaveBeenLastCalledWith("id-1");
  state.draws.mockClear();
  select.mockClear();
  const source = {
    src: "original-source",
    naturalWidth: 4,
    naturalHeight: 2,
  } as HTMLImageElement;
  view.rerender(
    <StudioLayerEditorCanvas {...props} original source={source} />,
  );
  expect(state.draws.mock.calls.map(([draw]) => draw.image.src)).toEqual([
    "original-source",
  ]);
  expect(state.stage.mock.lastCall?.[0]).toMatchObject({
    width: 800,
    height: 400,
  });
  fireEvent.pointerDown(screen.getByTestId("studio-layer-canvas"), {
    clientX: 550,
    clientY: 150,
  });
  expect(select).not.toHaveBeenCalled();
  expect(view.container.querySelector(".studio-layer-bounds")).toBeNull();
});

it.each([50, 125])(
  "moves and scales through the real session at display scale %s, commits once, and restores canceled gestures",
  (displayScale) => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    state.size = { width: 12 * displayScale, height: 8 * displayScale };
    const group = layerGroup();
    const layers = createLayerStack(group);
    const images = new Map(
      layers.map((layer) => {
        const data = gesturePixels(layer.ordinal);
        return [
          layer.id,
          {
            ...readLayerPixels(data, 12, 8),
            image: { src: layer.id } as HTMLImageElement,
            thumbnail: "",
          },
        ] as const;
      }),
    );
    let session: ReturnType<typeof useStudioLayerSession>;
    function Harness() {
      session = useStudioLayerSession(group);
      return (
        <StudioLayerEditorCanvas
          layers={session.layers}
          images={images}
          selected={session.selected}
          original={session.original}
          source={null}
          error=""
          onSelect={session.select}
          editing={session}
        />
      );
    }
    const mounted = render(<Harness />);
    const canvas = screen.getByTestId("studio-layer-canvas");
    const down = (x: number, y: number, target: Element = canvas) =>
      fireEvent.pointerDown(target, {
        clientX: x * displayScale,
        clientY: y * displayScale,
        button: 0,
      });
    const move = (x: number, y: number) =>
      fireEvent.pointerMove(canvas, {
        clientX: x * displayScale,
        clientY: y * displayScale,
      });
    const up = (x: number, y: number) =>
      fireEvent.pointerUp(canvas, {
        clientX: x * displayScale,
        clientY: y * displayScale,
      });
    down(3, 3);
    move(5, 4);
    move(7, 5);
    up(7, 5);
    expect(session!.layers[1].transform).toEqual({ x: 4, y: 2, scale: 1 });
    expect(
      mounted.container.querySelectorAll(".studio-layer-corner"),
    ).toHaveLength(4);
    const corner = mounted.container.querySelector(
      '[data-layer-corner="bottom-right"]',
    )!;
    down(10, 6, corner);
    move(12, 7);
    up(12, 7);
    expect(session!.layers[1].transform).toEqual({ x: 4, y: 2, scale: 2 });
    act(() => session!.undo());
    expect(session!.layers[1].transform?.scale).toBe(1);
    down(7, 5);
    move(8, 6);
    fireEvent.pointerCancel(canvas);
    expect(session!.layers[1].transform).toEqual({ x: 4, y: 2, scale: 1 });
    down(7, 5);
    move(8, 6);
    fireEvent.lostPointerCapture(canvas);
    expect(session!.layers[1].transform?.x).toBe(4);
    down(7, 5);
    move(8, 6);
    fireEvent.keyDown(canvas, { key: "Escape" });
    expect(session!.layers[1].transform?.x).toBe(4);
    act(() => session!.undo());
    expect(session!.layers[1].transform).toBeUndefined();
    expect(session!.canUndo).toBe(false);
    down(3, 3);
    fireEvent.pointerMove(canvas, {
      clientX: 3 * displayScale + 2,
      clientY: 3 * displayScale,
    });
    fireEvent.pointerUp(canvas, {
      clientX: 3 * displayScale + 2,
      clientY: 3 * displayScale,
    });
    expect(session!.canUndo).toBe(false);
  },
);

function gesturePixels(ordinal: number) {
  const data = new Uint8ClampedArray(12 * 8 * 4);
  if (ordinal === 0)
    for (let index = 3; index < data.length; index += 4) data[index] = 255;
  if (ordinal === 1)
    for (let y = 2; y < 4; y++)
      for (let x = 2; x < 6; x++) data[(y * 12 + x) * 4 + 3] = 255;
  return data;
}

it("zooms and pans the view without editing layer pixels, and can refit the canvas", () => {
  const { props } = setup();
  render(<StudioLayerEditorCanvas {...props} />);
  const canvas = screen.getByTestId("studio-layer-canvas");
  fireEvent.wheel(canvas, {
    deltaY: -30,
    ctrlKey: true,
    clientX: 250,
    clientY: 150,
  });
  expect(state.zoom).toHaveBeenCalledWith(Math.exp(0.1), { x: 250, y: 150 });
  fireEvent.wheel(canvas, { deltaX: 10, deltaY: 20, shiftKey: true });
  expect(state.pan).toHaveBeenCalledWith({ x: -10, y: -20 });
  fireEvent.doubleClick(canvas);
  expect(state.fit).toHaveBeenCalledOnce();
  expect(props.layers.every((layer) => !layer.transform)).toBe(true);
});

it.each(["undo", "redo"] as const)(
  "ignores continued pointer movement and release after %s cancels a live drag",
  (action) => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    HTMLElement.prototype.setPointerCapture = vi.fn();
    const { props } = setup();
    let session: ReturnType<typeof useStudioLayerSession>;
    function Harness() {
      session = useStudioLayerSession(layerGroup());
      return (
        <StudioLayerEditorCanvas
          {...props}
          layers={session.layers}
          selected={session.selected}
          onSelect={session.select}
          editing={session}
        />
      );
    }
    render(<Harness />);
    const canvas = screen.getByTestId("studio-layer-canvas");
    if (action === "redo") {
      act(() => session!.nudge(3, 0));
      act(() => session!.undo());
    }
    fireEvent.pointerDown(canvas, { clientX: 250, clientY: 150, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 3250, clientY: 150 });
    expect(session!.layers[1].transform?.x).toBe(10);
    act(() => session![action]());
    const restored = session!.layers;
    fireEvent.pointerMove(canvas, { clientX: 6250, clientY: 150 });
    fireEvent.pointerUp(canvas, { clientX: 6250, clientY: 150 });
    expect(session!.layers).toBe(restored);
    expect(session!.layers[1].transform?.x).toBe(
      action === "redo" ? 3 : undefined,
    );
    if (action === "redo") act(() => session!.undo());
    expect(session!.canUndo).toBe(false);
    // Cancellation also releases the stale drag so the next gesture works normally.
    fireEvent.pointerDown(canvas, { clientX: 250, clientY: 150, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 550, clientY: 150 });
    fireEvent.pointerUp(canvas, { clientX: 550, clientY: 150 });
    expect(session!.layers[1].transform?.x).toBe(1);
    act(() => session!.undo());
    expect(session!.layers[1].transform).toBeUndefined();
    expect(session!.canUndo).toBe(false);
  },
);

it("rotates outside a corner, snaps with Shift and undoes the pointer gesture", () => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  const { props } = setup();
  let session: ReturnType<typeof useStudioLayerSession>;
  function Harness() {
    session = useStudioLayerSession(layerGroup());
    return <StudioLayerEditorCanvas {...props} layers={session.layers} selected={session.selected} onSelect={session.select} editing={session} />;
  }
  const view = render(<Harness />);
  const canvas = screen.getByTestId("studio-layer-canvas");
  const handle = view.container.querySelector('[data-layer-rotate="top-right"]')!;
  fireEvent.pointerDown(handle, { clientX: 700, clientY: 0, button: 0 });
  fireEvent.pointerMove(canvas, { clientX: 735, clientY: 150, shiftKey: true });
  fireEvent.pointerUp(canvas, { clientX: 735, clientY: 150, shiftKey: true });
  expect(session!.layers[1].transform?.rotation).toBe(30);
  act(() => session!.undo()); expect(session!.layers[1].transform).toBeUndefined();
});
