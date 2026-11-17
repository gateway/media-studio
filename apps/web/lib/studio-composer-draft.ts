import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { PresetSlotState } from "@/lib/media-studio-helpers";
import type { MediaAsset } from "@/lib/types";

export type StudioComposerDraft = {
  sourceAssetId: string | number | null;
  imageGuidanceTargetId?: string | null;
  modelKey: string;
  selectedPresetId: string;
  selectedPromptIds: string[];
  prompt: string;
  presetInputValues: Record<string, string>;
  presetSlotStates: Record<string, PresetSlotState>;
  optionValues: Record<string, unknown>;
  attachments: AttachmentRecord[];
  stagedSourceAssetSnapshot: MediaAsset | null;
  outputCount: number;
  lastNanoPresetModelKey: string;
};

const STUDIO_COMPOSER_DRAFT_STORAGE_KEY = "media-studio:composer-draft";

declare global {
  interface Window {
    __mediaStudioComposerDraft?: StudioComposerDraft | null;
  }
}

function clonePresetSlotStates(source: Record<string, PresetSlotState>) {
  return Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
      key,
      value
        ? {
            assetId: value.assetId ?? null,
            referenceId: value.referenceId ?? null,
            referenceRecord: value.referenceRecord ?? null,
            file: value.file ?? null,
            previewUrl: value.file ? null : (value.previewUrl ?? null),
          }
        : value,
    ]),
  ) as Record<string, PresetSlotState>;
}

function cloneAttachments(source: AttachmentRecord[]) {
  return source.map((attachment) => ({
    ...attachment,
    previewUrl: attachment.file ? null : (attachment.previewUrl ?? null),
  }));
}

function cloneDraft(draft: StudioComposerDraft): StudioComposerDraft {
  return {
    sourceAssetId: draft.sourceAssetId ?? null,
    imageGuidanceTargetId: draft.imageGuidanceTargetId,
    modelKey: draft.modelKey,
    selectedPresetId: draft.selectedPresetId,
    selectedPromptIds: [...draft.selectedPromptIds],
    prompt: draft.prompt,
    presetInputValues: { ...draft.presetInputValues },
    presetSlotStates: clonePresetSlotStates(draft.presetSlotStates),
    optionValues: { ...draft.optionValues },
    attachments: cloneAttachments(draft.attachments),
    stagedSourceAssetSnapshot: draft.stagedSourceAssetSnapshot
      ? { ...draft.stagedSourceAssetSnapshot }
      : null,
    outputCount: draft.outputCount,
    lastNanoPresetModelKey: draft.lastNanoPresetModelKey,
  } satisfies StudioComposerDraft;
}

function buildSessionDraft(draft: StudioComposerDraft): StudioComposerDraft {
  return {
    ...draft,
    presetSlotStates: Object.fromEntries(
      Object.entries(draft.presetSlotStates).filter(
        ([, value]) => value && !value.file,
      ),
    ),
    attachments: draft.attachments.filter(({ file }) => !file),
  };
}

function readSessionDraft() {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(
      STUDIO_COMPOSER_DRAFT_STORAGE_KEY,
    );
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as StudioComposerDraft | null;
    return parsed ? cloneDraft(parsed) : null;
  } catch {
    return null;
  }
}

export function readStudioComposerDraft() {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const draft = window.__mediaStudioComposerDraft;
    return draft ? cloneDraft(draft) : readSessionDraft();
  } catch {
    return readSessionDraft();
  }
}

export function writeStudioComposerDraft(draft: StudioComposerDraft | null) {
  if (typeof window === "undefined") {
    return;
  }
  const snapshot = draft ? cloneDraft(draft) : null;
  window.__mediaStudioComposerDraft = snapshot;
  try {
    if (!snapshot) {
      window.sessionStorage?.removeItem(STUDIO_COMPOSER_DRAFT_STORAGE_KEY);
      return;
    }
    window.sessionStorage?.setItem(
      STUDIO_COMPOSER_DRAFT_STORAGE_KEY,
      JSON.stringify(buildSessionDraft(snapshot)),
    );
  } catch {
    // Some embedded browser contexts expose storage inconsistently. The in-memory
    // draft above keeps the current tab usable even when session persistence is unavailable.
  }
}
