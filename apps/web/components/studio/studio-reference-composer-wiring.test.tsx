// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { StudioComposerController } from "@/hooks/studio/use-studio-composer";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import { StudioComposerImageReferenceStrip, composerImageEditorUpload } from "./studio-multi-image-reference-strip";
import { composerStillVideoReferenceGroup, type ComposerStillVideoActions } from "./studio-still-video-references";

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup() {
  const actions: ComposerStillVideoActions = {
    onOpenLibrary: vi.fn(), prepareSourceReplacement: vi.fn(() => () => true),
    onReportError: vi.fn(), onResetFileInput: vi.fn(),
  };
  const composer = {
    state: { attachments: [] as AttachmentRecord[], prompt: "Keep my edit" },
    derived: {
      currentModel: { key: "nano-banana-3", task_modes: ["text_to_image", "image_edit"],
        input_patterns: ["prompt_only", "image_edit", "multimodal_reference"],
        image_inputs: { required_max: 14 }, video_inputs: { required_max: 1 } },
      currentSourceAsset: null, maxImageInputs: 14, orderedImageInputs: [],
      imageGuidance: { supportsEditor: false, editorCanAdd: vi.fn((available: boolean) => available),
        stageFiles: vi.fn(async (stage: (allowed: () => boolean) => Promise<void>) => stage(() => true)), open: vi.fn() },
    },
    actions: { addFiles: vi.fn(async () => {}), clearSourceAsset: vi.fn(), removeAttachment: vi.fn(), setAttachments: vi.fn() },
  } as unknown as StudioComposerController;
  vi.mocked(composer.actions.setAttachments).mockImplementation((update) => {
    composer.state.attachments = typeof update === "function" ? update(composer.state.attachments) : update;
  });
  return { composer, actions };
}

it("renders the shared image and video rail and stages at most one linked video", () => {
  const { composer, actions } = setup();
  vi.stubGlobal("crypto", { randomUUID: () => "linked-video" });
  render(<StudioComposerImageReferenceStrip composer={composer} videoActions={actions}
    managerProps={{ modelLabel: "Nano Banana 3", expanded: false, onExpandedChange: vi.fn(), suspended: false,
      isDragActive: false, onSetDragActive: vi.fn(), onOpenPreview: vi.fn() }}
    orderedImageReplacement={vi.fn()} onRequestRemoval={vi.fn()} onDropIntoSlot={vi.fn()}
    onAddImageFilesToOrderedSlot={vi.fn()} onReplaceImageFile={vi.fn()} />);
  expect(screen.getByRole("tab", { name: "Images 0/14" })).toBeTruthy();
  fireEvent.click(screen.getByRole("tab", { name: "Videos 0/1" }));
  const input = screen.getByRole("textbox", { name: "YouTube link" });
  for (const url of ["https://youtu.be/abcdefghijk", "https://youtu.be/12345678901"]) {
    fireEvent.change(input, { target: { value: url } });
    fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  }
  expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
  expect(composer.actions.setAttachments).toHaveBeenCalled();
  expect(composer.state.attachments).toEqual([expect.objectContaining({ remoteUrl: "https://youtu.be/abcdefghijk", kind: "videos" })]);
});

it("retains video replacement identity and library routing in the extracted wiring", () => {
  const { composer, actions } = setup();
  composer.state.attachments = [{ id: "clip", kind: "videos", file: null, previewUrl: null }];
  const group = composerStillVideoReferenceGroup(composer, actions);
  const input = document.createElement("input");
  group.slots[0].onReplace?.(null, input);
  expect(composer.actions.addFiles).toHaveBeenCalledWith(null, { allowedKinds: ["videos"], replaceAttachmentId: "clip" });
  expect(actions.onResetFileInput).toHaveBeenCalledWith(input);
  group.slots[0].onOpenReplacementLibrary?.(input);
  expect(actions.onOpenLibrary).toHaveBeenCalledWith("videos", "reference", input, { replaceAttachmentId: "clip" });
  group.slots[0].onRemove();
  expect(composer.actions.removeAttachment).toHaveBeenCalledWith("clip");
});

it("preserves the source claim when replacing an existing source video", () => {
  const { composer, actions } = setup();
  composer.derived.currentSourceAsset = { asset_id: "source-video", created_at: "2026-12-13", generation_kind: "video" };
  const claim = () => true;
  vi.mocked(actions.prepareSourceReplacement).mockReturnValue(claim);
  const group = composerStillVideoReferenceGroup(composer, actions);
  const input = document.createElement("input");
  group.slots[0].onReplace?.(null, input);
  expect(actions.prepareSourceReplacement).toHaveBeenCalledWith("source-video", composer.actions.clearSourceAsset);
  expect(composer.actions.addFiles).toHaveBeenCalledWith(null, { allowedKinds: ["videos"], claimSourceAsset: claim });
  group.slots[0].onRemove();
  expect(composer.actions.clearSourceAsset).toHaveBeenCalledOnce();
});

it("keeps editor uploads behind guidance staging and reports retryable failures", async () => {
  const { composer, actions } = setup();
  const input = document.createElement("input");
  const upload = composerImageEditorUpload(composer, actions);
  expect(upload.available).toBe(true);
  upload.onOpenLibrary(input);
  expect(actions.onOpenLibrary).toHaveBeenCalledWith("images", "reference", input);
  upload.onPickFiles(null, input);
  expect(composer.derived.imageGuidance.stageFiles).toHaveBeenCalledOnce();
  expect(composer.actions.addFiles).toHaveBeenCalledWith(null, { allowedKinds: ["images"], stageAllowed: expect.any(Function) });
  expect(actions.onResetFileInput).toHaveBeenCalledWith(input);
  const error = new Error("Upload unavailable");
  vi.mocked(composer.actions.addFiles).mockRejectedValueOnce(error);
  upload.onPickFiles(null, input);
  await vi.waitFor(() => expect(actions.onReportError).toHaveBeenCalledWith(error));
});
