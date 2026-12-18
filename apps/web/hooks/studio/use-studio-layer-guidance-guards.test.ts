// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStudioLayerExport } from "./use-studio-layer-export";
import { useStudioLayerReferenceApply, type SharedEditorReference } from "./use-studio-layer-reference-apply";
import { buildLayerGuidance } from "./use-studio-layer-guidance";
import { worldLayerMarks } from "@/lib/studio-layer-guidance";
import { segmentSelectionError } from "@/lib/studio-segment";
import type { LoadedLayerStack } from "./use-studio-layer-images";
import type { StackLayer } from "@/lib/studio-layer-stack";
import type { MediaModelSummary } from "@/lib/types";

const io = vi.hoisted(() => ({ export: vi.fn(), save: vi.fn(), guidance: vi.fn() }));
vi.mock("@/lib/studio-layer-export", async (original) => ({ ...(await original<object>()), exportLayerStack: io.export }));
vi.mock("@/lib/studio-image-guidance-storage", () => ({ registerGuidanceOriginal: io.save, saveStudioImageGuidance: io.guidance }));
vi.mock("@/lib/studio-layer-guidance", async (original) => ({ ...(await original<object>()),
  layerGuideCanvas: () => ({ width: 100, height: 100 }), canvasPng: async () => new Blob(["ink"], { type: "image/png" }) }));
const policy = { label: "Cutout", canMask: false, canMarkup: true, selector: true };
const model = { key: "nano-banana-3-segment" } as MediaModelSummary;
function fixture(tool: "rectangle" | "ellipse") {
  const layer: StackLayer = { id: "boat", ordinal: 1, label: "Boat", visible: true, originalPath: "boat.png", transform: { x: 0, y: 0, scale: 1, rotation: 15 },
    guides: [{ mode: "markup", mark: { id: "selector", tool, color: "#ff7667", width: 8, start: { x: 10, y: 20 }, end: { x: 50, y: 60 }, points: [], text: "" } }] };
  const images = new Map([[layer.id, { width: 100, height: 100, bounds: { x: 0, y: 0, width: 100, height: 100 } }]]) as LoadedLayerStack;
  return { layers: [layer], images };
}
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it.each(["rectangle", "ellipse"] as const)("blocks rotated %s selectors through Apply and the guidance builder, then recovers valid selectors at zero", async (tool) => {
  const { layers, images } = fixture(tool);
  const onApply = vi.fn(async () => {});
  const reference: SharedEditorReference = { source: { id: "boat", draftKey: null, label: "Boat", thumbnail: null, original: "boat.png" }, initial: null, policy,
    prompt: "Cut out the boat", onPromptChange: vi.fn(), references: null, stagingFiles: false, suspended: false, onApply };
  const hook = renderHook(({ layers }) => useStudioLayerReferenceApply(reference, layers, layers, images, "markup", reference.prompt), { initialProps: { layers } });
  expect(hook.result.current.allowed).toBe(false);
  act(() => hook.result.current.apply());
  expect(onApply).not.toHaveBeenCalled();
  await expect(buildLayerGuidance(layers, images, "markup", "boat", policy)).rejects.toThrow("Set Rotation to 0°");
  expect(io.export).not.toHaveBeenCalled(); expect(io.save).not.toHaveBeenCalled();
  const restored = layers.map((layer) => ({ ...layer, transform: { ...layer.transform!, rotation: 0 } }));
  hook.rerender({ layers: restored });
  expect(hook.result.current.allowed).toBe(true);
  const marks = worldLayerMarks(restored, images, "markup");
  expect(marks[0].tool).toBe(tool);
  expect(segmentSelectionError(model, {}, { mode: "markup", marks })).toBeNull();
});
it.each(["rectangle", "ellipse"] as const)("rejects rotated %s selectors before Use in Composer exports or writes any reference", async (tool) => {
  const { layers, images } = fixture(tool);
  const onStage = vi.fn();
  const hook = renderHook(({ layers }) => useStudioLayerExport({ layers, initial: layers, images, onClose: vi.fn(), guidance: { mode: "markup", policy },
    composer: { replacesDraft: false, unavailableReason: null, onStage } }), { initialProps: { layers } });
  expect(hook.result.current.guidanceRestriction).toContain("Set Rotation to 0°");
  await act(async () => { hook.result.current.useInComposer(); await Promise.resolve(); });
  expect(hook.result.current.error).toContain("Set Rotation to 0°");
  expect(io.export).not.toHaveBeenCalled(); expect(io.save).not.toHaveBeenCalled(); expect(io.guidance).not.toHaveBeenCalled(); expect(onStage).not.toHaveBeenCalled();
  hook.rerender({ layers: layers.map((layer) => ({ ...layer, transform: { ...layer.transform!, rotation: 0 } })) });
  expect(hook.result.current.guidanceRestriction).toBeNull();
});


it("stages the clean gallery composition and Brush draft only after replacement confirmation, and retries a guidance save", async () => {
  const { layers, images } = fixture("rectangle");
  layers[0].transform = { x: 0, y: 0, scale: 1, rotation: 0 };
  layers[0].guides![0].mark.tool = "pen";
  const policy = { label: "Nano Banana 3", canMask: true, canMarkup: true, brushPair: true };
  const onStage = vi.fn();
  const reference = { reference_id: "layout", kind: "image" };
  io.export.mockResolvedValue(new Blob(["clean"], { type: "image/png" }));
  io.save.mockResolvedValue(reference);
  io.guidance.mockRejectedValueOnce(new Error("Guidance save failed. Retry."));
  io.guidance.mockResolvedValueOnce({ revision: "saved" });
  const hook = renderHook(() => useStudioLayerExport({ layers, initial: layers, images, onClose: vi.fn(), guidance: { mode: "markup", policy }, prompt: "Green sail",
    composer: { replacesDraft: true, unavailableReason: null, onStage } }));
  act(() => hook.result.current.useInComposer());
  expect(hook.result.current.confirmation).toBe("composer");
  act(() => hook.result.current.cancel());
  expect(io.export).not.toHaveBeenCalled(); expect(onStage).not.toHaveBeenCalled();
  act(() => hook.result.current.useInComposer());
  await act(async () => { hook.result.current.confirm(); });
  expect(hook.result.current.error).toContain("Guidance save failed");
  expect(onStage).not.toHaveBeenCalled();
  act(() => hook.result.current.useInComposer());
  await act(async () => { hook.result.current.confirm(); });
  expect(io.export).toHaveBeenCalledOnce(); expect(io.save).toHaveBeenCalledOnce();
  expect(io.guidance).toHaveBeenLastCalledWith("reference:layout", expect.objectContaining({ mode: "markup", marks: [expect.objectContaining({ tool: "pen" })] }));
  expect(onStage).toHaveBeenCalledWith(reference, true, "Green sail");
});
