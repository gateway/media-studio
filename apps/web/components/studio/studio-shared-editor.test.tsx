// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import StudioImageEditorDialog from "./studio-image-editor-dialog";
import { studioEditorPolicy } from "@/lib/studio-editor-policy";
import type { MediaModelSummary } from "@/lib/types";
import type { CanvasProps } from "./studio-layer-editor-canvas";
import type { Mark } from "@/lib/studio-image-editor-marks";

const state = vi.hoisted(() => ({ canvas: vi.fn(), apply: vi.fn(), prompt: vi.fn(), close: vi.fn() }));
vi.mock("./studio-layer-editor-canvas", () => ({ StudioLayerEditorCanvas: (props: CanvasProps) => { state.canvas(props); return <div>Composition</div>; } }));
vi.mock("@/hooks/studio/use-studio-layer-images", () => ({ useStudioLayerImages: () => ({ images: new Map([["attachment:ref", { width: 1024, height: 1024, thumbnail: "/actual.png" }]]), error: "", source: {}, sourceError: "" }) }));
vi.mock("@/lib/studio-layer-export", async (original) => ({ ...(await original<object>()), exportLayerStack: async () => new Blob(["PNG"], { type: "image/png" }) }));
vi.mock("@/hooks/studio/use-studio-layer-guidance", async (original) => {
  const actual = await original<typeof import("@/hooks/studio/use-studio-layer-guidance")>();
  return { ...actual, buildLayerGuidance: async () => null,
    useStudioLayerPreview: () => {
      const [preview, setPreview] = useState<{ clean: string; guide: string } | null>(null);
      return { preview, busy: false, error: "", open: () => setPreview({ clean: "/clean.png", guide: "/guide.png" }), close: () => setPreview(null) };
    } };
});
const models = [
  { key: "nano-banana-3", label: "Nano Banana 3", studio_image_guidance: { mask: [], markup: [] } },
  { key: "gpt-image-2.6", label: "GPT Image 2.6", studio_image_guidance: { mask: ["jpeg"], markup: [] } },
  { key: "plain-image", label: "No mask model" },
  { key: "nano-banana-3-segment", label: "Cutout", studio_image_guidance: { markup: [] } },
].map((model) => ({ generation_kind: "image", image_inputs: { required_max: 14 }, ...model })) as MediaModelSummary[];
const source = { id: "attachment:ref", draftKey: "reference:ref", label: "Boat.png", thumbnail: "/boat.png", original: "/boat-full.png" };
const mark: Mark = { id: "sail", tool: "brush", color: "#ff7667", width: 12, start: { x: 100, y: 100 }, end: { x: 120, y: 120 }, points: [100, 100, 120, 120], text: "" };
function Harness() {
  const [key, setKey] = useState(models[0].key);
  const model = models.find((item) => item.key === key)!;
  return <StudioImageEditorDialog source={source} initial={null} canMask canMarkup suspended={false} stagingFiles={false} references={<p>Supporting references</p>}
    prompt="Keep the top" onPromptChange={state.prompt} onApply={state.apply} onCancel={state.close} models={models} modelKey={key} onModelChange={setKey} policy={studioEditorPolicy(model, "png")} />;
}
const originalWidth = window.innerWidth;
beforeEach(() => { Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth }); });
const current = () => state.canvas.mock.lastCall![0] as CanvasProps;
function draw(mode: "mask" | "markup", id: string) {
  act(() => current().drawing!.onCommit(source.id, mode, { ...mark, id, tool: mode === "mask" ? "brush" : "pen" }));
}
it("opens a flat reference in the shared workspace and keeps inactive guides across model choices", () => {
  render(<Harness />);
  expect(screen.getByRole("dialog").classList.contains("studio-shared-editor")).toBe(true);
  expect(current().layers).toHaveLength(1);
  draw("mask", "mask-draft"); draw("markup", "ink-draft");
  fireEvent.click(screen.getByRole("button", { name: "Brush", exact: true }));
  expect((screen.getByRole("button", { name: "Apply annotations" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.getByText(/Brush marks point to the change/)).toBeTruthy();
  const picker = screen.getByRole("combobox", { name: "Preview model" });
  fireEvent.change(picker, { target: { value: models[1].key } });
  expect((screen.getByRole("button", { name: "Apply annotations" }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Mask", exact: true }));
  fireEvent.change(picker, { target: { value: models[2].key } });
  expect(screen.getByText(/Guidance is paused/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Apply selection" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(picker, { target: { value: models[0].key } });
  expect(current().layers[0].guides?.map(({ mark }) => mark.id)).toEqual(["mask-draft", "ink-draft"]);
  expect(state.apply).not.toHaveBeenCalled();
});
it("keeps the prompt local, shows it in Preview and discards without changing Composer", () => {
  render(<Harness />);
  const prompt = screen.getByRole("textbox", { name: "Edit instructions" });
  fireEvent.change(prompt, { target: { value: "Add teal stripes to the sail" } });
  expect(state.prompt).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Preview edit" }));
  expect(screen.getByRole("dialog", { name: "Edit preview" }).textContent).toContain("Add teal stripes to the sail");
  expect(screen.getByRole("img", { name: "Clean composition" })).toBeTruthy();
  expect(screen.getByRole("img", { name: "Edit mask" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Back to edit" }));
  fireEvent.click(screen.getByRole("button", { name: "Back to Studio" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect((prompt as HTMLInputElement).value).toBe("Add teal stripes to the sail");
  fireEvent.click(screen.getByRole("button", { name: "Back to Studio" }));
  fireEvent.click(screen.getByRole("button", { name: "Discard changes" }));
  expect(state.close).toHaveBeenCalledOnce(); expect(state.prompt).not.toHaveBeenCalled(); expect(state.apply).not.toHaveBeenCalled();
});
it("adds one editable headline and confirms replacement before applying the composition and prompt", async () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Text", exact: true }));
  const wording = screen.getByRole("textbox", { name: "Headline wording" });
  fireEvent.focus(wording); fireEvent.change(wording, { target: { value: "Set sail" } }); fireEvent.blur(wording);
  expect(current().layers[0].headline?.text).toBe("Set sail");
  fireEvent.click(screen.getByRole("button", { name: "Text", exact: true }));
  expect(current().layers.filter((layer) => layer.headline)).toHaveLength(1);
  fireEvent.change(screen.getByRole("textbox", { name: "Edit instructions" }), { target: { value: "Keep the boat" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply selection" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
  expect(state.apply).not.toHaveBeenCalled(); expect(current().layers[0].headline?.text).toBe("Set sail");
  fireEvent.click(screen.getByRole("button", { name: "Apply selection" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply edited reference" }));
  await waitFor(() => expect(state.apply).toHaveBeenCalledWith(null, expect.objectContaining({ name: "Edited image.png", type: "image/png" })));
  expect(state.prompt).toHaveBeenCalledWith("Keep the boat");
});
it("restores independent panel states after Focus and Escape", () => {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: "Expand layers" }));
  fireEvent.click(screen.getByRole("button", { name: "Expand tools" }));
  fireEvent.click(screen.getByRole("button", { name: "Focus", exact: true }));
  expect(screen.getByRole("dialog").getAttribute("data-compact")).toBe("true");
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(screen.getByRole("dialog").hasAttribute("data-compact")).toBe(false);
  expect(screen.getByRole("dialog").hasAttribute("data-slim")).toBe(false);
  expect(state.close).not.toHaveBeenCalled();
});

it.each(["rectangle", "ellipse"] as const)("keeps a rotated Cutout %s draft and explains why Apply is paused until rotation is reset", (tool) => {
  render(<Harness />);
  fireEvent.change(screen.getByRole("combobox", { name: "Preview model" }), { target: { value: "nano-banana-3-segment" } });
  fireEvent.click(screen.getByRole("button", { name: tool === "rectangle" ? "Rectangle" : "Ellipse", exact: true }));
  act(() => current().drawing!.onCommit(source.id, "markup", { ...mark, tool }));
  function rotate(rotation: number) {
    act(() => { const edit = current().editing!; edit.begin(); edit.transform(source.id, { x: 0, y: 0, scale: 1, rotation }); edit.commit(); });
  }
  rotate(15);
  expect((screen.getByRole("button", { name: "Apply annotations" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/Cutout rectangles and ellipses must stay unrotated/)).toBeTruthy();
  expect(current().layers[0].guides![0].mark.tool).toBe(tool);
  expect(state.apply).not.toHaveBeenCalled();
  rotate(0);
  expect((screen.getByRole("button", { name: "Apply annotations" }) as HTMLButtonElement).disabled).toBe(false);
  expect(current().layers[0].guides![0].mark.tool).toBe(tool);
});

it("keeps Apply and Save copy in the header and reserves a separate headline context before the canvas", () => {
  const view = render(<Harness />);
  const header = screen.getByRole("banner");
  expect(header.contains(screen.getByRole("button", { name: "Save copy" }))).toBe(true);
  expect(header.contains(screen.getByRole("button", { name: "Apply selection" }))).toBe(true);
  expect(view.container.querySelector("footer")).toBeNull();
  expect(screen.queryByText(/Apply stages guidance only/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Text", exact: true }));
  const context = screen.getByRole("group", { name: "Headline controls" });
  const workspace = context.parentElement!;
  expect(workspace.firstElementChild).toBe(context);
  expect(context.contains(screen.getByRole("textbox", { name: "Headline wording" }))).toBe(true);
  expect(context.nextElementSibling?.textContent).toBe("Composition");
  expect(screen.getByRole("button", { name: "Apply selection" }).getAttribute("aria-label")).toBe("Apply selection");
});
