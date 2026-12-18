// @vitest-environment jsdom
import { createRef, useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioComposerControls } from "./studio-composer-controls";
import { StudioPromptComposerBody } from "./studio-prompt-composer-body";
import { useStudioComposer } from "@/hooks/studio/use-studio-composer";
import { studioComposerModelChoice } from "@/hooks/studio/use-studio-shell-catalog";
import { writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import { upscaleInputError } from "@/lib/studio-upscale";
import { resolveStudioOptions } from "@/lib/studio-options";
import { deriveStudioModelSupport } from "@/lib/studio-model-support";
import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

vi.mock("@/lib/studio-composer-draft-files", () => ({
  readDraftFiles: vi.fn(async () => new Map()), updateDraftFiles: vi.fn(async () => {}),
}));
const entries: Array<[string, Record<string, unknown>]> = [
  ["resolution", { label: "Resolution", type: "enum", allowed: ["2K", "4K", "8K"], default: "2K" }],
  ["output_format", { label: "File format", type: "enum", allowed: ["auto", "jpeg", "png", "webp"], default: "auto",
    ui_choice_labels: { auto: "Auto", jpeg: "JPEG", png: "PNG", webp: "WebP" } }],
];
const upscale = { key: "nano-banana-3-upscale", label: "Nano Banana 3 Upscale", generation_kind: "image", studio_exposed: true,
  task_modes: ["image_edit"], input_patterns: ["single_image"], image_inputs: { required_min: 1, required_max: 1 },
  video_inputs: { required_max: 0 }, audio_inputs: { required_max: 0 },
  prompt: { required: false, enhancement_supported: false }, input_constraints: { image_max_mb: 50 },
  studio_dynamic_options: entries.map(([key, schema]) => ({ key, ...schema })) } as MediaModelSummary;
const textModel = { key: "text-model", label: "Text image", studio_exposed: true, generation_kind: "image",
  input_patterns: ["prompt_only"], task_modes: ["text_to_image"], image_inputs: { required_max: 0 } } as MediaModelSummary;
const source = { asset_id: "source", created_at: "2026-12-13", generation_kind: "image", width: 800, height: 400,
  hero_original_path: "outputs/source.png" } as MediaAsset;
const empty: never[] = [];
const models = [textModel, upscale];
const callbacks = { setOptimisticBatches: vi.fn(), setLocalJobs: vi.fn(), upsertBatch: vi.fn(), pollJob: vi.fn(), pollBatch: vi.fn(), showActivity: vi.fn(), refreshCreditBalance: vi.fn() };

function useComposer() {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(null);
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(null);
  return useStudioComposer({ models, presets: empty, prompts: empty, enhancementConfigs: empty, queueSettings: null,
    queuePolicies: [{ model_key: upscale.key, enabled: true, max_outputs_per_run: 6 }], localBatches: empty, localAssets: empty,
    favoriteAssets: null, projectId: null, sourceAssetId, setSourceAssetId, formMessage, setFormMessage, ...callbacks });
}

afterEach(() => { cleanup(); writeStudioComposerDraft(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows upscale under Images and keeps an unknown empty-pattern card hidden", () => {
  expect(studioComposerModelChoice(upscale).groupLabel).toBe("Images");
  expect(studioComposerModelChoice(upscale).label).toBe("Nano Banana 3 Upscale");
  expect(deriveStudioModelSupport(upscale).exposed).toBe(true);
  expect(deriveStudioModelSupport({ ...upscale, key: "unknown-card", input_patterns: [] }).exposed).toBe(false);
});

it("uses clear closed labels and offers all resolution and format choices", () => {
  function Controls() {
    const [open, setOpen] = useState<string | null>(null);
    return <StudioComposerControls structuredPresetActive={false} openPicker={open} modelKey={upscale.key}
      onOpenPickerChange={setOpen} onOptionChange={vi.fn()} modelMaxOutputs={1} outputCount={1} onOutputCountChange={vi.fn()}
      compactOptionEntries={entries} optionValues={{}} canSubmit={false} generateButtonLabel="Upscale" />;
  }
  render(<Controls />);
  fireEvent.click(screen.getByRole("button", { name: "Resolution: 2K" }));
  for (const name of ["2K", "4K", "8K"]) expect(screen.getByTestId(`studio-picker-option-resolution-${name}`).textContent).toContain(name);
  fireEvent.click(screen.getByRole("button", { name: "Format: Auto" }));
  for (const [value, name] of [["auto", "Auto"], ["jpeg", "JPEG"], ["png", "PNG"], ["webp", "WebP"]])
    expect(screen.getByTestId(`studio-picker-option-output_format-${value}`).textContent).toContain(name);
  expect(screen.queryByRole("button", { name: /aspect ratio/i })).toBeNull();
  expect(screen.queryByRole("button", { name: /outputs/i })).toBeNull();
  expect(resolveStudioOptions(upscale, {}, null, "single_image").options).toEqual({ resolution: "2K", output_format: "auto" });
});

it("hides prompt and enhancement controls for upscale and restores the authored prompt", () => {
  const props = { promptInputRef: createRef<HTMLTextAreaElement>(), prompt: "Keep my text draft", multiShotsEnabled: false,
    promptReferencePickerOpen: false, promptReferenceChoices: [], promptReferenceActiveIndex: 0, enhanceEnabledForModel: true,
    enhanceConfiguredForModel: true, enhanceHasSavedSystemPrompt: true, onPromptChange: vi.fn(), onPromptFocusChange: vi.fn(),
    onPromptReferenceDismissedChange: vi.fn(), onPromptCursorSync: vi.fn(), onPromptReferenceActiveIndexChange: vi.fn(),
    onApplyPromptReferenceChoice: vi.fn(), onOpenEnhanceDialog: vi.fn(), onOpenEnhancementSetup: vi.fn() };
  const { rerender } = render(<StudioPromptComposerBody {...props} promptless />);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByTestId("studio-open-enhance-dialog")).toBeNull();
  expect(screen.getByText(/keeps its aspect ratio/)).toBeTruthy();
  rerender(<StudioPromptComposerBody {...props} />);
  expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Prompt" }).value).toBe("Keep my text draft");
});

it("allows one source without a prompt, sends no saved prompt, and restores text generation", async () => {
  const fetch = vi.fn(async () => Response.json({ ok: true, validation: { state: "ready", validation: { state: "ready" } } }));
  vi.stubGlobal("fetch", fetch);
  const { result } = renderHook(useComposer);
  act(() => { result.current.actions.setPrompt("Keep my text draft"); result.current.actions.setModelKey(upscale.key); });
  expect(result.current.derived.canSubmit).toBe(false);
  act(() => result.current.actions.stageSourceAsset(source));
  expect(result.current.derived.canSubmit).toBe(true);
  expect(result.current.derived.modelMaxOutputs).toBe(1);
  expect(result.current.derived.generateButtonLabel).toBe("Upscale");
  expect(result.current.derived.composerInputRail).toBe("standard");
  expect(result.current.derived.enhanceEnabledForModel).toBe(false);
  await act(async () => { await result.current.actions.requestValidation(); });
  const call = fetch.mock.calls.find((args) => args[0] === "/api/control/media");
  const form = call?.[1]?.body as FormData;
  expect(form.get("model_key")).toBe(upscale.key);
  expect(form.get("prompt")).toBe("");
  expect(form.get("system_prompt_ids")).toBe("[]");
  expect(form.get("output_count")).toBe("1");
  expect(form.get("source_asset_id")).toBe("source");
  expect(JSON.parse(String(form.get("options")))).toEqual({ resolution: "2K", output_format: "auto" });
  act(() => result.current.actions.setModelKey(textModel.key));
  expect(result.current.state.prompt).toBe("Keep my text draft");
  expect(result.current.derived.canSubmit).toBe(true);
});

it("enables a truly empty-prompt draft only after selecting a source", () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
  const { result } = renderHook(useComposer);
  act(() => result.current.actions.setModelKey(upscale.key));
  expect(result.current.state.prompt).toBe("");
  expect(result.current.derived.canSubmit).toBe(false);
  act(() => result.current.actions.stageSourceAsset(source));
  expect(result.current.derived.canSubmit).toBe(true);
  act(() => result.current.actions.clearSourceAsset());
  expect(result.current.derived.canSubmit).toBe(false);
});

it("rejects extra inputs, unsupported formats, oversized images and invalid dimensions", () => {
  const image: AttachmentRecord = { id: "image", kind: "images", file: new File(["x"], "source.png", { type: "image/png" }), previewUrl: null, width: 800, height: 400 };
  const check = (attachments: AttachmentRecord[], sourceAsset: MediaAsset | null = null) => upscaleInputError({ model: upscale, attachments, sourceAsset });
  expect(check([image])).toBeNull();
  expect(check([])).toContain("exactly one");
  expect(check([image, image])).toContain("exactly one");
  expect(check([image], source)).toContain("exactly one");
  expect(check([{ ...image, kind: "videos" }])).toContain("JPEG or PNG");
  expect(check([{ ...image, file: new File(["x"], "source.webp", { type: "image/webp" }) }])).toContain("JPEG or PNG");
  expect(check([], { ...source, hero_original_path: "outputs/source.webp" })).toContain("JPEG or PNG");
  Object.defineProperty(image.file, "size", { value: 50 * 1024 ** 2 + 1 });
  expect(check([image])).toContain("50 MB");
  for (const [width, height] of [[15, 16], [16385, 4096], [8193, 8192], [129, 16], [16, 129]])
    expect(check([{ ...image, file: null, width, height }])).toContain("16–16,384");
  for (const [width, height] of [[16, 16], [128, 16], [16, 128], [8192, 8192], [16384, 4096]])
    expect(check([{ ...image, file: null, width, height }])).toBeNull();
});
