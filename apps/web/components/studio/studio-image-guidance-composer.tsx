"use client";

import dynamic from "next/dynamic";
import type { ComponentProps, DragEvent } from "react";

import {
  StudioImageGuidanceReferences,
  type ReferenceTileActions,
  type GuidanceReferenceUpload,
} from "@/components/studio/studio-image-guidance-references";
import { StudioReferenceSourceMenu } from "@/components/studio/studio-reference-source-menu";
import { Button } from "@/components/ui/button";
import type { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import {
  orderedImageInputKey,
  orderedImageInputVisual,
  type OrderedImageInput,
  type StudioReferencePreview,
} from "@/lib/media-studio-helpers";
import {
  galleryEditorSource,
  referenceEditorSource,
} from "@/lib/studio-image-guidance";
import { orderedImageInputPreview } from "@/lib/studio-reference-previews";
import type { MediaAsset } from "@/lib/types";

const StudioImageEditorDialog = dynamic(
  () => import("@/components/studio/studio-image-editor-dialog"),
  { ssr: false },
);

type ImageGuidanceState = ReturnType<typeof useStudioImageGuidance>;

export function galleryImageEditorAction(
  editor: ImageGuidanceState,
  asset: MediaAsset,
  orderedInputs: OrderedImageInput[],
  onOpen: (asset: MediaAsset) => void,
) {
  if (!editor.supportsEditor) return undefined;
  const source = galleryEditorSource(asset);
  if (!source) return undefined;
  if (orderedInputs.length && editor.target?.id !== source.id) {
    return { disabled: true, onClick: () => {} };
  }
  return { disabled: false, onClick: () => onOpen(asset) };
}

export function confirmGuidanceReferenceRenumbering(
  index: number,
  count: number,
  hasInstructions: boolean,
) {
  if (index === count - 1 || !hasInstructions) return true;
  return window.confirm(
    `Remove image ${index + 1}? Later reference numbers will change. Update any image numbers in your prompt.`,
  );
}

function guidanceMessage(editor: ImageGuidanceState) {
  if (editor.loadError || editor.clearError)
    return editor.loadError || editor.clearError;
  if (editor.incompatible)
    return "This output cannot use the applied image guidance.";
  if (editor.paused)
    return "Saved guidance is paused for this model. Switch to an image editing model to use it.";
  return null;
}

export function StudioGuidanceSubmitNote({
  editor,
}: {
  editor: ImageGuidanceState;
}) {
  const message = guidanceMessage(editor);
  if (!message) return null;
  return (
    <div role="status" className="studio-guidance-submit-note">
      {message}
      {(editor.loadError || editor.clearError) && (
        <Button appearance="admin" variant="ghost" onClick={editor.refresh}>
          Reload draft
        </Button>
      )}
      {editor.incompatible && (
        <Button appearance="admin" variant="ghost" onClick={editor.clear}>
          Clear guidance
        </Button>
      )}
    </div>
  );
}

type ReferenceActions = {
  preview: (preview: StudioReferencePreview | null) => void;
  drop: (event: DragEvent<HTMLElement>, index: number) => void;
  remove: (slot: OrderedImageInput, index: number) => void;
  replace: (
    files: FileList | File[] | null,
    slot: OrderedImageInput,
    input: HTMLInputElement | null,
  ) => void;
  pickReplacement: (
    trigger: HTMLButtonElement,
    slot: OrderedImageInput,
  ) => void;
};

function slotActions(
  slot: OrderedImageInput,
  index: number,
  actions: ReferenceActions,
): ReferenceTileActions {
  return {
    onRemove: () => actions.remove(slot, index),
    onPreview: () =>
      actions.preview(
        orderedImageInputPreview(
          slot,
          `Image ${index + 1}`,
          `image-editor-${index + 1}`,
        ),
      ),
    onDrop: (event) => actions.drop(event, index),
    replacement: (
      <StudioReferenceSourceMenu
        action="Replace"
        label={`Replace image ${index + 1}`}
        accept="image/*"
        testId={`studio-edit-reference-replace-${index + 1}`}
        onPickFiles={(files, input) => actions.replace(files, slot, input)}
        onOpenLibrary={(trigger) => actions.pickReplacement(trigger, slot)}
      />
    ),
  };
}

function supportingReferences(
  orderedInputs: OrderedImageInput[],
  attachments: AttachmentRecord[],
  actions?: ReferenceActions,
) {
  return orderedInputs.slice(1).map((slot, index) => {
    const source = referenceEditorSource(slot, attachments);
    return {
      id: orderedImageInputKey(slot, index + 1),
      label: source?.label ?? "Reference image",
      thumbnail: source?.thumbnail ?? orderedImageInputVisual(slot),
      ...(actions && slotActions(slot, index + 1, actions)),
    };
  });
}

type ComposerReferencesProps = {
  editor: ImageGuidanceState;
  upload: GuidanceReferenceUpload;
  orderedInputs: OrderedImageInput[];
  attachments: AttachmentRecord[];
  actions: ReferenceActions;
};

export function studioComposerGuidanceReferences({
  editor,
  upload,
  orderedInputs,
  attachments,
  actions,
}: ComposerReferencesProps) {
  if (!editor.supportsEditor || !editor.target) return null;
  const source = editor.target;
  return (
    <StudioImageGuidanceReferences
      source={source}
      supporting={supportingReferences(orderedInputs, attachments, actions)}
      guidance={editor.guidance}
      upload={upload}
      onClear={editor.clear}
      onEdit={() => editor.open(source)}
      targetActions={slotActions(orderedInputs[0], 0, actions)}
    />
  );
}

export function StudioComposerImageEditor({
  editor,
  orderedInputs,
  attachments,
  upload,
  ...props
}: Omit<
  ComponentProps<typeof StudioImageEditorDialog>,
  | "source"
  | "initial"
  | "canMask"
  | "canMarkup"
  | "references"
  | "onApply"
  | "stagingFiles"
  | "onCancel"
> &
  Omit<ComposerReferencesProps, "actions">) {
  const source = editor.source;
  if (!source || editor.loading || editor.loadError) return null;
  return (
    <StudioImageEditorDialog
      {...props}
      key={source.id}
      {...{
        source,
        initial: editor.initial,
        canMask: editor.canMask,
        canMarkup: editor.canMarkup,
      }}
      references={
        <StudioImageGuidanceReferences
          source={source}
          supporting={supportingReferences(orderedInputs, attachments)}
          upload={upload}
        />
      }
      stagingFiles={editor.stagingFiles}
      onApply={editor.apply}
      onCancel={editor.cancel}
    />
  );
}

export function confirmGalleryImageTargetChange(
  editor: ImageGuidanceState,
  asset: MediaAsset,
  orderedInputs: OrderedImageInput[],
  hasPrompt: boolean,
) {
  if (![editor.supportsEditor, editor.guidance].some(Boolean)) return true;
  if (!orderedInputs.length) return true;
  if (editor.target?.id === `asset:${asset.asset_id}`) return true;
  const renumber = orderedInputs[0].source !== "asset";
  if (editor.guidance) {
    return window.confirm(guidedTargetChangeMessage(renumber));
  }
  if (!renumber || !hasPrompt) return true;
  return window.confirm(
    "Use this image as image 1? Existing reference numbers will change. Update any image numbers in your prompt.",
  );
}

function guidedTargetChangeMessage(renumber: boolean) {
  if (renumber)
    return "Use this image as image 1? This detaches the applied guidance and renumbers existing references. Update any image numbers in your prompt.";
  return "Change the target image and detach its applied guidance?";
}
