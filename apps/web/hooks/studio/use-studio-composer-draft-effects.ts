import { useCallback, useEffect, useLayoutEffect, useState } from "react";

import type {
  AttachmentRecord,
  FloatingComposerStatus,
} from "@/lib/media-studio-contract";
import {
  isPendingDraftAttachment,
  readStudioComposerDraft,
  writeStudioComposerDraft,
  type StudioComposerDraft,
} from "@/lib/studio-composer-draft";
import { readDraftFiles } from "@/lib/studio-composer-draft-files";
import type { PresetSlotState } from "@/lib/media-studio-helpers";

type StudioComposerDraftEffectsOptions = Omit<
  StudioComposerDraft,
  "lastNanoPresetModelKey" | "imageGuidanceTargetId" | "seedanceAttachments"
> & {
  initialDraft: StudioComposerDraft | null;
  persistenceEnabled: boolean;
  presetDetailPending: boolean;
  imageGuidanceTargetId: string | null;
  lastStructuredPresetModelKey: string;
  seedanceAttachments: AttachmentRecord[];
  setAttachments: React.Dispatch<React.SetStateAction<AttachmentRecord[]>>;
  setSeedanceAttachments: React.Dispatch<
    React.SetStateAction<AttachmentRecord[]>
  >;
  setPresetSlotStates: React.Dispatch<
    React.SetStateAction<Record<string, PresetSlotState>>
  >;
};

const savingReferenceStatus: FloatingComposerStatus = {
  tone: "warning",
  text: "Saving temporary references. Wait before reloading.",
  visible: true,
  showInExpandedMobile: true,
};

function confirmReloadDuringSave(event: BeforeUnloadEvent) {
  event.preventDefault();
  event.returnValue = true;
}

function useDraftReferenceStatus() {
  const [pendingWrites, setPendingWrites] = useState(0);
  const [failure, setFailure] = useState<FloatingComposerStatus | null>(null);
  const isSaving = pendingWrites > 0;

  useLayoutEffect(() => {
    if (!isSaving) return;
    window.addEventListener("beforeunload", confirmReloadDuringSave);
    return () =>
      window.removeEventListener("beforeunload", confirmReloadDuringSave);
  }, [isSaving]);

  useEffect(() => {
    if (isSaving || !failure) return;
    const timer = window.setTimeout(() => setFailure(null), 8000);
    return () => window.clearTimeout(timer);
  }, [failure, isSaving]);

  const trackFileWrite = useCallback((write: Promise<void>) => {
    setPendingWrites((count) => count + 1);
    const finish = () => setPendingWrites((count) => count - 1);
    write.then(finish, finish);
  }, []);
  const reportDraftError = useCallback((text: string) => {
    setFailure({
      tone: "danger",
      text,
      showInExpandedMobile: true,
      visible: true,
    });
  }, []);

  return {
    status: isSaving ? savingReferenceStatus : failure,
    trackFileWrite,
    reportDraftError,
  };
}

function restoreAttachments(
  attachments: AttachmentRecord[],
  files: Map<string, File>,
) {
  // Only replace placeholders still in the list. Other edits made while
  // IndexedDB was opening, including removal or clear, stay in effect.
  return attachments.flatMap((attachment) => {
    if (!isPendingDraftAttachment(attachment)) return [attachment];
    const file = files.get(attachment.id);
    if (!file) return [];
    const { draftFilePending: _pending, ...record } = attachment;
    return [{ ...record, file }];
  });
}

function withFilePreview<
  T extends { file: File | null; previewUrl: string | null },
>(resource: T): T {
  if (!resource.file || resource.previewUrl) return resource;
  try {
    return { ...resource, previewUrl: URL.createObjectURL(resource.file) };
  } catch {
    return resource;
  }
}

function withAttachmentPreviews(attachments: AttachmentRecord[]) {
  const next = attachments.map(withFilePreview);
  return next.some((item, index) => item !== attachments[index])
    ? next
    : attachments;
}

function withPresetSlotPreviews(slots: Record<string, PresetSlotState>) {
  const updated = Object.entries(slots).flatMap(([key, slot]) => {
    if (!slot?.file?.type.startsWith("image/")) return [];
    const next = withFilePreview(slot);
    return next === slot ? [] : [[key, next] as const];
  });
  return updated.length ? { ...slots, ...Object.fromEntries(updated) } : slots;
}

export function useStudioComposerDraftEffects({
  initialDraft,
  persistenceEnabled,
  presetDetailPending,
  sourceAssetId,
  imageGuidanceTargetId,
  modelKey,
  selectedPresetId,
  selectedPromptIds,
  prompt,
  presetInputValues,
  presetSlotStates,
  optionValues,
  attachments,
  seedanceAttachments,
  stagedSourceAssetSnapshot,
  outputCount,
  lastStructuredPresetModelKey,
  setAttachments,
  setSeedanceAttachments,
  setPresetSlotStates,
}: StudioComposerDraftEffectsOptions) {
  const { status, trackFileWrite, reportDraftError } =
    useDraftReferenceStatus();

  useEffect(() => {
    if (!initialDraft) return;
    const ids = [
      ...initialDraft.attachments,
      ...(initialDraft.seedanceAttachments ?? []),
    ]
      .filter(isPendingDraftAttachment)
      .map(({ id }) => id);
    if (!ids.length) return;

    let active = true;
    function finish(files: Map<string, File>) {
      if (!active) return;
      setAttachments((current) => restoreAttachments(current, files));
      setSeedanceAttachments((current) => restoreAttachments(current, files));
      if (files.size !== ids.length) {
        reportDraftError(
          "Some temporary references could not be restored. Add them again to use them.",
        );
      }
    }

    readDraftFiles(ids)
      .then(finish)
      .catch(() => finish(new Map()));
    return () => {
      active = false;
    };
  }, [initialDraft, setAttachments, setSeedanceAttachments, reportDraftError]);

  useLayoutEffect(() => {
    // Create previews for files that made it into state. This also restores
    // in-memory drafts whose object URLs were released on navigation.
    const standard = withAttachmentPreviews(attachments);
    const seedance = withAttachmentPreviews(seedanceAttachments);
    const slots = withPresetSlotPreviews(presetSlotStates);
    if (standard !== attachments) setAttachments(standard);
    if (seedance !== seedanceAttachments) setSeedanceAttachments(seedance);
    if (slots !== presetSlotStates) setPresetSlotStates(slots);
  }, [
    attachments,
    seedanceAttachments,
    presetSlotStates,
    setAttachments,
    setSeedanceAttachments,
    setPresetSlotStates,
  ]);

  useLayoutEffect(() => {
    if (!persistenceEnabled) {
      return;
    }
    const draft = {
      sourceAssetId,
      imageGuidanceTargetId,
      modelKey,
      selectedPresetId,
      selectedPromptIds,
      prompt,
      presetInputValues,
      presetSlotStates,
      optionValues,
      attachments,
      seedanceAttachments,
      stagedSourceAssetSnapshot,
      outputCount,
      lastNanoPresetModelKey: lastStructuredPresetModelKey,
    } satisfies StudioComposerDraft;
    // Keep the saved preset fields until its details finish loading. Reference
    // edits still need to update the manifest immediately.
    const saved = presetDetailPending ? readStudioComposerDraft() : null;
    const snapshot = saved
      ? { ...saved, attachments, seedanceAttachments }
      : draft;
    writeStudioComposerDraft(
      snapshot,
      () =>
        reportDraftError(
          "Temporary references could not be saved. Reloading may lose these changes.",
        ),
      trackFileWrite,
    );
  }, [
    attachments,
    imageGuidanceTargetId,
    lastStructuredPresetModelKey,
    modelKey,
    optionValues,
    persistenceEnabled,
    outputCount,
    presetDetailPending,
    presetInputValues,
    presetSlotStates,
    prompt,
    seedanceAttachments,
    selectedPresetId,
    selectedPromptIds,
    reportDraftError,
    sourceAssetId,
    stagedSourceAssetSnapshot,
    trackFileWrite,
  ]);

  return status;
}
