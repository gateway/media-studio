import { upscaleInputError } from "@/lib/studio-upscale";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import {
  isPresetSlotFilled,
  isFrameReferenceVideoModel,
  modelInputLimit,
  type PresetSlotState,
  type StandardComposerLayout,
  type StructuredPresetImageSlot,
  type StructuredPresetTextField,
} from "@/lib/media-studio-helpers";
import { presetRequirementMessage } from "@/lib/studio-gallery";
import { motionControlVideoInputError } from "@/lib/studio-motion-validation";
import type { MediaAsset, MediaModelSummary, MediaPreset } from "@/lib/types";
import { stillReferenceInputError } from "@/lib/studio-still-references";
import { isRecord } from "@/lib/utils";

export function studioPresetRequirementError({
  presetDetailPending,
  structuredPresetActive,
  currentPresetCompatibleWithModel,
  currentPreset,
  structuredPresetTextFields,
  structuredPresetImageSlots,
  presetInputValues,
  presetSlotStates,
  attachments,
  sourceAsset,
}: {
  presetDetailPending: boolean;
  structuredPresetActive: boolean;
  currentPresetCompatibleWithModel: boolean;
  currentPreset: MediaPreset | null;
  structuredPresetTextFields: StructuredPresetTextField[];
  structuredPresetImageSlots: StructuredPresetImageSlot[];
  presetInputValues: Record<string, string>;
  presetSlotStates: Record<string, PresetSlotState>;
  attachments: AttachmentRecord[];
  sourceAsset: MediaAsset | null;
}) {
  if (presetDetailPending) return "Preset details are still loading.";
  if (structuredPresetActive) {
    const field = structuredPresetTextFields.find(
      (field) =>
        field.required &&
        !String(
          presetInputValues[field.key] ?? field.defaultValue ?? "",
        ).trim(),
    );
    if (field)
      return `The preset ${currentPreset?.label} requires the text field ${field.label}.`;
    const slot = structuredPresetImageSlots.find(
      (slot) =>
        slot.required && !isPresetSlotFilled(presetSlotStates[slot.key]),
    );
    return slot
      ? `The preset ${currentPreset?.label} requires the image slot ${slot.label}.`
      : null;
  }
  return currentPresetCompatibleWithModel
    ? presetRequirementMessage(currentPreset, attachments, sourceAsset)
    : null;
}

function requiredImageCountError(
  model: MediaModelSummary | null,
  filled: number,
) {
  const imageInputSpec = isRecord(model?.image_inputs)
    ? model.image_inputs
    : null;
  const rawRequiredMin = imageInputSpec?.required_min;
  const required = Number(rawRequiredMin);
  if (!Number.isFinite(required) || required <= 0 || filled >= required)
    return null;
  return required === 1
    ? "Add a source image before generating with this image-to-image model."
    : `Add ${required} source images before generating with this image-to-image model.`;
}

function seedanceFrameError(firstFrames: number, lastFrames: number, references: number, happywan: boolean) {
  if (lastFrames > 0 && firstFrames === 0 && !happywan)
    return "Add a start frame before the end frame.";
  if (references > 0 && firstFrames + lastFrames > 0)
    return "Use either frames or references. Remove one group before generating.";
  if (firstFrames > 1 || lastFrames > 1)
    return "Use at most one start frame and one end frame.";
  return null;
}

export function seedanceInputError(model: MediaModelSummary | null, attachments: AttachmentRecord[]) {
  if (!isFrameReferenceVideoModel(model?.key)) return null;
  const firstFrames = attachments.filter(({ role }) => role === "first_frame");
  const lastFrames = attachments.filter(({ role }) => role === "last_frame");
  const references = attachments.filter(({ role }) => role === "reference");
  const frameError = seedanceFrameError(firstFrames.length, lastFrames.length, references.length, Boolean(model?.key.startsWith("happywan")));
  if (frameError) return frameError;
  const limits = [
    ["images", "image_inputs"],
    ["videos", "video_inputs"],
    ["audios", "audio_inputs"],
  ] as const;
  for (const [kind, input] of limits) {
    const limit = modelInputLimit(model, input);
    if (references.filter((attachment) => attachment.kind === kind).length > limit)
      return `This model accepts at most ${limit} reference ${kind === "audios" ? "audio files" : kind}.`;
  }
  return null;
}

export function studioRequiredInputError({
  slots,
  model,
  attachments,
  sourceAsset,
  optionValues,
  stagedImageCount,
  structuredPresetImageInputCount,
}: {
  slots: StandardComposerLayout["slots"];
  model: MediaModelSummary | null;
  attachments: AttachmentRecord[];
  sourceAsset: MediaAsset | null;
  optionValues: Record<string, unknown>;
  stagedImageCount: number;
  structuredPresetImageInputCount: number;
}) {
  const missing = slots.find(
    (slot) => slot.visible && slot.required && !slot.filled,
  );
  if (missing)
    return `Add ${missing.label.toLowerCase()} before generating with this model.`;
  const upscaleError = upscaleInputError({ model, attachments, sourceAsset });
  if (upscaleError) return upscaleError;
  const stillError = stillReferenceInputError({ model, attachments, sourceAsset, options: optionValues });
  if (stillError) return stillError;
  const motionError = motionControlVideoInputError({
    model,
    attachments,
    sourceAsset,
    optionValues,
  });
  if (motionError) return motionError;
  return requiredImageCountError(
    model,
    stagedImageCount + structuredPresetImageInputCount,
  );
}
