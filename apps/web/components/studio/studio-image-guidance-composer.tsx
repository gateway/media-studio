"use client";

import dynamic from "next/dynamic";
import { toControlApiDataPreviewPath } from "@/lib/media-paths";
import { isRecord } from "@/lib/utils";
import { brushGuidanceExplanation } from "@/lib/studio-image-guidance";
import {
  useCallback,
  useState,
  type ComponentProps,
  type RefObject,
} from "react";

import {
  StudioImageGuidanceReferences,
  StudioImageGuidanceTools,
  type GuidanceReferenceUpload,
} from "@/components/studio/studio-image-guidance-references";
import { StudioImageTargetDialog } from "@/components/studio/studio-inspector-actions";
import { Button } from "@/components/ui/button";
import type { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import {
  orderedImageInputKey,
  orderedImageInputVisual,
  type OrderedImageInput,
} from "@/lib/media-studio-helpers";
import {
  galleryEditorSource,
  referenceEditorSource,
  type ImageEditorSource,
} from "@/lib/studio-image-guidance";
import type { MediaAsset, MediaValidationResponse } from "@/lib/types";

const StudioImageEditorDialog = dynamic(
  () => import("@/components/studio/studio-image-editor-dialog"),
  { ssr: false },
);

type ImageGuidanceState = ReturnType<typeof useStudioImageGuidance>;

export function galleryImageEditorAction(
  editor: ImageGuidanceState,
  asset: MediaAsset,
  orderedInputs: OrderedImageInput[],
  onOpen: (asset: MediaAsset, source: ImageEditorSource) => void,
) {
  if (!editor.supportsEditor || editor.source) return undefined;
  const source = galleryEditorSource(asset);
  if (!source) return undefined;
  return {
    replacesTarget:
      orderedInputs.length > 0 && orderedImageInputKey(orderedInputs[0], 0) !== source.id,
    onOpen: () => onOpen(asset, source),
  };
}

export function useStudioGuidanceReferenceRemoval(
  orderedInputs: OrderedImageInput[],
  onRemove: (slot: OrderedImageInput) => void,
  returnFocusFallback: RefObject<HTMLElement | null>,
) {
  const [pending, setPending] = useState<{ key: string; index: number } | null>(
    null,
  );
  const cancelReferenceRemoval = useCallback(() => setPending(null), []);

  function requestReferenceRemoval(
    slot: OrderedImageInput,
    index: number,
    hasInstructions: boolean,
  ) {
    if (index === orderedInputs.length - 1 || !hasInstructions) {
      onRemove(slot);
      return;
    }
    setPending({ key: orderedImageInputKey(slot, index), index });
  }

  function confirmReferenceRemoval() {
    if (!pending) return;
    cancelReferenceRemoval();
    const slot = orderedInputs[pending.index];
    if (slot && orderedImageInputKey(slot, pending.index) === pending.key) {
      onRemove(slot);
    }
  }

  return {
    requestReferenceRemoval,
    cancelReferenceRemoval,
    referenceRemovalDialog: pending && (
      <StudioImageTargetDialog
        title={`Remove image ${pending.index + 1}?`}
        description="Later images will get new numbers. Update any image numbers in your prompt if needed."
        confirmLabel="Remove image"
        onCancel={cancelReferenceRemoval}
        onConfirm={confirmReferenceRemoval}
        returnFocusFallback={returnFocusFallback}
      />
    ),
  };
}

function guidanceMessage(editor: ImageGuidanceState) {
  if (editor.loadError || editor.clearError)
    return editor.loadError || editor.clearError;
  if (editor.inputError) return editor.inputError;
  if (editor.incompatible)
    return "This output cannot use the applied image guidance.";
  if (editor.paused)
    return "Saved guidance is paused for this model. Switch to an image editing model to use it.";
  return null;
}

export function StudioGuidanceSubmitNote({
  editor,
  validation,
}: {
  editor: ImageGuidanceState;
  validation: MediaValidationResponse | null;
}) {
  const message = guidanceMessage(editor);
  if (!message) {
    if (editor.policy.brushPair && editor.guidance?.mode === "markup") return <StudioBrushReview validation={validation} />;
    return editor.guidance?.mode === "mask"
      ? <StudioMaskPromptNote validation={validation} />
      : null;
  }
  return (
    <div role="status" className="studio-guidance-submit-note">
      {message}
      <StudioDraftRecoveryActions editor={editor} />
      {editor.incompatible && (
        <Button appearance="admin" variant="ghost" onClick={editor.clear}>
          Clear guidance
        </Button>
      )}
    </div>
  );
}

function StudioDraftRecoveryActions({ editor }: { editor: ImageGuidanceState }) {
  if (!editor.loadError && !editor.clearError) return null;
  return (
    <>
      <Button appearance="admin" variant="ghost" onClick={editor.refresh}>
        Reload draft
      </Button>
      {editor.loadError && editor.source && (
        <Button appearance="admin" variant="ghost" onClick={editor.cancel}>
          Cancel edit
        </Button>
      )}
    </>
  );
}

function StudioBrushReview({ validation }: { validation: MediaValidationResponse | null }) {
  const images = validation?.normalized_request?.images;
  const pair = Array.isArray(images) ? images.filter(isRecord).map((image) =>
    typeof image.path === "string" ? toControlApiDataPreviewPath(image.path) : null) : [];
  return <details className="studio-guidance-submit-note">
    <summary className="cursor-pointer">Review Brush guidance</summary>
    <p>{brushGuidanceExplanation}</p>
    {pair.length === 2 && pair.every(Boolean) ? <div className="studio-shared-editor-preview-images">
      {pair.map((url, index) => <figure key={url}><img src={url!} alt={index ? "Submitted marked copy" : "Submitted clean image"} data-guidance-alpha />
        <figcaption>Image {index + 1} · {index ? "marked guide" : "clean original"}</figcaption></figure>)}
    </div> : <p>Validate to preview the actual image pair before Generate.</p>}
    <StudioMaskPromptNote validation={validation} />
  </details>;
}

function StudioMaskPromptNote({ validation }: { validation: MediaValidationResponse | null }) {
  const submittedPrompt = validation?.normalized_request?.final_prompt_used;
  if (typeof submittedPrompt !== "string") {
    return <p className="studio-guidance-submit-note">Studio adds guidance instructions to the submitted prompt.</p>;
  }
  return (
    <details className="studio-guidance-submit-note">
      <summary className="cursor-pointer">Review submitted prompt</summary>
      <p className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words">{submittedPrompt}</p>
    </details>
  );
}

export function StudioGuidanceTileControls({
  editor,
  onOpenEditor,
}: {
  editor: ImageGuidanceState;
  onOpenEditor: (source: ImageEditorSource) => void;
}) {
  const source = editor.firstImage;
  if (!editor.supportsEditor || !source) return null;
  return (
    <StudioImageGuidanceTools
      source={source}
      guidance={editor.guidance}
      onClear={editor.clear}
      onEdit={() => onOpenEditor(source)}
    />
  );
}

type ComposerReferenceImages = {
  editor: ImageGuidanceState;
  orderedInputs: OrderedImageInput[];
  attachments: AttachmentRecord[];
};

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
  | "policy"
  | "referencesChanged"
  | "models"
  | "modelKey"
  | "onModelChange"
> &
  ComposerReferenceImages & {
    upload: GuidanceReferenceUpload;
  }) {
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
        policy: editor.policy, referencesChanged: editor.referencesChanged,
        models: editor.models, modelKey: editor.modelKey, onModelChange: editor.onModelChange,
      }}
      references={
        <StudioImageGuidanceReferences
          source={source}
          supporting={orderedInputs.slice(1).map((slot, index) => {
            const reference = referenceEditorSource(slot, attachments);
            return {
              id: orderedImageInputKey(slot, index + 1),
              label: reference?.label ?? "Reference image",
              thumbnail: reference?.thumbnail ?? orderedImageInputVisual(slot),
            };
          })}
          upload={upload}
        />
      }
      stagingFiles={editor.stagingFiles}
      onApply={editor.apply}
      onCancel={editor.cancel}
    />
  );
}

type GalleryImageTargetChange = {
  title: string;
  description: string;
};

const savedImageEditsMessage =
  "Your current image’s mask or annotations will stay saved. You can return to them later.";
const imageNumbersMessage =
  "Your image numbers will change. Update any image numbers in your prompt if needed.";

export type RequestGalleryImageTargetChange = (
  warning: GalleryImageTargetChange,
  onConfirm: () => void,
) => void;

export function galleryImageTargetChange(
  editor: ImageGuidanceState,
  asset: MediaAsset,
  orderedInputs: OrderedImageInput[],
  hasPrompt: boolean,
): GalleryImageTargetChange | null {
  if (![editor.supportsEditor, editor.guidance].some(Boolean)) return null;
  if (!orderedInputs.length) return null;
  if (editor.firstImage?.id === `asset:${asset.asset_id}`) return null;
  const renumber = orderedInputs[0].source !== "asset";
  if (editor.guidance) {
    return renumber
      ? {
          title: "Use this image as image 1?",
          description: `${imageNumbersMessage} ${savedImageEditsMessage}`,
        }
      : {
          title: "Use this image instead?",
          description: savedImageEditsMessage,
        };
  }
  if (![renumber, hasPrompt].every(Boolean)) return null;
  return {
    title: "Use this image as image 1?",
    description: imageNumbersMessage,
  };
}

export const confirmDroppedGalleryImageTargetChange: RequestGalleryImageTargetChange =
  ({ title, description }, onConfirm) => {
    if (window.confirm(`${title} ${description}`)) {
      onConfirm();
    }
  };
