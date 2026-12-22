// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useStudioComposer } from "./use-studio-composer";
import { readStudioComposerDraft, writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import type { MediaPreset, MediaModelSummary, MediaJob, MediaAsset, MediaReference } from "@/lib/types";
import { readDraftFiles, updateDraftFiles } from "@/lib/studio-composer-draft-files";
import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import { useStudioRestoreActions } from "./use-studio-restore-actions";
import { buildStudioRetryRestorePlan } from "@/lib/media-studio-helpers";

vi.mock("@/lib/studio-composer-draft-files", () => ({
  readDraftFiles: vi.fn(async () => new Map()),
  updateDraftFiles: vi.fn(async () => {}),
}));

const model = { key: "gpt-image-2-image-to-image", label: "GPT Image 2", generation_kind: "image", studio_exposed: true,
  task_modes: ["image_edit"], input_patterns: ["image_edit"], image_inputs: { required_min: 1, required_max: 16 },
  defaults: { quality: "low" }, options: { quality: { choices: ["low", "high"] } } } as MediaModelSummary;
const summary: MediaPreset = { preset_id: "older", key: "older", label: "Older preset", status: "active", source_kind: "custom",
  model_key: model.key, applies_to_models: [model.key], applies_to_task_modes: [], applies_to_input_patterns: [], image_input_policy: "required" };
const detail: MediaPreset = { ...summary, prompt_template: "Unit {{unit_code}}",
  input_schema_json: [{ key: "unit_code", label: "Unit Code", default_value: "AX-17", required: true }],
  input_slots_json: [{ key: "personal_reference", label: "Personal Reference", required: true }],
  default_options_json: { quality: "low" } };
const models = [model], empty: never[] = [];
const callbacks = { setOptimisticBatches: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), pollJob: vi.fn(), pollBatch: vi.fn(), showActivity: vi.fn(), refreshCreditBalance: vi.fn() };

function useComposer(presets: MediaPreset[], availableModels = models) {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(null);
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(null);
  return useStudioComposer({ models: availableModels, presets, prompts: empty, enhancementConfigs: empty, queueSettings: null, queuePolicies: empty,
    localBatches: empty, localAssets: empty, favoriteAssets: null, projectId: "project-1", sourceAssetId, setSourceAssetId,
    formMessage, setFormMessage, ...callbacks });
}

function savedDraft() {
  writeStudioComposerDraft({ modelKey: model.key, selectedPresetId: "older", selectedPromptIds: [], prompt: "Saved prompt",
    presetInputValues: { unit_code: "USER-42" }, presetSlotStates: { personal_reference: { assetId: "asset-1", previewUrl: "/existing.png", file: null } },
    optionValues: { quality: "high" }, attachments: [], outputCount: 1, sourceAssetId: null, stagedSourceAssetSnapshot: null, lastNanoPresetModelKey: model.key });
}

afterEach(() => {
  cleanup();
  writeStudioComposerDraft(null);
  vi.mocked(readDraftFiles).mockReset();
  vi.mocked(updateDraftFiles).mockReset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("keeps retained attachment URLs alive through attachment and slot edits, then releases them on unmount", () => {
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL { static revokeObjectURL = revoke; });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline test")));
  const { result, unmount } = renderHook(() => useComposer([]));
  const first = { id: "first", kind: "images" as const, role: null,
    file: new File(["first"], "first.png", { type: "image/png" }), previewUrl: "blob:first" };
  const second = { ...first, id: "second", previewUrl: "blob:second" };
  act(() => result.current.actions.setAttachments([first]));
  act(() => result.current.actions.setAttachments([first, second]));
  act(() => result.current.actions.setPresetSlotStates({}));
  expect(revoke).not.toHaveBeenCalled();
  act(() => result.current.actions.removeAttachment("second"));
  expect(revoke).toHaveBeenCalledWith("blob:second");
  expect(revoke).not.toHaveBeenCalledWith("blob:first");
  act(() => result.current.actions.setAttachments([{ ...first, previewUrl: "blob:replacement" }]));
  expect(revoke).toHaveBeenCalledWith("blob:first");
  expect(revoke).not.toHaveBeenCalledWith("blob:replacement");
  unmount();
  expect(revoke).toHaveBeenCalledWith("blob:replacement");
});

it("retains video while adding audio and releases audio when the model no longer supports it", () => {
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL { static revokeObjectURL = revoke; });
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline test")));
  const mediaModel = { ...model, video_inputs: { required_max: 3 }, audio_inputs: { required_max: 3 } };
  const videoModel = { ...mediaModel, key: "video-only", audio_inputs: { required_max: 0 } };
  const { result } = renderHook(() => useComposer([], [mediaModel, videoModel]));
  const video = { id: "video", kind: "videos" as const, role: null,
    file: new File(["video"], "test.mp4", { type: "video/mp4" }), previewUrl: "blob:video" };
  const audio = { id: "audio", kind: "audios" as const, role: null,
    file: new File(["audio"], "test.wav", { type: "audio/wav" }), previewUrl: "blob:audio" };
  act(() => result.current.actions.setAttachments([video]));
  act(() => result.current.actions.setAttachments([video, audio]));
  expect(revoke).not.toHaveBeenCalled();
  act(() => result.current.actions.setModelKey("video-only"));
  expect(result.current.state.attachments.map(item => item.id)).toEqual(["video"]);
  expect(revoke).toHaveBeenCalledWith("blob:audio");
  expect(revoke).not.toHaveBeenCalledWith("blob:video");
});

it("restores an older draft only after detail is available without erasing saved inputs/options", async () => {
  savedDraft();
  let resolve!: (response: Response) => void;
  const fetch = vi.fn().mockImplementation(() => new Promise<Response>(r => { resolve = r; }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useComposer([summary]));
  await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/control/media-presets/older", expect.anything()));
  expect(result.current.state.selectedPresetId).toBe("older");
  expect(result.current.derived.canSubmit).toBe(false);
  expect(readStudioComposerDraft()?.presetInputValues).toEqual({ unit_code: "USER-42" });
  await act(async () => resolve(Response.json({ ok: true, preset: detail })));
  await waitFor(() => expect(result.current.derived.structuredPresetTextFields[0]?.defaultValue).toBe("AX-17"));
  expect(result.current.state.presetInputValues).toEqual({ unit_code: "USER-42" });
  expect(result.current.state.presetSlotStates.personal_reference.assetId).toBe("asset-1");
  expect(result.current.state.optionValues.quality).toBe("high");
  expect(readStudioComposerDraft()?.selectedPresetId).toBe("older");
});

it("applies exact selected detail defaults without refetching or retaining the previous draft fields", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
  const { result } = renderHook(() => useComposer([summary]));
  act(() => result.current.actions.applyPresetSelection("older", { presetOverride: detail }));
  await waitFor(() => expect(result.current.derived.structuredPresetTextFields[0]?.defaultValue).toBe("AX-17"));
  expect(result.current.state.presetInputValues).toEqual({ unit_code: "AX-17" });
  expect(result.current.state.optionValues.quality).toBe("low");
  expect(fetch).not.toHaveBeenCalledWith("/api/control/media-presets/older", expect.anything());
});

const asset = { asset_id: "asset-1", generation_kind: "image", hero_thumb_url: "/existing.png" } as MediaAsset;
const job = { job_id: "job-1", model_key: model.key, resolved_preset_key: "older", project_id: "project-1", raw_prompt: "Original job prompt",
  resolved_options: { quality: "high" }, normalized_request: { preset_inputs_json: { unit_code: "JOB-99" }, preset_slot_values_json: { personal_reference: [{ asset_id: "asset-1" }] } } } as MediaJob;

function useRestore() {
  const composer = useComposer([summary]);
  const plan = buildStudioRetryRestorePlan({ job, models, presets: [summary], localAssets: [asset], favoriteAssets: null });
  const restore = useStudioRestoreActions({ selectedFailedJobRetryPlan: plan, selectedFailedJobPrimaryInput: null, selectedFailedJobReferenceInputs: [],
    selectedAssetJob: job, selectedAssetBatch: null, selectedAssetRevisionPlan: plan, models, presets: [summary], localAssets: [asset], favoriteAssets: null,
    selectedProjectId: "project-1", setSelectedProjectId: vi.fn(), studioHrefForProject: () => "/studio?project=project-1",
    setLocalAssets: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), restoreDependencies: {
      ...composer.actions, setSelectedFailedJobId: vi.fn(), setSelectedAssetId: vi.fn(), setSelectedMediaLightboxOpen: vi.fn(),
      setSelectedReferencePreview: vi.fn(), setFormMessage: vi.fn(), revealComposer: vi.fn(),
    } });
  return { composer, restore };
}

it("hydrates retry detail before rebuilding saved text and image-slot state", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, preset: detail })));
  const { result } = renderHook(useRestore);
  await act(async () => result.current.restore.retryFailedJobInStudio(job));
  await waitFor(() => expect(result.current.composer.state.presetSlotStates.personal_reference?.assetId).toBe("asset-1"));
  expect(result.current.composer.state.presetInputValues.unit_code).toBe("JOB-99");
  expect(result.current.composer.state.optionValues.quality).toBe("high");
  expect(result.current.composer.state.selectedPresetId).toBe("older");
});

it("hydrates revised job details before restoring its image slots and saved options", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("media-jobs") ? { ok: true, job } : { ok: true, preset: detail })));
  const { result } = renderHook(useRestore);
  await act(async () => result.current.restore.reviseSelectedAssetInStudio({ ...asset, job_id: job.job_id }));
  expect(result.current.composer.state.presetInputValues.unit_code).toBe("JOB-99");
  expect(result.current.composer.state.presetSlotStates.personal_reference.assetId).toBe("asset-1");
  expect(result.current.composer.state.optionValues.quality).toBe("high");
});

it("leaves the populated draft intact when retry detail cannot be hydrated", async () => {
  savedDraft();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 503 })));
  const { result } = renderHook(useRestore);
  await act(async () => result.current.restore.retryFailedJobInStudio(job));
  expect(result.current.composer.state.presetInputValues.unit_code).toBe("USER-42");
  expect(result.current.composer.state.presetSlotStates.personal_reference.assetId).toBe("asset-1");
  expect(result.current.composer.state.optionValues.quality).toBe("high");
  expect(readStudioComposerDraft()?.presetInputValues.unit_code).toBe("USER-42");
});

it("ignores a delayed draft detail after the user selects a different preset", async () => {
  savedDraft();
  let resolve!: (response: Response) => void;
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(r => { resolve = r; })));
  const { result } = renderHook(() => useComposer([summary]));
  const other = { ...detail, preset_id: "other", key: "other" };
  act(() => result.current.actions.applyPresetSelection("other", { presetOverride: other }));
  act(() => result.current.actions.setPresetInputValues({ unit_code: "NEW-USER" }));
  await act(async () => resolve(Response.json({ ok: true, preset: detail })));
  expect(result.current.state.selectedPresetId).toBe("other");
  expect(result.current.state.presetInputValues.unit_code).toBe("NEW-USER");
  expect(result.current.derived.currentPreset?.preset_id).toBe("other");
});

it("uses the new model defaults for an explicit model change", () => {
  const other = { ...model, key: "other", defaults: { quality: "medium" } };
  const { result } = renderHook(() => useComposer([], [model, other]));
  act(() => result.current.actions.setOptionValues({ quality: "high" }));
  act(() => result.current.actions.setModelKey("other"));
  expect(result.current.state.optionValues.quality).toBe("medium");
});

it.each([
  { name: "text fields", schema: detail.input_schema_json, slots: [], structured: true },
  { name: "image slots", schema: [], slots: detail.input_slots_json, structured: true },
  { name: "text fields and image slots", schema: detail.input_schema_json, slots: detail.input_slots_json, structured: true },
  { name: "empty input lists", schema: [], slots: [], structured: true },
  { name: "absent input lists", schema: undefined, slots: undefined, structured: false },
])("switches to a preset with $name without mixing structured and freeform inputs", ({ schema, slots, structured }) => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
  const next: MediaPreset = { ...detail, preset_id: "next", key: "next", prompt_template: "Next template",
    input_schema_json: schema, input_slots_json: slots };
  const selectionModels = [{ ...model, task_modes: ["text_to_image", "image_edit"],
    image_inputs: { required_min: 0, required_max: 16 } }];
  const { result } = renderHook(() => useComposer([detail, next], selectionModels));
  act(() => result.current.actions.applyPresetSelection("older"));
  act(() => {
    result.current.actions.setPrompt("Keep my prompt");
    result.current.actions.setPresetInputValues({ stale: "Previous value" });
    result.current.actions.setPresetSlotStates({ stale: { assetId: "old-slot", previewUrl: "/old.png", file: null } });
    result.current.actions.stageSourceAsset(asset);
    result.current.actions.setAttachments([{ id: "reference", kind: "images", role: "reference", file: null,
      previewUrl: "/reference.png", assetId: "reference-asset" }]);
  });
  act(() => result.current.actions.applyPresetSelection("next"));
  expect(result.current.state.selectedPresetId).toBe("next");
  expect(result.current.state.presetInputValues).toEqual(schema?.length ? { unit_code: "AX-17" } : {});
  expect(result.current.state.presetSlotStates).toEqual({});
  expect(result.current.state.prompt).toBe(structured ? "Keep my prompt" : "Next template");
  expect(result.current.state.attachments.map(attachment => attachment.assetId)).toEqual(structured ? [] : ["reference-asset"]);
  expect(result.current.derived.currentSourceAsset?.asset_id ?? null).toBe(structured ? null : "asset-1");
});

it("keeps the freeform prompt when the selected preset template is blank", () => {
  const next = { ...detail, input_schema_json: [], input_slots_json: [], prompt_template: "  " };
  const { result } = renderHook(() => useComposer([next]));
  act(() => result.current.actions.setPrompt("Keep my prompt"));
  act(() => result.current.actions.applyPresetSelection("older"));
  expect(result.current.state.prompt).toBe("Keep my prompt");
});

it("switches to a supported preferred model and applies that model's preset options", () => {
  const other = { ...model, key: "other" };
  const next = { ...detail, applies_to_models: [model.key, other.key], default_options_json: { quality: "high" } };
  const { result } = renderHook(() => useComposer([next], [model, other]));
  act(() => result.current.actions.applyPresetSelection("older", { preferredModelKey: other.key }));
  expect(result.current.state.modelKey).toBe("other");
  expect(result.current.state.selectedPresetId).toBe("older");
  expect(result.current.state.optionValues.quality).toBe("high");
});


it("keeps a fixed prompt in preset mode with no editable fields and retains generation options", () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
  const t2i = { ...model, key: "text-model", task_modes: ["text_to_image"], input_patterns: ["prompt_only"],
    image_inputs: { required_min: 0, required_max: 0 } };
  const fixed = { ...detail, model_key: t2i.key, applies_to_models: [t2i.key],
    prompt_template: "A red teapot in soft window light.", input_schema_json: [], input_slots_json: [] };
  const fixedPresets = [fixed], fixedModels = [t2i];
  const { result } = renderHook(() => useComposer(fixedPresets, fixedModels));
  act(() => result.current.actions.applyPresetSelection("older"));
  expect(result.current.derived.structuredPresetActive).toBe(true);
  expect(result.current.derived.structuredPresetTextFields).toEqual([]);
  expect(result.current.derived.structuredPresetPromptPreview).toBe("A red teapot in soft window light.");
  expect(result.current.derived.presetRequirementError).toBeNull();
  expect(result.current.derived.canSubmit).toBe(true);
  act(() => result.current.actions.setOptionValues({ quality: "high" }));
  expect(result.current.state.optionValues.quality).toBe("high");
});


it("validates the exact saved fixed prompt and preset identity with empty text values", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true, validation: {} }));
  vi.stubGlobal("fetch", fetch);
  const t2i = { ...model, key: "text-model", task_modes: ["text_to_image"], input_patterns: ["prompt_only"],
    image_inputs: { required_min: 0, required_max: 0 } };
  const fixed = { ...detail, model_key: t2i.key, applies_to_models: [t2i.key],
    prompt_template: "A red teapot in soft window light.", input_schema_json: [], input_slots_json: [] };
  const fixedPresets = [fixed], fixedModels = [t2i];
  const { result } = renderHook(() => useComposer(fixedPresets, fixedModels));
  act(() => result.current.actions.setPrompt("Unrelated old freeform text"));
  act(() => result.current.actions.applyPresetSelection("older"));
  await act(async () => { await result.current.actions.requestValidation(); });
  const [url, request] = fetch.mock.calls[0];
  expect(url).toBe("/api/control/media");
  expect(request.body.get("intent")).toBe("validate");
  expect(request.body.get("preset_id")).toBe("older");
  expect(request.body.get("prompt")).toBe("A red teapot in soft window light.");
  expect(request.body.get("preset_inputs_json")).toBe("{}");
});

it("keeps required image slots for fixed prompts and still requires existing editable field values", () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
  const fixed = { ...detail, prompt_template: "Use [[personal_reference]] as the teapot source.", input_schema_json: [] };
  const testPresets = [fixed, { ...detail, preset_id: "editable", key: "editable" }];
  const { result } = renderHook(() => useComposer(testPresets));
  act(() => result.current.actions.applyPresetSelection("older"));
  expect(result.current.derived.structuredPresetActive).toBe(true);
  expect(result.current.derived.presetRequirementError).toContain("requires the image slot Personal Reference");
  expect(result.current.derived.canSubmit).toBe(false);
  act(() => result.current.actions.setPresetSlotStates({ personal_reference: { assetId: "asset-1", previewUrl: "/existing.png", file: null } }));
  expect(result.current.derived.presetRequirementError).toBeNull();
  act(() => result.current.actions.applyPresetSelection("editable"));
  act(() => result.current.actions.setPresetInputValues({ unit_code: "" }));
  expect(result.current.derived.presetRequirementError).toContain("requires the text field Unit Code");
  expect(result.current.derived.canSubmit).toBe(false);
});


it.each(["requires_image", "requires_video", "requires_audio"] as const)("retains legacy %s requirements when a preset has no named input slots", (requirement) => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Unexpected fetch")));
  const legacyModel = { ...model, task_modes: ["text_to_image", "image_edit"], image_inputs: { required_min: 0, required_max: 16 } };
  const legacy = { ...detail, input_schema_json: [], input_slots_json: [], prompt_template: "A red teapot.", [requirement]: true };
  const legacyPresets = [legacy], legacyModels = [legacyModel];
  const { result } = renderHook(() => useComposer(legacyPresets, legacyModels));
  act(() => result.current.actions.applyPresetSelection("older"));
  expect(result.current.derived.structuredPresetActive).toBe(false);
  expect(result.current.derived.presetRequirementError).toBeTruthy();
  expect(result.current.derived.canSubmit).toBe(false);
});


const outputModels: MediaModelSummary[] = [{
  ...model,
  key: "image-output-fixture",
  input_patterns: ["prompt_only"],
  task_modes: ["text_to_image"],
  image_inputs: { required_min: 0, required_max: 0 },
  defaults: {},
  studio_dynamic_options: [
    { key: "output_format", type: "enum", allowed: ["png", "gif"], default: "gif" },
    { key: "frame_duration_ms", type: "int_range", min: 20, max: 2000, default: 200,
      ui_visible_when: { output_format: "gif" } },
  ],
}];

it("retains validation when clearing a field leaves its effective default unchanged", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ ok: true, validation: { state: "ready" } }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useComposer([], outputModels));
  act(() => result.current.actions.setPrompt("A circle"));
  await waitFor(() => expect(result.current.derived.validationReady).toBe(true));
  expect(result.current.derived.requestOptions).toEqual({ output_format: "gif", frame_duration_ms: 200 });

  act(() => result.current.actions.updateOption("frame_duration_ms", ""));
  expect(result.current.state.optionValues.frame_duration_ms).toBe("");
  expect(result.current.derived.validationReady).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("replaces a pending validation when the composer switches output modes", async () => {
  let finishPrevious!: (response: Response) => void;
  const fetch = vi.fn()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishPrevious = resolve; }))
    .mockResolvedValueOnce(Response.json({ ok: true, validation: { state: "ready" } }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(() => useComposer([], outputModels));
  act(() => result.current.actions.setPrompt("A circle"));
  let previousValidation!: ReturnType<typeof result.current.actions.requestValidation>;
  act(() => { previousValidation = result.current.actions.requestValidation(); });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

  act(() => result.current.actions.updateOption("output_format", "png"));
  await act(async () => {
    finishPrevious(Response.json({ ok: true, validation: { state: "ready" } }));
    await previousValidation;
  });
  await expect(previousValidation).resolves.toBeNull();
  await waitFor(() => expect(result.current.derived.validationReady).toBe(true));
  const body = fetch.mock.calls[1][1].body as FormData;
  expect(JSON.parse(String(body.get("options")))).toEqual({ output_format: "png" });
});

const seedanceFast = {
  key: "seedance-2.0-fast",
  label: "Seedance 2.0 Fast",
  generation_kind: "video",
  input_patterns: [
    "prompt_only",
    "single_image",
    "first_last_frames",
    "multimodal_reference",
  ],
  image_inputs: { required_max: 9 },
  video_inputs: { required_max: 3 },
  audio_inputs: { required_max: 3 },
} as MediaModelSummary;
const switchingModels = [model, seedanceFast];
const editorReferences = ["deer", "robot-gif", "robot"];
const sourceId = "gallery-dragon";

function stageImageEditorInputs(composer: ReturnType<typeof useComposer>) {
  composer.actions.setPrompt("Keep the same arrangement.");
  composer.actions.stageSourceAsset({ ...asset, asset_id: sourceId });
  for (const id of editorReferences) {
    composer.actions.addReferenceMediaAsAttachment({
      reference_id: id,
      kind: "image",
      thumb_url: `/${id}.png`,
    } as MediaReference);
  }
}

function addSeedanceImage(
  composer: ReturnType<typeof useComposer>,
  referenceId: string,
  role: "first_frame" | "last_frame" | "reference",
) {
  composer.actions.addReferenceMediaAsAttachment(
    { reference_id: referenceId, kind: "image" } as MediaReference,
    { role },
  );
}

function mockMediaValidation() {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({ ok: true, validation: { state: "ready" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return () => fetchMock.mock.lastCall?.[1]?.body as FormData;
}

function inputManifest(body: FormData) {
  return JSON.parse(String(body.get("attachment_manifest"))) as {
    role: string | null;
    reference_id: string;
  }[];
}

it("restores the gallery source first and keeps the three image references in order after switching through Seedance", async () => {
  const lastRequest = mockMediaValidation();
  const { result } = renderHook(() => useComposer([], switchingModels));
  act(() => stageImageEditorInputs(result.current));
  act(() => result.current.actions.setModelKey(seedanceFast.key));
  act(() => result.current.actions.setModelKey(model.key));

  expect(result.current.derived.currentSourceAsset?.asset_id).toBe(sourceId);
  expect(result.current.derived.stagedImageCount).toBe(4);
  await act(async () => {
    await result.current.actions.requestValidation();
  });
  expect(lastRequest().getAll("source_asset_id")).toEqual([sourceId]);
  expect(
    inputManifest(lastRequest()).map(({ reference_id }) => reference_id),
  ).toEqual(editorReferences);
});

it("keeps editor inputs out of Seedance frame payloads and resumes them from the saved draft", async () => {
  const lastRequest = mockMediaValidation();
  const { result, unmount } = renderHook(() =>
    useComposer([], switchingModels),
  );
  act(() => stageImageEditorInputs(result.current));
  act(() => result.current.actions.setModelKey(seedanceFast.key));

  expect(result.current.derived.effectiveSeedanceMode).toBe("prompt_only");
  act(() => addSeedanceImage(result.current, "opening", "first_frame"));
  act(() => addSeedanceImage(result.current, "ending", "last_frame"));
  expect(result.current.derived.effectiveSeedanceMode).toBe(
    "first_last_frames",
  );
  await act(async () => {
    await result.current.actions.requestValidation();
  });
  expect(lastRequest().has("source_asset_id")).toBe(false);
  expect(inputManifest(lastRequest())).toMatchObject([
    { role: "first_frame", reference_id: "opening" },
    { role: "last_frame", reference_id: "ending" },
  ]);

  unmount();
  window.__mediaStudioComposerDraft = null;
  const restored = renderHook(() => useComposer([], switchingModels));
  expect(
    restored.result.current.derived.seedanceFirstFrameAttachment?.referenceId,
  ).toBe("opening");
  act(() => restored.result.current.actions.setModelKey(model.key));
  await act(async () => {
    await restored.result.current.actions.requestValidation();
  });
  expect(lastRequest().getAll("source_asset_id")).toEqual([sourceId]);
  expect(
    inputManifest(lastRequest()).map(({ reference_id }) => reference_id),
  ).toEqual(editorReferences);
});

it("keeps a late image reference replacement preview alive while Seedance is active", async () => {
  let finishFetch!: (response: Response) => void;
  vi.stubGlobal(
    "fetch",
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finishFetch = resolve;
        }),
    ),
  );
  const revoke = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 0, height: 0 })),
  );
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:replacement";
      static revokeObjectURL = revoke;
    },
  );
  const { result } = renderHook(() => useComposer([], switchingModels));
  act(() => stageImageEditorInputs(result.current));
  const replacing = result.current.actions.addGalleryAssetAsAttachment(
    {
      ...asset,
      asset_id: "replacement",
      hero_original_url: "/files/replacement.png",
    },
    null,
    ["images"],
    { replaceAttachmentId: result.current.state.attachments[0].id },
  );
  act(() => result.current.actions.setModelKey(seedanceFast.key));
  await act(async () => {
    finishFetch(
      new Response("replacement", { headers: { "Content-Type": "image/png" } }),
    );
    await replacing;
  });
  expect(result.current.state.attachments).toEqual([]);
  act(() => result.current.actions.setModelKey(model.key));
  expect(result.current.state.attachments[0]?.previewUrl).toBe(
    "blob:replacement",
  );
  expect(revoke).not.toHaveBeenCalledWith("blob:replacement");
});

it("uses Seedance reference capacity without editor images and blocks mixed frame and reference requests", async () => {
  const lastRequest = mockMediaValidation();
  const { result } = renderHook(() => useComposer([], switchingModels));
  act(() => stageImageEditorInputs(result.current));
  act(() => result.current.actions.setModelKey(seedanceFast.key));
  const references = Array.from(
    { length: 9 },
    (_, index) => `reference-${index}`,
  );
  act(() => {
    for (const reference of references)
      addSeedanceImage(result.current, reference, "reference");
  });
  act(() => addSeedanceImage(result.current, "over-capacity", "reference"));
  expect(
    result.current.derived.seedanceReferenceImages.map(
      ({ referenceId }) => referenceId,
    ),
  ).toEqual(references);

  act(() => addSeedanceImage(result.current, "opening", "first_frame"));
  await act(async () => {
    await result.current.actions.submitMedia("submit");
  });
  expect(lastRequest()).toBeUndefined();
  const opening = result.current.derived.seedanceFirstFrameAttachment;
  if (!opening) throw new Error("Expected a staged start frame");
  act(() => result.current.actions.removeAttachment(opening.id));

  await act(async () => {
    await result.current.actions.requestValidation();
  });
  expect(lastRequest().get("task_mode")).toBe("reference_to_video");
  expect(lastRequest().has("source_asset_id")).toBe(false);
  expect(
    inputManifest(lastRequest()).map(({ reference_id, role }) => [
      reference_id,
      role,
    ]),
  ).toEqual(references.map((reference) => [reference, "reference"]));
});

it("restores applied gallery guidance and temporary references after reloading in Seedance", async () => {
  mockFileStorage();
  const guide = { source: `asset:${sourceId}`, revision: "rectangle-1" };
  const supported = { ...model, studio_image_guidance: { markup: [] } };
  const availableModels = [supported, seedanceFast];
  const fetchMock = vi.fn<typeof fetch>(async (input) =>
    String(input).startsWith("/api/control/image-guidance/")
      ? Response.json({ draft: { ...guide, mode: "markup", marks: [] } })
      : Response.json({ ok: true, validation: { state: "ready" } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { result, unmount } = renderHook(() => useComposer([], availableModels));
  act(() => {
    stageStandardDraftFiles(result.current);
    result.current.actions.stageSourceAsset({
      ...asset,
      asset_id: sourceId,
      hero_original_url: "/files/gallery-dragon.png",
    });
  });
  const source = result.current.derived.imageGuidance.firstImage;
  if (!source) throw new Error("Expected the editable gallery source");
  await act(async () => result.current.derived.imageGuidance.open(source));
  await act(async () =>
    result.current.derived.imageGuidance.apply({
      sourceId: source.id,
      mode: "markup",
      marks: [],
      png: new Blob(["markup"], { type: "image/png" }),
    }),
  );
  expect(result.current.derived.imageGuidance.guidance).toMatchObject(guide);
  act(() => result.current.actions.setModelKey(seedanceFast.key));
  await act(async () => {
    await result.current.actions.requestValidation();
  });
  const validated = () =>
    fetchMock.mock.calls
      .filter(([url]) => url === "/api/control/media")
      .at(-1)?.[1]?.body as FormData;
  expect(validated().get("task_mode")).toBe("text_to_video");
  expect(validated().has("image_guidance")).toBe(false);

  act(() => result.current.actions.setModelKey(model.key));
  await act(async () => {
    await result.current.actions.requestValidation();
  });
  expect(JSON.parse(String(validated().get("image_guidance")))).toEqual(guide);

  act(() => result.current.actions.setModelKey(seedanceFast.key));
  const restored = reloadComposer(unmount, availableModels);
  act(() => restored.result.current.actions.setModelKey(model.key));

  await waitFor(() => {
    const { attachments } = restored.result.current.state;
    expect(attachments[1]?.file?.name).toBe("gallery-inline-deer.png");
    expect(restored.result.current.derived.imageGuidance.guidance).toMatchObject(guide);
  });
});

function temporaryReference(
  id: string,
  kind: AttachmentRecord["kind"] = "images",
  role: AttachmentRecord["role"] = null,
): AttachmentRecord {
  const media = {
    images: ["png", "image/png"],
    videos: ["mp4", "video/mp4"],
    audios: ["wav", "audio/wav"],
  };
  const [extension, type] = media[kind];
  return {
    id,
    kind,
    role,
    file: new File([id], `${id}.${extension}`, { type, lastModified: 123 }),
    previewUrl: `blob:original-${id}`,
    width: 640,
    height: 480,
    durationSeconds: 2,
  };
}

function mockFileStorage() {
  const files = new Map<string, File>();
  const read = vi.mocked(readDraftFiles);
  const update = vi.mocked(updateDraftFiles);
  read.mockImplementation(
    async (ids) => new Map([...files].filter(([id]) => ids.includes(id))),
  );
  update.mockImplementation(async (added, removed) => {
    added.forEach((file, id) => files.set(id, file));
    removed.forEach((id) => files.delete(id));
  });
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = (file: File) => `blob:restored-${file.name}`;
      static revokeObjectURL = () => {};
    },
  );
  return { files, read, update };
}

function reloadComposer(unmount: () => void, availableModels = switchingModels) {
  unmount();
  delete window.__mediaStudioComposerDraft;
  return renderHook(() => useComposer([], availableModels));
}

function stageStandardDraftFiles(composer: ReturnType<typeof useComposer>) {
  stageImageEditorInputs(composer);
  composer.actions.setAttachments((current) => [
    ...current.slice(0, 1),
    temporaryReference("gallery-inline-deer"),
    ...current.slice(1),
  ]);
}

function stageSeedanceFiles(composer: ReturnType<typeof useComposer>) {
  composer.actions.setAttachments([
    temporaryReference("scene", "videos", "reference"),
    temporaryReference("sound", "audios", "reference"),
  ]);
}

it("restores the gallery source and ordered file references in both composers after reload", async () => {
  const { files, update } = mockFileStorage();
  const lastRequest = mockMediaValidation();
  const mounted = renderHook(() => useComposer([], switchingModels));
  act(() => stageStandardDraftFiles(mounted.result.current));
  act(() => mounted.result.current.actions.setModelKey(seedanceFast.key));
  act(() => stageSeedanceFiles(mounted.result.current));

  const writes = update.mock.calls.length;
  const restored = reloadComposer(mounted.unmount);
  await waitFor(() =>
    expect(restored.result.current.state.attachments).toMatchObject([
      {
        id: "scene",
        role: "reference",
        kind: "videos",
        durationSeconds: 2,
        previewUrl: "blob:restored-scene.mp4",
      },
      {
        id: "sound",
        role: "reference",
        kind: "audios",
        previewUrl: "blob:restored-sound.wav",
      },
    ]),
  );
  await act(async () => restored.result.current.actions.requestValidation());
  expect(lastRequest().has("source_asset_id")).toBe(false);
  expect(inputManifest(lastRequest())).toMatchObject([
    { id: "scene", role: "reference", has_file: true },
    { id: "sound", role: "reference", has_file: true },
  ]);
  expect(lastRequest().getAll("attachments")).toMatchObject([
    { name: "scene.mp4" },
    { name: "sound.wav" },
  ]);

  act(() => restored.result.current.actions.setModelKey(model.key));
  expect(restored.result.current.derived.currentSourceAsset?.asset_id).toBe(
    sourceId,
  );
  expect(
    restored.result.current.state.attachments.map(
      ({ referenceId, file }) => referenceId ?? file?.name,
    ),
  ).toEqual(["deer", "gallery-inline-deer.png", "robot-gif", "robot"]);
  expect(restored.result.current.state.attachments[1]).toMatchObject({
    id: "gallery-inline-deer",
    file: {
      name: "gallery-inline-deer.png",
      type: "image/png",
      lastModified: 123,
    },
    previewUrl: "blob:restored-gallery-inline-deer.png",
    width: 640,
    height: 480,
  });
  expect(files.size).toBe(3);
  expect(update).toHaveBeenCalledTimes(writes);
  expect(
    vi.mocked(fetch).mock.calls.every(([url]) => url === "/api/control/media"),
  ).toBe(true);
});

it.each(["remove", "clear"] as const)(
  "does not resurrect files after %s while a reload read is pending",
  async (action) => {
    const { files, read } = mockFileStorage();
    const lastRequest = mockMediaValidation();
    const mounted = renderHook(() => useComposer([], switchingModels));
    act(() => stageStandardDraftFiles(mounted.result.current));
    act(() => mounted.result.current.actions.setModelKey(seedanceFast.key));
    act(() => stageSeedanceFiles(mounted.result.current));
    const staleFiles = new Map(files);
    let finishRead!: (files: Map<string, File>) => void;
    read.mockReturnValueOnce(
      new Promise((resolve) => {
        finishRead = resolve;
      }),
    );

    const restored = reloadComposer(mounted.unmount);
    expect(restored.result.current.derived.canSubmit).toBe(false);
    await act(async () => restored.result.current.actions.requestValidation());
    expect(lastRequest()).toBeUndefined();
    act(() => {
      if (action === "remove")
        restored.result.current.actions.removeAttachment("scene");
      else restored.result.current.actions.clearComposer();
    });
    await act(async () => finishRead(staleFiles));

    const reloadedAgain = reloadComposer(restored.unmount);
    await waitFor(() => {
      expect(
        reloadedAgain.result.current.state.attachments.map(({ id }) => id),
      ).toEqual(action === "remove" ? ["sound"] : []);
    });
    act(() => reloadedAgain.result.current.actions.setModelKey(model.key));
    await waitFor(() => {
      expect(
        reloadedAgain.result.current.state.attachments
          .map(({ file }) => file?.name)
          .filter(Boolean),
      ).toEqual(action === "remove" ? ["gallery-inline-deer.png"] : []);
    });
    expect(files.has("scene")).toBe(false);
    expect(files.size).toBe(action === "remove" ? 2 : 0);
  },
);

it("keeps a staged file usable and reports when it cannot be saved or restored", async () => {
  const { update } = mockFileStorage();
  update.mockRejectedValueOnce(new Error("Storage unavailable"));
  mockMediaValidation();
  const mounted = renderHook(() => useComposer([], switchingModels));
  act(() => stageStandardDraftFiles(mounted.result.current));

  await waitFor(() =>
    expect(mounted.result.current.state.floatingComposerStatus?.text).toContain("could not be saved"),
  );
  expect(mounted.result.current.state.attachments[1].file?.name).toBe(
    "gallery-inline-deer.png",
  );

  const restored = reloadComposer(mounted.unmount);
  await waitFor(() =>
    expect(restored.result.current.state.floatingComposerStatus?.text).toContain("could not be restored"),
  );
  expect(
    restored.result.current.state.attachments.map(
      ({ referenceId }) => referenceId,
    ),
  ).toEqual(editorReferences);
  expect(restored.result.current.derived.currentSourceAsset?.asset_id).toBe(
    sourceId,
  );
});

it("persists reference removal before the saved preset details finish loading", async () => {
  const { files } = mockFileStorage();
  const fetchMock = vi.fn<typeof fetch>().mockImplementation((url) => {
    if (url === "/api/control/media-presets/older") {
      return new Promise<Response>(() => {});
    }
    return Promise.resolve(Response.json({ ok: true, validation: { state: "ready" } }));
  });
  vi.stubGlobal("fetch", fetchMock);
  savedDraft();
  const draft = readStudioComposerDraft();
  if (!draft) throw new Error("Expected saved preset draft");
  writeStudioComposerDraft({ ...draft, attachments: [temporaryReference("old")] });

  delete window.__mediaStudioComposerDraft;
  const restored = renderHook(() => useComposer([summary]));
  await waitFor(() => {
    expect(fetchMock).toHaveBeenCalledWith("/api/control/media-presets/older", expect.anything());
    expect(restored.result.current.state.attachments[0]?.file?.name).toBe("old.png");
  });
  act(() => restored.result.current.actions.removeAttachment("old"));
  restored.unmount();

  delete window.__mediaStudioComposerDraft;
  expect(readStudioComposerDraft()?.attachments).toEqual([]);
  expect(readStudioComposerDraft()?.presetInputValues).toEqual({ unit_code: "USER-42" });
  expect(files.size).toBe(0);
});

it("removes saved file bytes even when the browser rejects session manifest updates", async () => {
  const { files } = mockFileStorage();
  mockMediaValidation();
  const mounted = renderHook(() => useComposer([], switchingModels));
  act(() => stageStandardDraftFiles(mounted.result.current));
  expect(files.has("gallery-inline-deer")).toBe(true);
  const unavailable = () => { throw new Error("Session storage unavailable"); };
  const storage = window.sessionStorage;
  const setItem = vi.fn(unavailable);
  const removeItem = vi.fn(unavailable);
  // Intercept the storage actually read by Composer.
  const sessionStorage = vi.spyOn(window, "sessionStorage", "get").mockReturnValue({
    getItem: storage.getItem.bind(storage),
    setItem,
    removeItem,
  } as unknown as Storage);

  await act(async () => mounted.result.current.actions.removeAttachment("gallery-inline-deer"));
  expect(setItem).toHaveBeenCalledWith("media-studio:composer-draft", expect.any(String));
  expect(removeItem).toHaveBeenCalledWith("media-studio:composer-draft");
  expect(mounted.result.current.state.floatingComposerStatus).toMatchObject({
    showInExpandedMobile: true,
    text: expect.stringContaining("could not be saved"),
  });
  expect(files.has("gallery-inline-deer")).toBe(false);
  sessionStorage.mockRestore();

  const restored = reloadComposer(mounted.unmount);
  await waitFor(() =>
    expect(restored.result.current.state.attachments.map(({ referenceId }) => referenceId))
      .toEqual(editorReferences),
  );
});

it("shows a failed file write after another reference finishes saving", async () => {
  vi.useFakeTimers();
  const { update } = mockFileStorage();
  mockMediaValidation();
  const failed = Promise.withResolvers<void>();
  const slow = Promise.withResolvers<void>();
  update.mockReturnValueOnce(failed.promise).mockReturnValueOnce(slow.promise);
  const { result } = renderHook(() => useComposer([], switchingModels));

  act(() => stageStandardDraftFiles(result.current));
  act(() => result.current.actions.setAttachments((current) => [
    ...current,
    temporaryReference("second-write"),
  ]));
  await act(async () => failed.reject(new Error("Storage unavailable")));
  await act(async () => vi.advanceTimersByTimeAsync(8100));
  expect(result.current.state.draftReferenceStatus?.text).toContain("Saving");

  await act(async () => slow.resolve());
  expect(result.current.state.draftReferenceStatus?.text).toContain("could not be saved");
  await act(async () => vi.advanceTimersByTimeAsync(8100));
  expect(result.current.state.draftReferenceStatus).toBeNull();
});


it("routes Nano Banana 3 through ordered images and retains video links across draft reload", async () => {
  const nb3 = { key: "nano-banana-3", label: "Nano Banana 3", generation_kind: "image", studio_exposed: true,
    task_modes: ["text_to_image", "image_edit"], input_patterns: ["prompt_only", "image_edit", "multimodal_reference"],
    image_inputs: { required_min: 0, required_max: 14 }, video_inputs: { required_min: 0, required_max: 1 },
    options: { resolution: { type: "enum", allowed: ["1K", "2K", "4K", "8K"], default: "1K" } } } as MediaModelSummary;
  const fetchMock = vi.fn(async () => Response.json({ ok: true, validation: { validation: { state: "ready" } } }));
  vi.stubGlobal("fetch", fetchMock);
  const mounted = renderHook(() => useComposer([], [nb3]));
  await waitFor(() => expect(mounted.result.current.derived.currentModel?.key).toBe(nb3.key));
  expect(mounted.result.current.derived.composerInputRail).toBe("multi-image");
  act(() => {
    mounted.result.current.actions.setPrompt("A still guided by these references");
    mounted.result.current.actions.setAttachments([
      { id: "second", kind: "images", file: null, referenceId: "second", previewUrl: "/second.png" },
      { id: "first", kind: "images", file: null, referenceId: "first", previewUrl: "/first.png" },
      { id: "clip", kind: "videos", file: null, previewUrl: null, remoteUrl: "https://youtu.be/abcdefghijk" },
    ]);
  });
  expect(mounted.result.current.derived.missingRequiredInputError).toBeNull();
  await act(async () => { await mounted.result.current.actions.submitMedia("validate"); });
  const requestCall = fetchMock.mock.calls.at(-1) as unknown as [string, { body: FormData }];
  const manifest = JSON.parse(String(requestCall[1].body.get("attachment_manifest")));
  expect(manifest.map((item: { id: string }) => item.id)).toEqual(["second", "first", "clip"]);
  expect(manifest[2].url).toBe("https://youtu.be/abcdefghijk");
  mounted.unmount();
  const restored = renderHook(() => useComposer([], [nb3]));
  await waitFor(() => expect(restored.result.current.state.attachments).toHaveLength(3));
  expect(restored.result.current.state.attachments.map(({ id }) => id)).toEqual(["second", "first", "clip"]);
  expect(restored.result.current.state.attachments[2].remoteUrl).toBe("https://youtu.be/abcdefghijk");
});


it("routes HappyWan resolution to the billed key and preserves ordered references through downshift", () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline test")));
  const standard = { ...seedanceFast, key: "happywan", label: "HappyWan", options: {
    resolution: { type: "enum", allowed: ["480P", "720P", "1080P"], default: "1080P" },
    duration: { type: "int_range", allowed: [-1], min: 2, max: 45, default: -1, required: true },
    aspect_ratio: { type: "enum", allowed: ["adaptive", "16:9"], default: "adaptive" },
    output_format: { type: "enum", allowed: ["mp4", "mov"], default: "mp4" },
  } } as MediaModelSummary;
  const prime = { ...standard, key: "happywan-prime", label: "HappyWan Prime", options: {
    ...standard.options, resolution: { type: "enum", allowed: ["480P", "720P", "1080P", "4K"], default: "1080P" },
    aspect_ratio: { type: "enum", allowed: ["adaptive", "16:9", "UHD", "DCI"], default: "adaptive" },
    dynamic_range: { type: "enum", allowed: ["sdr", "hdr"], default: "sdr" },
  } } as MediaModelSummary;
  const { result } = renderHook(() => useComposer([], [standard, prime]));
  act(() => result.current.actions.setModelKey("happywan"));
  expect(result.current.state.optionValues.resolution).toBe("720P");
  act(() => { addSeedanceImage(result.current, "first", "reference"); addSeedanceImage(result.current, "second", "reference"); });
  act(() => result.current.actions.updateOption("duration", 5));
  act(() => result.current.actions.updateOption("output_format", "mov"));
  act(() => result.current.actions.updateOption("resolution", "prime:4K"));
  expect(result.current.state.modelKey).toBe("happywan-prime");
  expect(result.current.state.optionValues.resolution).toBe("4K");
  expect(result.current.state.optionValues.duration).toBe(5);
  expect(result.current.state.optionValues.output_format).toBe("mp4");
  act(() => { result.current.actions.updateOption("dynamic_range", "hdr"); result.current.actions.updateOption("aspect_ratio", "UHD"); });
  act(() => result.current.actions.updateOption("resolution", "prime:720P"));
  expect(result.current.state.modelKey).toBe("happywan-prime");
  expect(result.current.state.optionValues.duration).toBe(5);
  expect(result.current.state.optionValues.dynamic_range).not.toBe("hdr");
  expect(result.current.state.optionValues.aspect_ratio).toBe("adaptive");
  act(() => result.current.actions.updateOption("resolution", "720P"));
  expect(result.current.state.modelKey).toBe("happywan");
  expect(result.current.state.optionValues.duration).toBe(5);
  expect(result.current.state.optionValues.dynamic_range).toBeUndefined();
  expect(result.current.state.optionValues.aspect_ratio).toBe("adaptive");
  expect(result.current.state.attachments.map((item) => [item.referenceId, item.role])).toEqual([["first", "reference"], ["second", "reference"]]);
  act(() => result.current.actions.updateOption("resolution", "prime:720P"));
  expect(result.current.state.modelKey).toBe("happywan-prime");
  expect(result.current.state.optionValues.resolution).toBe("720P");
});
