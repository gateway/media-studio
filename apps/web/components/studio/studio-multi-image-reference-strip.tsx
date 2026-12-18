"use client";

import type { DragEvent, ReactNode } from "react";
import type { StudioComposerController } from "@/hooks/studio/use-studio-composer";
import type { StudioAttachmentReplacement } from "@/hooks/studio/use-studio-attachments";
import { StudioGuidanceTileControls } from "@/components/studio/studio-image-guidance-composer";
import { composerStillVideoReferenceGroup, type ComposerStillVideoActions } from "@/components/studio/studio-still-video-references";
import { supportsStillVideoReferences } from "@/lib/studio-model-support";
import { orderedImageInputPreview } from "@/lib/studio-reference-previews";


import {
  StudioReferenceManager,
  type StudioReferenceManagerProps,
  type StudioReferenceGroup,
} from "@/components/studio/studio-reference-manager";
import {
  orderedImageInputKey,
  orderedImageInputVisual,
  type OrderedImageInput,
  type StudioReferencePreview,
} from "@/lib/media-studio-helpers";

type StudioMultiImageReferenceStripProps = StudioReferenceManagerProps & {
  imageLimit: number;
  videoGroup?: StudioReferenceGroup;
  firstImageControls?: ReactNode;
  onOpenLibrary: (
    returnFocusTo: HTMLElement | null,
    replacement?: OrderedImageInput,
  ) => void;
  orderedImageInputs: OrderedImageInput[];
  buildOrderedImageInputPreview: (
    slot: OrderedImageInput | null,
    label: string,
    previewKey: string,
  ) => StudioReferencePreview | null;
  onClearOrderedImageInput: (slot: OrderedImageInput, index: number) => void;
  onDropIntoSlot: (event: DragEvent<HTMLElement>, slotIndex: number) => void;
  onAddImageFilesToOrderedSlot: (
    fileList: FileList | null,
    slotIndex: number,
    input: HTMLInputElement,
  ) => void;
  onReplaceImageFile: (
    fileList: FileList,
    slot: OrderedImageInput,
    input: HTMLInputElement,
  ) => void;
};

export function StudioMultiImageReferenceStrip({
  imageLimit,
  videoGroup,
  firstImageControls,
  onOpenLibrary,
  orderedImageInputs,
  buildOrderedImageInputPreview,
  onClearOrderedImageInput,
  onDropIntoSlot,
  onAddImageFilesToOrderedSlot,
  onReplaceImageFile,
  ...managerProps
}: StudioMultiImageReferenceStripProps) {
  return (
    <StudioReferenceManager
      {...managerProps}
      groups={[
        {
          kind: "images",
          limit: imageLimit,
          slots: orderedImageInputs.map((slot, index) => {
            const label = `Image reference ${index + 1}`;
            const key = orderedImageInputKey(slot, index);
            return {
              key,
              testId: `studio-multi-image-slot-${index + 1}`,
              preview: buildOrderedImageInputPreview(
                slot,
                label,
                `multi-image-${index + 1}`,
              ) ?? { key, label, kind: "images", url: "" },
              visualUrl: orderedImageInputVisual(slot),
              overlayControls: index === 0 ? firstImageControls : undefined,
              onRemove: () => onClearOrderedImageInput(slot, index),
              onDrop: (event) => onDropIntoSlot(event, index),
              onReplace: (files, input) =>
                onReplaceImageFile(files, slot, input),
              onOpenReplacementLibrary: (returnFocusTo) =>
                onOpenLibrary(returnFocusTo, slot),
            };
          }),
          uploadTestId: "studio-multi-image-input",
          onAdd: (files, input) =>
            onAddImageFilesToOrderedSlot(
              files,
              orderedImageInputs.length,
              input,
            ),
          onDrop: (event) => onDropIntoSlot(event, orderedImageInputs.length),
          onOpenLibrary,
        },
        ...(videoGroup ? [videoGroup] : []),
      ]}
    />
  );
}

type StudioComposerImageReferenceStripProps = {
  composer: StudioComposerController;
  managerProps: StudioReferenceManagerProps;
  videoActions: ComposerStillVideoActions;
  orderedImageReplacement: (input: OrderedImageInput) => StudioAttachmentReplacement;
  onRequestRemoval: (input: OrderedImageInput, index: number, confirm: boolean) => void;
  onDropIntoSlot: StudioMultiImageReferenceStripProps["onDropIntoSlot"];
  onAddImageFilesToOrderedSlot: StudioMultiImageReferenceStripProps["onAddImageFilesToOrderedSlot"];
  onReplaceImageFile: StudioMultiImageReferenceStripProps["onReplaceImageFile"];
};

export function StudioComposerImageReferenceStrip({ composer, managerProps, videoActions,
  orderedImageReplacement, onRequestRemoval, ...imageActions }: StudioComposerImageReferenceStripProps) {
  const { imageGuidance, currentModel, maxImageInputs, orderedImageInputs } = composer.derived;
  return <StudioMultiImageReferenceStrip
    {...managerProps}
    {...imageActions}
    firstImageControls={<StudioGuidanceTileControls editor={imageGuidance} onOpenEditor={(source) => {
      managerProps.onExpandedChange(false);
      imageGuidance.open(source);
    }} />}
    videoGroup={supportsStillVideoReferences(currentModel) ? composerStillVideoReferenceGroup(composer, videoActions) : undefined}
    imageLimit={maxImageInputs}
    orderedImageInputs={orderedImageInputs}
    buildOrderedImageInputPreview={orderedImageInputPreview}
    onOpenLibrary={(trigger, replacement) => videoActions.onOpenLibrary(
      "images", "reference", trigger, replacement && orderedImageReplacement(replacement),
    )}
    onClearOrderedImageInput={(slot, index) => onRequestRemoval(
      slot, index, imageGuidance.supportsEditor && Boolean(composer.state.prompt.trim() || imageGuidance.guidance),
    )}
  />;
}

export function composerImageEditorUpload(composer: StudioComposerController, actions: ComposerStillVideoActions) {
  const { imageGuidance, orderedImageInputs, maxImageInputs } = composer.derived;
  return {
    available: imageGuidance.editorCanAdd(orderedImageInputs.length < maxImageInputs),
    onOpenLibrary: (trigger: HTMLButtonElement) => actions.onOpenLibrary("images", "reference", trigger),
    onPickFiles: (files: FileList | null, input: HTMLInputElement) => {
      imageGuidance.stageFiles((stageAllowed) => composer.actions.addFiles(files, {
        allowedKinds: ["images"], stageAllowed,
      })).catch(actions.onReportError);
      actions.onResetFileInput(input);
    },
  };
}
