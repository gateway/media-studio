// @vitest-environment jsdom
import { createRef, useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioComposerControls } from "./studio-composer-controls";
import { OrderedTextList } from "./ordered-text-list";
import { StudioPromptComposerBody } from "./studio-prompt-composer-body";
import { GraphNodeFieldContainer } from "@/components/graph-studio/graph-node-field-container";
import { GraphNodeFieldControl } from "@/components/graph-studio/graph-node-field";
import { useStudioComposer } from "@/hooks/studio/use-studio-composer";
import { writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import { resolveStudioOptions } from "@/lib/studio-options";
import { estimateFromPricingSnapshot } from "@/lib/studio-pricing";
import { LAYERS_MODEL, layerEstimateText, layerInputError } from "@/lib/studio-layers";
import { orderedTextRules } from "@/lib/studio-ordered-text";
import type { GraphNodeDefinition } from "@/components/graph-studio/types";
import type { ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

vi.mock("@/lib/studio-composer-draft-files", () => ({ readDraftFiles: vi.fn(async () => new Map()), updateDraftFiles: vi.fn(async () => {}) }));
const entries: Array<[string, Record<string, unknown>]> = [
  ["resolution", { label: "Resolution", type: "enum", allowed: ["1K", "2K", "4K", "8K"], default: "1K" }],
  ["aspect_ratio", { label: "Aspect ratio", type: "enum", allowed: ["auto", "1:1"], default: "auto" }],
  ["num_layers", { label: "Layers", type: "enum", allowed: ["auto", 3, 4, 5, 6], default: "auto" }],
  ["layer_prompts", { label: "Layer descriptions", type: "string_list", ui_control: "ordered_list", min: 3, max: 6, max_chars: 500, ui_item_labels: ["Background"] }],
];
const model = { key: LAYERS_MODEL, label: "Nano Banana 3 Layers", studio_exposed: true, generation_kind: "image", task_modes: ["image_edit"], input_patterns: ["image_edit"],
  prompt: { required: false, enhancement_supported: false, max_chars: 2000 }, image_inputs: { required_min: 1, required_max: 1 },
  studio_dynamic_options: entries.map(([key, schema]) => ({ key, ...schema })) } as MediaModelSummary;
const source = { asset_id: "source", generation_kind: "image", created_at: "2026-12-13", hero_original_path: "outputs/source.png" } as MediaAsset;
const models = [model];
const empty: never[] = [];
const callbacks = { setOptimisticBatches: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), pollJob: vi.fn(), pollBatch: vi.fn(), showActivity: vi.fn(), refreshCreditBalance: vi.fn() };
const snapshot = { rules: [{ model_key: LAYERS_MODEL, base_credits: 4, base_cost_usd: 0.02, multipliers: { resolution: { "1k": 1, "2k": 1.5, "4k": 2.25, "8k": 4.5 } } }] };

function useComposer() {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(null);
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(null);
  return useStudioComposer({ models, presets: empty, prompts: empty, enhancementConfigs: empty, queueSettings: null,
    queuePolicies: [{ model_key: model.key, enabled: true, max_outputs_per_run: 6 }], localBatches: empty, localAssets: empty, favoriteAssets: null,
    pricingSnapshot: snapshot, projectId: null, sourceAssetId, setSourceAssetId, formMessage, setFormMessage, ...callbacks });
}

afterEach(() => { cleanup(); writeStudioComposerDraft(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows card-driven Layers choices and the maximum count using plain closed labels", () => {
  function Controls() {
    const [open, setOpen] = useState<string | null>(null);
    const [options, setOptions] = useState<Record<string, unknown>>({ num_layers: "auto", aspect_ratio: "auto", resolution: "1K" });
    return <StudioComposerControls structuredPresetActive={false} openPicker={open} modelKey={model.key} onOpenPickerChange={setOpen}
      onOptionChange={(key, value) => setOptions((previous) => ({ ...previous, [key]: value }))} modelMaxOutputs={1} outputCount={1}
      onOutputCountChange={vi.fn()} compactOptionEntries={entries} optionValues={options} canSubmit={false} generateButtonLabel="Generate" />;
  }
  render(<Controls />);
  expect(screen.getByRole("button", { name: "Aspect ratio: Auto" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Layers: Auto" }));
  for (const value of ["auto", "3", "4", "5", "6"]) expect(screen.getByTestId(`studio-picker-option-num_layers-${value}`)).toBeTruthy();
  expect(screen.getByText("Up to 6 layers, including the background. You pay for the layers returned.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Outputs/ })).toBeNull();
  expect(screen.queryByText(/Layer descriptions/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Add descriptions" })).toBeNull();
  expect(screen.queryByRole("textbox", { name: /Background|Layer [0-9]/ })).toBeNull();
});

it("keeps ordered rows compact, rejects blanks, supports reordering/removal and stops at six", () => {
  function Rows() {
    const [value, setValue] = useState<string[] | undefined>();
    return <OrderedTextList value={value} rules={orderedTextRules(entries[3][1])} onChange={setValue} />;
  }
  render(<Rows />);
  fireEvent.click(screen.getByRole("button", { name: "Add descriptions", exact: true }));
  expect(screen.getByRole("alert").textContent).toContain("Complete every");
  for (const [name, value] of [["Background", "room"], ["Layer 1", "mug"], ["Layer 2", "ball"]]) fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
  const background = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Background" });
  expect(background.rows).toBe(1);
  expect(background.style.minHeight).toBe("36px");
  expect(background.maxLength).toBe(500);
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Move Layer 2 up" }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Layer 1" }).value).toBe("ball");
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Layer 2" }).value).toBe("mug");
  fireEvent.click(screen.getByRole("button", { name: "Remove Layer 2" }));
  expect(screen.getByRole("alert").textContent).toContain("3–6");
  for (let count = 2; count < 6; count++) fireEvent.click(screen.getByRole("button", { name: "Add description", exact: true }));
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add description", exact: true }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Remove descriptions" }));
  expect(screen.queryByRole("textbox")).toBeNull();
});

it("does not display a misleading total while requested count and descriptions differ", () => {
  expect(layerEstimateText({ num_layers: 5, layer_prompts: ["room", "mug", "ball"] })).toBeNull();
  expect(layerEstimateText({ num_layers: 3, layer_prompts: ["room", "mug", "ball"] })).toBe("3 layers, including the background.");
  expect(layerInputError(model, "", { num_layers: 5, layer_prompts: ["room", "mug", "ball"] }, [], source)).toBeNull();
});

it("omits absent descriptions and prices all layers once even with an old output count", () => {
  const resolved = resolveStudioOptions(model, { layer_prompts: undefined }, null, "image_edit").options;
  expect(resolved).not.toHaveProperty("layer_prompts");
  for (const [options, credits] of [[{ num_layers: "auto", resolution: "1K" }, 24], [{ num_layers: 3, resolution: "1K" }, 12],
    [{ num_layers: 5, resolution: "2K" }, 30], [{ resolution: "2K", layer_prompts: ["room", "mug", "ball", "chair", "table"] }, 30]] as const)
    expect(estimateFromPricingSnapshot(snapshot, model.key, options, 6).estimatedCredits).toBe(credits);
});

it("allows an empty prompt and ignores legacy descriptions before validation", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true, validation: { state: "ready" } }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(useComposer);
  expect(result.current.derived.canSubmit).toBe(false);
  act(() => result.current.actions.stageSourceAsset(source));
  expect(result.current.derived.canSubmit).toBe(true);
  expect(result.current.derived.modelMaxOutputs).toBe(1);
  act(() => { result.current.actions.updateOption("layer_prompts", ["room", "mug", "ball"]); result.current.actions.updateOption("num_layers", 5); });
  expect(result.current.derived.canSubmit).toBe(true);
  expect(result.current.derived.requestOptions).not.toHaveProperty("layer_prompts");
  act(() => result.current.actions.updateOption("num_layers", 3));
  expect(result.current.derived.canSubmit).toBe(true);
  await act(async () => { await result.current.actions.requestValidation(); });
  const call = fetch.mock.calls.find((args) => args[0] === "/api/control/media");
  const form = call?.[1]?.body as FormData;
  expect(form.get("prompt")).toBe("");
  expect(form.get("output_count")).toBe("1");
  expect(JSON.parse(String(form.get("options")))).not.toHaveProperty("layer_prompts");
});

it("restores the ordered list from the existing draft and enforces the optional prompt limit", () => {
  writeStudioComposerDraft({ sourceAssetId: null, modelKey: model.key, selectedPresetId: "", selectedPromptIds: [], prompt: "", presetInputValues: {},
    optionValues: { num_layers: 3, layer_prompts: ["room", "ball", "mug"] }, attachments: [], seedanceAttachments: [], presetSlotStates: {}, stagedSourceAssetSnapshot: null, lastNanoPresetModelKey: "", outputCount: 1 });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  const { result } = renderHook(useComposer);
  expect(result.current.state.optionValues.layer_prompts).toEqual(["room", "ball", "mug"]);
  act(() => result.current.actions.stageSourceAsset(source));
  act(() => result.current.actions.setPrompt("x".repeat(2001)));
  expect(result.current.derived.canSubmit).toBe(false);
  expect(result.current.derived.missingRequiredInputError).toContain("2000");
});

it("renders the same array control for Graph and round-trips its values through JSON", () => {
  const field = { id: "layer_prompts", label: "Layer descriptions", type: "string_list", min: 3, max: 6, max_chars: 500, item_labels: ["Background"] };
  const definition: GraphNodeDefinition = { type: "model.kie.layers", title: "Layers", category: "Models/Image", fields: [field], ports: { inputs: [], outputs: [] } };
  const values = JSON.parse(JSON.stringify(["room", "mug", "ball"]));
  const onChange = vi.fn();
  render(<GraphNodeFieldControl nodeId="layers" definition={definition} nodeFields={{ layer_prompts: values }} field={field} value={values} onFieldChange={onChange} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Background" }).value).toBe("room");
  fireEvent.click(screen.getByRole("button", { name: "Move Layer 2 up" }));
  expect(onChange).toHaveBeenCalledWith("layers", "layer_prompts", ["room", "ball", "mug"]);
});


it("shows Graph mismatches beside the list with exact per-row accessible names and one heading", () => {
  const field = { id: "layer_prompts", label: "Layer descriptions", type: "string_list", min: 3, max: 6, max_chars: 500, item_labels: ["Background"] };
  const definition: GraphNodeDefinition = { type: "model.kie.layers", title: "Layers", category: "Models/Image", fields: [field], ports: { inputs: [], outputs: [] } };
  const values = ["room", "mug", "ball"];
  render(<GraphNodeFieldContainer field={field} fieldLabel={field.label} fieldHelpText="Describe the background first, then each aligned element. Match the selected total or use auto.">
    <GraphNodeFieldControl nodeId="layers" definition={definition} nodeFields={{ num_layers: 4, layer_prompts: values }} field={field} value={values} onFieldChange={vi.fn()} />
  </GraphNodeFieldContainer>);
  expect(screen.getByRole("textbox", { name: "Background", exact: true })).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Layer 1", exact: true })).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Layer 2", exact: true })).toBeTruthy();
  expect(screen.getAllByText("Layer descriptions (optional)")).toHaveLength(1);
  expect(screen.queryByText("Describe the background first, then each aligned element. Match the selected total or use auto.")).toBeNull();
  expect(screen.getByRole("alert").textContent).toContain("Match Layers");
});


it("labels the prompt as optional and applies the card character limit without enhancement", () => {
  render(<StudioPromptComposerBody promptInputRef={createRef<HTMLTextAreaElement>()} prompt="" optionalPrompt promptMaxChars={2000}
    multiShotsEnabled={false} promptReferencePickerOpen={false} promptReferenceChoices={[]} promptReferenceActiveIndex={0}
    enhanceEnabledForModel={false} enhanceConfiguredForModel={false} enhanceHasSavedSystemPrompt={false}
    onPromptChange={vi.fn()} onPromptFocusChange={vi.fn()} onPromptReferenceDismissedChange={vi.fn()} onPromptCursorSync={vi.fn()}
    onPromptReferenceActiveIndexChange={vi.fn()} onApplyPromptReferenceChoice={vi.fn()} onOpenEnhanceDialog={vi.fn()} onOpenEnhancementSetup={vi.fn()} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Prompt (optional)" }).maxLength).toBe(2000);
  expect(screen.queryByTestId("studio-open-enhance-dialog")).toBeNull();
});
