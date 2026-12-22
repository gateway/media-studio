import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { PresetSlotState } from "@/lib/media-studio-helpers";
import { updateDraftFiles } from "@/lib/studio-composer-draft-files";
import { isFrameReferenceVideoModel } from "@/lib/seedance-model";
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
  seedanceAttachments?: AttachmentRecord[];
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

function hasSeedanceRole({ kind, role }: AttachmentRecord) {
  return (
    role === "reference" ||
    (kind === "images" && (role === "first_frame" || role === "last_frame"))
  );
}

function cloneDraft(draft: StudioComposerDraft) {
  // Older drafts stored every input in one list. Only explicit Seedance roles
  // belong to its composer; roleless editor references stay in the standard list.
  const legacySeedance =
    !draft.seedanceAttachments && isFrameReferenceVideoModel(draft.modelKey);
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
    attachments: cloneAttachments(
      legacySeedance
        ? draft.attachments.filter((attachment) => !hasSeedanceRole(attachment))
        : draft.attachments,
    ),
    seedanceAttachments: cloneAttachments(
      legacySeedance
        ? draft.attachments.filter(hasSeedanceRole)
        : (draft.seedanceAttachments ?? []),
    ),
    stagedSourceAssetSnapshot: draft.stagedSourceAssetSnapshot
      ? { ...draft.stagedSourceAssetSnapshot }
      : null,
    outputCount: draft.outputCount,
    lastNanoPresetModelKey: draft.lastNanoPresetModelKey,
  } satisfies StudioComposerDraft;
}

type PendingDraftAttachment = AttachmentRecord & { draftFilePending: true };

export function isPendingDraftAttachment(
  attachment: AttachmentRecord,
): attachment is PendingDraftAttachment {
  return (
    "draftFilePending" in attachment && attachment.draftFilePending === true
  );
}

export function pendingDraftFileError(attachments: AttachmentRecord[]) {
  return attachments.some(isPendingDraftAttachment)
    ? "Wait for your temporary references to finish loading."
    : null;
}

function sessionAttachment(attachment: AttachmentRecord): AttachmentRecord {
  if (!attachment.file) return attachment;
  const pending: PendingDraftAttachment = {
    ...attachment,
    file: null,
    previewUrl: null,
    draftFilePending: true,
  };
  return pending;
}

function buildSessionDraft(draft: StudioComposerDraft): StudioComposerDraft {
  return {
    ...draft,
    presetSlotStates: Object.fromEntries(
      Object.entries(draft.presetSlotStates).filter(
        ([, value]) => value && !value.file,
      ),
    ),
    attachments: draft.attachments.map(sessionAttachment),
    seedanceAttachments: draft.seedanceAttachments?.map(sessionAttachment),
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

function draftFiles(draft: StudioComposerDraft | null) {
  const files = new Map<string, File | null>();
  if (!draft) return files;
  for (const attachment of [
    ...draft.attachments,
    ...(draft.seedanceAttachments ?? []),
  ]) {
    if (attachment.file || isPendingDraftAttachment(attachment)) {
      files.set(attachment.id, attachment.file);
    }
  }
  return files;
}

function writeSessionDraft(snapshot: StudioComposerDraft | null) {
  const storage = window.sessionStorage;
  if (!storage) throw new Error("Session storage is unavailable.");
  if (snapshot) {
    storage.setItem(
      STUDIO_COMPOSER_DRAFT_STORAGE_KEY,
      JSON.stringify(buildSessionDraft(snapshot)),
    );
  } else {
    storage.removeItem(STUDIO_COMPOSER_DRAFT_STORAGE_KEY);
  }
}

function saveSessionDraft(
  snapshot: StudioComposerDraft | null,
  removingFiles: boolean,
) {
  try {
    // Session metadata owns membership and order even during a file transaction.
    writeSessionDraft(snapshot);
    return true;
  } catch {
    if (removingFiles) {
      try {
        // Prefer losing a stale draft to silently bringing a deleted file back.
        writeSessionDraft(null);
      } catch {
        // IndexedDB deletion still runs when session storage cannot be changed.
      }
    }
    return false;
  }
}

function syncDraftFiles(
  previous: Map<string, File | null>,
  current: Map<string, File | null>,
  removed: string[],
  onFileError: () => void,
  onFileWrite?: (write: Promise<void>) => void,
) {
  const added = new Map<string, File>();
  for (const [id, file] of current) {
    // Hydrating a pending attachment does not make it a new file.
    if (file && previous.get(id) !== null && previous.get(id) !== file) {
      added.set(id, file);
    }
  }
  if (added.size || removed.length) {
    const fileWrite = updateDraftFiles(added, removed);
    onFileWrite?.(fileWrite);
    fileWrite.catch(onFileError);
  }
}

export function writeStudioComposerDraft(
  draft: StudioComposerDraft | null,
  onFileError = () => {},
  onFileWrite?: (write: Promise<void>) => void,
) {
  if (typeof window === "undefined") return;
  const previous = draftFiles(
    window.__mediaStudioComposerDraft ?? readSessionDraft(),
  );
  const snapshot = draft ? cloneDraft(draft) : null;
  const current = draftFiles(snapshot);
  window.__mediaStudioComposerDraft = snapshot;
  const removed = [...previous.keys()].filter((id) => !current.has(id));
  const sessionSaved = saveSessionDraft(snapshot, removed.length > 0);
  if (!sessionSaved && (previous.size || current.size)) onFileError();
  syncDraftFiles(previous, current, removed, onFileError, onFileWrite);
}
