import { useEffect, useLayoutEffect } from "react";

import type { AttachmentRecord } from "@/lib/media-studio-contract";
import {
  writeStudioComposerDraft,
  type StudioComposerDraft,
} from "@/lib/studio-composer-draft";
import { buildAttachmentPreviewUrl } from "@/lib/studio-composer-file-utils";
import type { PresetSlotState } from "@/lib/media-studio-helpers";

type StudioComposerDraftEffectsOptions = Omit<
  StudioComposerDraft,
  "lastNanoPresetModelKey" | "imageGuidanceTargetId"
> & {
  initialDraft: StudioComposerDraft | null;
  persistenceEnabled?: boolean;
  imageGuidanceTargetId: string | null;
  lastStructuredPresetModelKey: string;
  setAttachments: React.Dispatch<React.SetStateAction<AttachmentRecord[]>>;
  setPresetSlotStates: React.Dispatch<
    React.SetStateAction<Record<string, PresetSlotState>>
  >;
};

export function useStudioComposerDraftEffects({
  initialDraft,
  persistenceEnabled = true,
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
  stagedSourceAssetSnapshot,
  outputCount,
  lastStructuredPresetModelKey,
  setAttachments,
  setPresetSlotStates,
}: StudioComposerDraftEffectsOptions) {
  useEffect(() => {
    if (!initialDraft) {
      return;
    }
    const draft = initialDraft;
    let active = true;
    async function refreshDraftPreviews() {
      const refreshedAttachments = await Promise.all(
        (draft.attachments ?? []).map(async (attachment) => {
          if (!attachment.file) {
            return attachment;
          }
          return {
            ...attachment,
            previewUrl: await buildAttachmentPreviewUrl(attachment.file),
          };
        }),
      );
      const refreshedPresetEntries = await Promise.all(
        Object.entries(draft.presetSlotStates ?? {}).map(async ([slotKey, state]) => {
          if (!state?.file) {
            return [slotKey, state] as const;
          }
          return [
            slotKey,
            {
              ...state,
              previewUrl: state.file.type.startsWith("image/") ? URL.createObjectURL(state.file) : null,
            },
          ] as const;
        }),
      );
      if (!active) {
        for (const attachment of refreshedAttachments) {
          if (attachment.file && attachment.previewUrl) {
            URL.revokeObjectURL(attachment.previewUrl);
          }
        }
        for (const [, state] of refreshedPresetEntries) {
          if (state?.file && state.previewUrl) {
            URL.revokeObjectURL(state.previewUrl);
          }
        }
        return;
      }
      setAttachments(refreshedAttachments);
      setPresetSlotStates(Object.fromEntries(refreshedPresetEntries));
    }
    void refreshDraftPreviews();
    return () => {
      active = false;
    };
  }, [initialDraft, setAttachments, setPresetSlotStates]);

  useLayoutEffect(() => {
    if (!persistenceEnabled) {
      return;
    }
    writeStudioComposerDraft({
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
      stagedSourceAssetSnapshot,
      outputCount,
      lastNanoPresetModelKey: lastStructuredPresetModelKey,
    });
  }, [
    attachments,
    imageGuidanceTargetId,
    lastStructuredPresetModelKey,
    modelKey,
    optionValues,
    persistenceEnabled,
    outputCount,
    presetInputValues,
    presetSlotStates,
    prompt,
    selectedPresetId,
    selectedPromptIds,
    sourceAssetId,
    stagedSourceAssetSnapshot,
  ]);
}
