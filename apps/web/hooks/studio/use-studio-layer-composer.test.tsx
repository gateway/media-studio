// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStudioComposer } from "./use-studio-composer";
import {
  writeStudioComposerDraft,
  readStudioComposerDraft,
} from "@/lib/studio-composer-draft";
import type { ComposerStatusMessage } from "@/lib/media-studio-contract";
import type {
  MediaAsset,
  MediaModelSummary,
  MediaReference,
} from "@/lib/types";

vi.mock("@/lib/studio-composer-draft-files", () => ({
  readDraftFiles: vi.fn(async () => new Map()),
  updateDraftFiles: vi.fn(async () => {}),
}));
const image = {
  key: "nano-banana-3",
  label: "Nano Banana 3",
  generation_kind: "image",
  studio_exposed: true,
  image_inputs: { required_min: 0, required_max: 14 },
  prompt: { required: true, max_chars: 20000 },
  task_modes: ["text_to_image", "image_edit"],
  input_patterns: ["prompt_only", "image_edit"],
  studio_dynamic_options: [
    { key: "resolution", type: "enum", allowed: ["1K", "2K"], default: "1K" },
    {
      key: "output_format",
      type: "enum",
      allowed: ["auto", "png", "webp", "jpeg"],
      default: "auto",
    },
    {
      key: "background",
      type: "enum",
      allowed: ["auto", "opaque", "transparent"],
      default: "auto",
    },
  ],
} as MediaModelSummary;
const layers = {
  ...image,
  key: "nano-banana-3-layer-decomposition",
  label: "Layers",
  image_inputs: { required_min: 1, required_max: 1 },
  prompt: { required: false },
  studio_dynamic_options: [
    { key: "resolution", type: "enum", allowed: ["1K", "2K"], default: "1K" },
    {
      key: "num_layers",
      type: "enum",
      allowed: ["auto", 3, 4, 5, 6],
      default: "auto",
    },
  ],
} as MediaModelSummary;
const source = {
  asset_id: "source",
  generation_kind: "image",
  hero_original_path: "outputs/source.png",
  created_at: "2026-12-13",
} as MediaAsset;
const reference = {
  reference_id: "new-layout",
  kind: "image",
  stored_path: "references/layout.png",
  stored_url: "/layout.png",
  thumb_url: "/layout-thumb.webp",
  width: 1024,
  height: 1024,
  mime_type: "image/png",
  file_size_bytes: 300,
} as MediaReference;
const empty: never[] = [];
const callbacks = {
  setOptimisticBatches: vi.fn(),
  setLocalJobs: vi.fn(),
  upsertBatch: vi.fn(),
  pollJob: vi.fn(),
  pollBatch: vi.fn(),
  showActivity: vi.fn(),
  refreshCreditBalance: vi.fn(),
};
function useComposer(catalog = [image, layers]) {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(
    null,
  );
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(
    null,
  );
  return useStudioComposer({
    models: catalog,
    presets: empty,
    prompts: empty,
    enhancementConfigs: empty,
    queueSettings: null,
    queuePolicies: empty,
    localBatches: empty,
    localAssets: empty,
    favoriteAssets: null,
    pricingSnapshot: {
      rules: catalog.map(({ key }) => ({
        model_key: key,
        base_credits: 4,
        base_cost_usd: 0.02,
        multipliers: { resolution: { "1k": 1, "2k": 1.5 } },
      })),
    },
    projectId: null,
    sourceAssetId,
    setSourceAssetId,
    formMessage,
    setFormMessage,
    ...callbacks,
  });
}
function filledDraft() {
  writeStudioComposerDraft({
    modelKey: layers.key,
    prompt: "Keep my filled Layers draft",
    sourceAssetId: "source",
    stagedSourceAssetSnapshot: source,
    optionValues: { resolution: "2K", num_layers: 5 },
    selectedPresetId: "",
    selectedPromptIds: [],
    presetInputValues: {},
    presetSlotStates: {},
    attachments: [],
    outputCount: 1,
    lastNanoPresetModelKey: "",
  });
}
afterEach(() => {
  cleanup();
  writeStudioComposerDraft(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
function transport() {
  const fetch = vi.fn(async () =>
    Response.json({
      ok: true,
      validation: { state: "ready", validation: { state: "ready" } },
    }),
  );
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

it("captures a filled Layers draft and protects it until confirmed intake; stages the new PNG in Image without submitting", () => {
  const fetch = transport();
  filledDraft();
  const { result } = renderHook(() => useComposer());
  expect(result.current.actions.layerComposerAction.replacesDraft).toBe(true);
  expect(result.current.state.modelKey).toBe(layers.key);
  expect(result.current.state.prompt).toBe("Keep my filled Layers draft");
  expect(result.current.state.optionValues).toMatchObject({
    resolution: "2K",
    num_layers: 5,
  });
  expect(readStudioComposerDraft()?.sourceAssetId).toBe("source");
  act(() => result.current.actions.layerComposerAction.onStage(reference));
  expect(result.current.state.modelKey).toBe(image.key);
  expect(result.current.state.prompt).toBe("");
  expect(result.current.derived.currentSourceAsset).toBeNull();
  expect(result.current.derived.requestOptions).toMatchObject({
    resolution: "1K",
    output_format: "png",
    background: "auto",
  });
  expect(result.current.derived.requestOptions).not.toHaveProperty(
    "num_layers",
  );
  expect(result.current.state.attachments).toHaveLength(1);
  expect(result.current.state.attachments[0]).toMatchObject({
    kind: "images",
    referenceId: "new-layout",
    file: null,
    width: 1024,
    height: 1024,
  });
  expect(readStudioComposerDraft()?.modelKey).toBe(image.key);
  expect(result.current.derived.canSubmit).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("refreshes Image pricing and validates the new reference before an explicit Generate uses the new draft", async () => {
  const fetch = transport();
  filledDraft();
  const { result } = renderHook(() => useComposer());
  expect(result.current.derived.estimatedCredits).toBe("30");
  act(() => result.current.actions.layerComposerAction.onStage(reference));
  expect(result.current.derived.estimatedCredits).toBe("4");
  act(() => result.current.actions.setPrompt("Refine this arrangement"));
  await act(async () => {
    await result.current.actions.requestValidation();
  });
  const forms = () =>
    fetch.mock.calls
      .filter(([url]) => url === "/api/control/media")
      .map((call) => call[1]?.body as FormData);
  const prepared = forms().at(-1)!;
  expect(prepared.get("intent")).toBe("validate");
  expect(prepared.get("model_key")).toBe(image.key);
  expect(prepared.get("source_asset_id")).toBeNull();
  expect(
    JSON.parse(String(prepared.get("attachment_manifest")))[0].reference_id,
  ).toBe("new-layout");
  expect(forms().some((form) => form.get("intent") === "submit")).toBe(false);
  await act(async () => {
    await result.current.actions.submitMedia("submit");
  });
  const submitted = forms().find((form) => form.get("intent") === "submit")!;
  expect(submitted.get("model_key")).toBe(image.key);
  expect(submitted.get("prompt")).toBe("Refine this arrangement");
  expect(String(submitted.get("options"))).toContain("png");
});

it("leaves the filled draft intact when Image is unavailable or a request is still being sent", () => {
  transport();
  filledDraft();
  const { result, unmount } = renderHook(() => useComposer([]));
  expect(
    result.current.actions.layerComposerAction.unavailableReason,
  ).toContain("Choose an enabled image model");
  expect(() =>
    result.current.actions.layerComposerAction.onStage(reference),
  ).toThrow("Choose an enabled image model");
  expect(result.current.state.modelKey).toBe(layers.key);
  expect(result.current.state.prompt).toBe("Keep my filled Layers draft");
  unmount();
  const next = renderHook(() => useComposer());
  act(() => next.result.current.actions.setBusyState("submit"));
  expect(() =>
    next.result.current.actions.layerComposerAction.onStage(reference),
  ).toThrow("Wait for the current request");
  expect(next.result.current.state.modelKey).toBe(layers.key);
});

it("stages with GPT as the available default when Nano Banana is absent and rejects an unavailable explicit choice", () => {
  const fetch = transport();
  const gpt = { ...image, key: "gpt-image-2.6", label: "GPT Image 2.6", studio_image_guidance: { mask: [], markup: [] } };
  const { result } = renderHook(() => useComposer([gpt]));
  const action = result.current.actions.layerComposerAction;
  expect(action.modelKey).toBe(gpt.key);
  expect(action.unavailableReason).toBeNull();
  expect(action.forModel?.(image.key).unavailableReason).toContain("Choose an enabled image model");
  expect(() => action.onStage(reference, false, "Keep the sail", image.key)).toThrow("Choose an enabled image model");
  expect(result.current.state.attachments).toHaveLength(0);
  act(() => action.onStage(reference, false, "Keep the sail"));
  expect(result.current.state.modelKey).toBe(gpt.key);
  expect(result.current.state.prompt).toBe("Keep the sail");
  expect(result.current.state.attachments[0].referenceId).toBe(reference.reference_id);
  expect(fetch).not.toHaveBeenCalled();
});
