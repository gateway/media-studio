// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioNb3ModePicker } from "./studio-nb3-mode-picker";
import { StudioComposerModelPicker, StudioComposerControls } from "./studio-composer-controls";
import { useStudioComposer } from "@/hooks/studio/use-studio-composer";
import { writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import { nb3ComposerModes, nb3ComposerModelChoices } from "@/lib/studio-nb3-composer";
import { resolveStudioOptions } from "@/lib/studio-options";
import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

vi.mock("@/lib/studio-composer-draft-files", () => ({ readDraftFiles: vi.fn(async () => new Map()), updateDraftFiles: vi.fn(async () => {}) }));
const [IMAGE, LAYERS, CUTOUT, UPSCALE] = nb3ComposerModes.map(({ key }) => key);
const choices = nb3ComposerModes.map(({ key, label }) => ({ value: key, label: `Nano Banana 3 ${label}` }));
const option = (key: string, allowed: unknown[], value: unknown) => ({ key, type: "enum", allowed, default: value });
const resolution = option("resolution", ["1K", "2K", "4K", "8K"], "1K");
const aspect = option("aspect_ratio", ["auto", "1:1"], "auto");
const format = option("output_format", ["auto", "jpeg", "png", "webp"], "auto");
const optionsByModel = {
  [IMAGE]: [resolution, aspect, format, option("background", ["auto", "opaque", "transparent"], "auto")],
  [LAYERS]: [resolution, aspect, option("num_layers", ["auto", 3, 4, 5, 6], "auto"), { key: "layer_prompts", label: "Layer descriptions", type: "string_list", min: 3, max: 6 }],
  [CUTOUT]: [resolution, aspect, { key: "objects", label: "Objects", type: "string_list", min: 1, max: 6, max_chars: 200 }],
  [UPSCALE]: [option("resolution", ["2K", "4K", "8K"], "2K"), format],
};
const promptLimits = { [IMAGE]: 20000, [LAYERS]: 2000, [CUTOUT]: 500, [UPSCALE]: 0 };
const models = nb3ComposerModes.map(({ key, label }) => ({ key, label: `Nano Banana 3 ${label}`, studio_exposed: true,
  generation_kind: "image", task_modes: key === IMAGE ? ["text_to_image", "image_edit"] : ["image_edit"],
  input_patterns: key === IMAGE ? ["prompt_only", "image_edit"] : ["single_image"],
  image_inputs: { required_min: key === IMAGE ? 0 : 1, required_max: key === IMAGE ? 14 : 1 },
  video_inputs: { required_max: key === IMAGE ? 1 : 0 }, audio_inputs: { required_max: 0 },
  prompt: { required: key === IMAGE, enhancement_supported: false, max_chars: promptLimits[key] },
  studio_dynamic_options: optionsByModel[key],
})) as MediaModelSummary[];
const source = { asset_id: "source", generation_kind: "image", hero_original_path: "outputs/source.png", width: 800, height: 400, created_at: "2026-12-13" } as MediaAsset;
const empty: never[] = [];
const snapshot = { rules: models.map(({ key }) => ({ model_key: key, base_credits: 4, base_cost_usd: 0.02, multipliers: { resolution: { "1k": 1, "2k": 1.5, "4k": 2.25, "8k": 4.5 } } })) };
const callbacks = { setOptimisticBatches: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), pollJob: vi.fn(), pollBatch: vi.fn(), showActivity: vi.fn(), refreshCreditBalance: vi.fn() };
function useComposer(catalog = models) {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(null);
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(null);
  return useStudioComposer({ models: catalog, presets: empty, prompts: empty, enhancementConfigs: empty, queueSettings: null,
    queuePolicies: empty, localBatches: empty, localAssets: empty, favoriteAssets: null, pricingSnapshot: snapshot,
    projectId: null, sourceAssetId, setSourceAssetId, formMessage, setFormMessage, ...callbacks });
}
afterEach(() => { cleanup(); writeStudioComposerDraft(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function mockValidation() {
  const fetch = vi.fn(async () => Response.json({ ok: true, validation: { state: "ready", validation: { state: "ready" } } }));
  vi.stubGlobal("fetch", fetch); return fetch;
}

it("shows one family choice with Image preferred regardless of card order", () => {
  expect(nb3ComposerModelChoices([...choices].reverse())).toEqual([{ value: IMAGE, label: "Nano Banana 3" }]);
  expect(nb3ComposerModelChoices([{ value: "gpt-image-2.6", label: "GPT Image 2.6" }, ...choices])).toHaveLength(2);
  expect(nb3ComposerModelChoices(choices.slice(1))).toEqual([{ value: LAYERS, label: "Nano Banana 3" }]);
  const { result } = renderHook(() => useComposer([...models].reverse()));
  expect(result.current.state.modelKey).toBe(IMAGE);
});

it("uses the family label and selected family choice while a utility is active", () => {
  const select = vi.fn();
  render(<StudioComposerModelPicker model={models[1]} modelKey={LAYERS} modelIcons={new Map()} choices={choices}
    presetModelChoices={[]} structuredPresetActive={false} leading={false} open onOpenChange={vi.fn()} onSelect={select} />);
  expect(screen.queryByText("Nano Banana 3 Layers")).toBeNull();
  expect(screen.getByTestId(`studio-picker-option-model-${IMAGE}`)).toBeTruthy();
});

it("provides named focusable mode icons, pressed state and only available actions", () => {
  const select = vi.fn();
  const { rerender } = render(<StudioNb3ModePicker modelKey={IMAGE} models={models} onSelect={select} />);
  const buttons = screen.getAllByRole("button");
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual(["Image", "Layers", "Cutout", "Upscale"]);
  expect(buttons[0].getAttribute("aria-pressed")).toBe("true");
  for (const button of buttons) {
    expect(button.querySelectorAll("svg")).toHaveLength(1);
    expect(button.querySelectorAll("span:not(.control-tooltip)")).toHaveLength(0);
    expect(button.querySelector(".control-tooltip")?.getAttribute("aria-hidden")).toBe("true");
    expect(button.querySelector(".control-tooltip")?.textContent).toBe(button.getAttribute("aria-label"));
    expect(button.classList.contains("relative")).toBe(true);
  }
  buttons[1].focus(); expect(document.activeElement).toBe(buttons[1]);
  expect(buttons[1].getAttribute("type")).toBe("button");
  fireEvent.click(buttons[1]); expect(select).toHaveBeenCalledWith(LAYERS);
  rerender(<StudioNb3ModePicker modelKey={IMAGE} models={[models[0], { ...models[1], studio_exposed: false }]} onSelect={select} />);
  expect(screen.getAllByRole("button")).toHaveLength(1);
  rerender(<StudioNb3ModePicker modelKey="gpt-image-2.6" models={models} onSelect={select} />);
  expect(screen.queryByRole("group")).toBeNull();
});

it("preserves a compatible source, prompt and Image transparency across card defaults", async () => {
  const fetch = mockValidation(); const { result } = renderHook(() => useComposer());
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.setPrompt("Keep my artwork"); result.current.actions.updateOption("background", "transparent"); });
  act(() => result.current.actions.selectNb3Mode(LAYERS));
  expect(result.current.derived.currentSourceAsset?.asset_id).toBe("source");
  expect(result.current.derived.requestOptions).toEqual({ resolution: "1K", aspect_ratio: "auto", num_layers: "auto" });
  expect(result.current.derived.estimatedCredits).toBe("24");
  act(() => result.current.actions.selectNb3Mode(UPSCALE));
  expect(result.current.derived.requestOptions).toEqual({ resolution: "2K", output_format: "auto" });
  await act(async () => { await result.current.actions.requestValidation(); });
  const form = fetch.mock.calls.find((args) => args[0] === "/api/control/media")?.[1]?.body as FormData;
  expect(form.get("model_key")).toBe(UPSCALE); expect(form.get("prompt")).toBe(""); expect(form.get("source_asset_id")).toBe("source");
  act(() => result.current.actions.selectNb3Mode(IMAGE));
  expect(result.current.state.prompt).toBe("Keep my artwork"); expect(result.current.derived.requestOptions.background).toBe("transparent");
});

it("keeps extra references and the active mode when switching would discard a draft", () => {
  mockValidation(); const { result } = renderHook(() => useComposer());
  const reference = { id: "extra", kind: "images", referenceId: "extra", previewUrl: "/extra.png" } as AttachmentRecord;
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.setAttachments([reference]); });
  act(() => result.current.actions.selectNb3Mode(LAYERS));
  expect(result.current.state.modelKey).toBe(IMAGE); expect(result.current.state.attachments).toHaveLength(1);
  expect(result.current.derived.currentSourceAsset?.asset_id).toBe("source");
  act(() => result.current.actions.setAttachments([])); act(() => result.current.actions.selectNb3Mode(LAYERS));
  expect(result.current.state.modelKey).toBe(LAYERS);
});

it("uses only layer count for Composer pricing and validation while preserving stored descriptions", async () => {
  const fetch = mockValidation(); const { result } = renderHook(() => useComposer());
  act(() => result.current.actions.selectNb3Mode(LAYERS));
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.updateOption("layer_prompts", ["", "stale", "rows"]); });
  expect(result.current.derived.canSubmit).toBe(true); expect(result.current.derived.estimatedCredits).toBe("24");
  expect(result.current.state.optionValues.layer_prompts).toEqual(["", "stale", "rows"]);
  expect(result.current.derived.compactOptionEntries.some(([key]) => key === "layer_prompts")).toBe(false);
  act(() => { result.current.actions.updateOption("num_layers", 5); result.current.actions.updateOption("resolution", "2K"); });
  expect(result.current.derived.canSubmit).toBe(true); expect(result.current.derived.estimatedCredits).toBe("30");
  await act(async () => { await result.current.actions.requestValidation(); });
  const form = fetch.mock.calls.find((args) => args[0] === "/api/control/media")?.[1]?.body as FormData;
  expect(form.get("model_key")).toBe(LAYERS); expect(JSON.parse(String(form.get("options")))).not.toHaveProperty("layer_prompts");
  const savedPreset = { num_layers: 5, layer_prompts: ["room", "mug", "ball"] };
  expect(resolveStudioOptions(models[1], {}, savedPreset, "single_image").options).not.toHaveProperty("layer_prompts");
  expect(savedPreset.layer_prompts).toEqual(["room", "mug", "ball"]);
});

it("hides stale layer fields even if an older caller supplies them directly", () => {
  render(<StudioComposerControls structuredPresetActive={false} openPicker={null} modelKey={LAYERS} onOpenPickerChange={vi.fn()}
    onOptionChange={vi.fn()} modelMaxOutputs={1} outputCount={1} onOutputCountChange={vi.fn()} onClear={vi.fn()} onSubmit={vi.fn()}
    compactOptionEntries={[["layer_prompts", { type: "string_list", label: "Layer descriptions", min: 3, max: 6 }]]}
    optionValues={{ num_layers: "auto", layer_prompts: ["old", "stale", "values"] }} canSubmit={false} generateButtonLabel="Generate" />);
  expect(screen.queryByRole("textbox")).toBeNull(); expect(screen.queryByText(/Layer descriptions/)).toBeNull();
  expect(screen.queryByRole("button", { name: /Add descriptions/ })).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Up to 6 layers");
});

it.each(nb3ComposerModes)("restores the actual $label card key without defaulting a saved draft to Image", ({ key }) => {
  mockValidation();
  writeStudioComposerDraft({ sourceAssetId: "source", modelKey: key, selectedPresetId: "", selectedPromptIds: [], prompt: "My saved draft",
    presetInputValues: {}, presetSlotStates: {}, optionValues: { objects: ["mug"], layer_prompts: ["stale"] }, attachments: [],
    stagedSourceAssetSnapshot: source, outputCount: 1, lastNanoPresetModelKey: "" });
  const { result } = renderHook(() => useComposer());
  expect(result.current.state.modelKey).toBe(key); expect(result.current.derived.currentModel?.key).toBe(key);
  if (key === CUTOUT) expect(result.current.derived.requestOptions.objects).toEqual(["mug"]);
  if (key === LAYERS) expect(result.current.derived.requestOptions).not.toHaveProperty("layer_prompts");
});

it("retains Cutout names on mode switches and clears past mode options with Clear", () => {
  mockValidation(); const { result } = renderHook(() => useComposer());
  act(() => result.current.actions.selectNb3Mode(CUTOUT));
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.updateOption("objects", ["mug", "ball"]); });
  expect(result.current.derived.canSubmit).toBe(true);
  act(() => result.current.actions.selectNb3Mode(IMAGE));
  act(() => result.current.actions.selectNb3Mode(CUTOUT));
  expect(result.current.derived.requestOptions.objects).toEqual(["mug", "ball"]);
  act(() => result.current.actions.selectNb3Mode(IMAGE));
  act(() => result.current.actions.clearComposer());
  act(() => result.current.actions.selectNb3Mode(CUTOUT));
  expect(result.current.derived.requestOptions).not.toHaveProperty("objects");
});

it.each(nb3ComposerModes)("submits the actual $label card and source with a mocked transport", async ({ key }) => {
  const fetch = mockValidation(); const { result } = renderHook(() => useComposer());
  act(() => result.current.actions.selectNb3Mode(key));
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.setPrompt("Keep this artwork"); });
  if (key === CUTOUT) act(() => result.current.actions.updateOption("objects", ["mug"]));
  await act(async () => { await result.current.actions.submitMedia("submit"); });
  const forms = fetch.mock.calls.filter((args) => args[0] === "/api/control/media").map((args) => args[1]?.body as FormData);
  const submitted = forms.find((form) => form.get("intent") === "submit");
  expect(submitted?.get("model_key")).toBe(key); expect(submitted?.get("source_asset_id")).toBe("source");
  expect(submitted?.get("prompt")).toBe(key === UPSCALE ? "" : "Keep this artwork");
});
