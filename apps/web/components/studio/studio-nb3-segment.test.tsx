// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioComposerControls } from "./studio-composer-controls";
import { OrderedTextList } from "./ordered-text-list";
import { GraphNodeFieldControl } from "@/components/graph-studio/graph-node-field";
import { useStudioComposer } from "@/hooks/studio/use-studio-composer";
import { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import { writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import { estimateFromPricingSnapshot } from "@/lib/studio-pricing";
import { resolveStudioOptions } from "@/lib/studio-options";
import { orderedTextRules } from "@/lib/studio-ordered-text";
import { SEGMENT_MODEL } from "@/lib/studio-segment";
import { studioLayerResult } from "@/lib/studio-layer-results";
import { studioAssetLabel } from "@/lib/studio-asset-label";
import type { Mark } from "@/lib/studio-image-editor-marks";
import type { GraphNodeDefinition } from "@/components/graph-studio/types";
import type { ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

vi.mock("@/lib/studio-composer-draft-files", () => ({ readDraftFiles: vi.fn(async () => new Map()), updateDraftFiles: vi.fn(async () => {}) }));
const entries: Array<[string, Record<string, unknown>]> = [
  ["resolution", { label: "Resolution", type: "enum", allowed: ["1K", "2K", "4K", "8K"], default: "1K" }],
  ["placement", { label: "Placement", type: "enum", allowed: ["original", "centered"], default: "original", ui_choice_labels: { original: "Keep original position", centered: "Center the cutout" } }],
  ["objects", { label: "Objects to cut out", type: "string_list", ui_control: "ordered_list", min: 1, max: 6, max_chars: 200, ui_item_labels: ["Object 1", "Object 2", "Object 3", "Object 4", "Object 5", "Object 6"] }],
];
const model = { key: SEGMENT_MODEL, label: "Nano Banana 3 Segment", studio_exposed: true, supports_output_count: false, generation_kind: "image", task_modes: ["image_edit"], input_patterns: ["image_edit"],
  studio_image_guidance: { markup: [] }, prompt: { required: false, enhancement_supported: false, max_chars: 500 }, image_inputs: { required_min: 1, required_max: 1 },
  studio_dynamic_options: entries.map(([key, schema]) => ({ key, ...schema })) } as MediaModelSummary;
const source = { asset_id: "source", generation_kind: "image", created_at: "2026-12-13", hero_original_path: "outputs/source.png" } as MediaAsset;
const models = [model];
const empty: never[] = [];
const callbacks = { setOptimisticBatches: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), pollJob: vi.fn(), pollBatch: vi.fn(), showActivity: vi.fn(), refreshCreditBalance: vi.fn() };
const snapshot = { rules: [{ model_key: model.key, base_credits: 4, base_cost_usd: 0.02, multipliers: { resolution: { "1k": 1, "2k": 1.5, "4k": 2.25, "8k": 4.5 } } }] };
function useComposer() {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(null);
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(null);
  return useStudioComposer({ models, presets: empty, prompts: empty, enhancementConfigs: empty, queueSettings: null,
    queuePolicies: [{ model_key: model.key, enabled: true, max_outputs_per_run: 6 }], localBatches: empty, localAssets: empty, favoriteAssets: null,
    pricingSnapshot: snapshot, projectId: null, sourceAssetId, setSourceAssetId, formMessage, setFormMessage, ...callbacks });
}
afterEach(() => { cleanup(); writeStudioComposerDraft(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("keeps descriptions opt-in and names ordered objects without a background row", () => {
  function Rows() { const [value, setValue] = useState<string[] | undefined>(); return <OrderedTextList value={value} rules={orderedTextRules(entries[2][1])} onChange={setValue} />; }
  render(<Rows />);
  expect(screen.queryByRole("textbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add descriptions", exact: true }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Object 1" }).maxLength).toBe(200);
  fireEvent.change(screen.getByRole("textbox", { name: "Object 1" }), { target: { value: "mug" } });
  fireEvent.click(screen.getByRole("button", { name: "Add description", exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Object 2" }), { target: { value: "ball" } });
  fireEvent.click(screen.getByRole("button", { name: "Move Object 2 up" }));
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Object 1" }).value).toBe("ball");
  expect(screen.queryByText("Background first, then objects.")).toBeNull();
});

it("shows placement choices and one charge for marks alone or per named target", () => {
  render(<StudioComposerControls structuredPresetActive={false} openPicker="placement" modelKey={model.key} onOpenPickerChange={vi.fn()}
    onOptionChange={vi.fn()} modelMaxOutputs={1} outputCount={1} onOutputCountChange={vi.fn()} compactOptionEntries={entries}
    optionValues={{ placement: "centered" }} canSubmit={false} generateButtonLabel="Generate" />);
  expect(screen.getAllByText("Center the cutout").length).toBeGreaterThan(0);
  expect(screen.getByRole("status").textContent).toContain("may crop or redraw");
  expect(screen.queryByRole("button", { name: /Outputs/ })).toBeNull();
  expect(estimateFromPricingSnapshot(snapshot, model.key, { resolution: "4K", objects: ["ball", "mug"] }, 6).estimatedCredits).toBe(18);
  expect(estimateFromPricingSnapshot(snapshot, model.key, { resolution: "4K" }, 6).estimatedCredits).toBe(9);
});

it("blocks prompt-only targets, validates names before requests, and sends an ordered promptless single job", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true, validation: { state: "ready" } }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(useComposer);
  act(() => { result.current.actions.stageSourceAsset(source); result.current.actions.setPrompt("Cut out the mug"); });
  expect(result.current.derived.composerInputRail).toBe("multi-image");
  expect(result.current.derived.imageGuidance.supportsEditor).toBe(true);
  expect(result.current.derived.imageGuidance.canSubmit(result.current.derived.canSubmit)).toBe(false);
  act(() => { result.current.actions.setPrompt(""); result.current.actions.updateOption("objects", ["ball", "mug"]); });
  expect(result.current.derived.imageGuidance.canSubmit(result.current.derived.canSubmit)).toBe(true);
  await act(async () => { await result.current.actions.requestValidation(); });
  const call = fetch.mock.calls.find((args) => args[0] === "/api/control/media");
  const form = call?.[1]?.body as FormData;
  expect(form.get("output_count")).toBe("1");
  expect(form.get("prompt")).toBe("");
  expect(JSON.parse(String(form.get("options"))).objects).toEqual(["ball", "mug"]);
  for (const objects of [[], ["mug", ""], Array(7).fill("mug"), ["x".repeat(201)]]) {
    act(() => result.current.actions.updateOption("objects", objects));
    expect(result.current.derived.canSubmit).toBe(false);
  }
  act(() => { result.current.actions.updateOption("objects", ["mug"]); result.current.actions.setPrompt("x".repeat(501)); });
  expect(result.current.derived.canSubmit).toBe(false);
});

it("accepts boxes and circles without names and detaches marks on source replacement", async () => {
  const mark = { id: "box", tool: "rectangle", color: "#ff7667", width: 3, start: { x: 1, y: 1 }, end: { x: 4, y: 5 }, points: [], text: "" } as Mark;
  const draft = { source: "asset:source", mode: "markup", marks: [mark], revision: "current", png_path: "draft.png" };
  vi.stubGlobal("fetch", vi.fn(async (_url, init) => Response.json({ ok: true, draft: init?.method === "POST" ? draft : null })));
  function useGuidance() {
    const [appliedSource, setAppliedSource] = useState<string | null>(null);
    const [asset, setAsset] = useState(source);
    const guide = useStudioImageGuidance({ orderedInputs: [{ source: "asset", asset }], attachments: [], model, options: {}, output: undefined, enabled: true,
      appliedSource, setAppliedSource, prompt: "", setPrompt: vi.fn(), retainAttachments: vi.fn() });
    return { guide, setAsset };
  }
  const { result } = renderHook(useGuidance);
  act(() => result.current.guide.open(result.current.guide.firstImage!));
  await act(async () => {});
  await act(async () => {
    await expect(result.current.guide.apply({ sourceId: "asset:source", mode: "markup", marks: [{ ...mark, tool: "pen" }], png: new Blob(["png"]) })).rejects.toThrow("Rectangle or Ellipse");
  });
  await act(async () => { await result.current.guide.apply({ sourceId: "asset:source", mode: "markup", marks: [mark], png: new Blob(["png"], { type: "image/png" }) }); });
  expect(result.current.guide.canSubmit(true)).toBe(true);
  act(() => result.current.setAsset({ ...source, asset_id: "replacement" }));
  expect(result.current.guide.guidance).toBeNull();
  expect(result.current.guide.canSubmit(true)).toBe(false);
});

it("uses the same object list in Graph and leaves cutouts out of the layer editor", () => {
  const field = { id: "objects", label: "Objects to cut out", type: "string_list", min: 1, max: 6, max_chars: 200, item_labels: ["Object 1", "Object 2"] };
  const definition: GraphNodeDefinition = { type: "model.kie.segment", title: "Segment", category: "Models/Image", fields: [field], ports: { inputs: [], outputs: [] } };
  const onChange = vi.fn();
  render(<GraphNodeFieldControl nodeId="segment" definition={definition} nodeFields={{ objects: ["ball", "mug"] }} field={field} value={["ball", "mug"]} onFieldChange={onChange} />);
  fireEvent.click(screen.getByRole("button", { name: "Move Object 2 up" }));
  expect(onChange).toHaveBeenCalledWith("segment", "objects", ["mug", "ball"]);
  const cutout = { ...source, model_key: model.key };
  expect(studioLayerResult(cutout)).toBeNull();
  expect(studioAssetLabel(cutout)).toBe("Transparent cutout");
  cleanup();
  const promptField = { id: "prompt", label: "Prompt (optional)", type: "textarea", max_chars: 500 };
  render(<GraphNodeFieldControl nodeId="segment" definition={definition} nodeFields={{}} field={promptField} value="" onFieldChange={vi.fn()} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox").maxLength).toBe(500);
  expect(resolveStudioOptions(model, { marked_image_url: "stale.png" }, null, "image_edit").options).not.toHaveProperty("marked_image_url");
});
