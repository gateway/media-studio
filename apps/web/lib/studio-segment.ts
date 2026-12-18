import type { MediaModelSummary } from "@/lib/types";
import { singleImageInputError } from "@/lib/studio-layers";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset } from "@/lib/types";
import { orderedTextError, orderedTextRules } from "@/lib/studio-ordered-text";
import type { EditableImageGuidance, Mark } from "@/lib/studio-image-editor-marks";

export const SEGMENT_MODEL = "nano-banana-3-segment";
export function segmentImageCount(options: Record<string, unknown>) {
  return Array.isArray(options.objects) && options.objects.length ? options.objects.length : 1;
}
function segmentPromptError(model: MediaModelSummary, prompt: string) {
  const limit = Number(model.prompt?.max_chars ?? 500);
  return prompt.length > limit ? `Keep the optional prompt to ${limit} characters or fewer.` : null;
}
function segmentDescriptionError(model: MediaModelSummary, options: Record<string, unknown>) {
  const schema = model.studio_dynamic_options?.find((option) => option.key === "objects") ?? {};
  return orderedTextError(options.objects, orderedTextRules(schema));
}
export function segmentInputError(model: MediaModelSummary | null, prompt: string, options: Record<string, unknown>, attachments: AttachmentRecord[], source: MediaAsset | null, priorError: string | null = null) {
  if (priorError) return priorError;
  if (model?.key !== SEGMENT_MODEL) return null;
  return segmentPromptError(model, prompt) ?? segmentDescriptionError(model, options) ?? singleImageInputError(attachments, source, "cut objects out of");
}
function invalidSegmentMark(mark: Mark) {
  return !["rectangle", "ellipse"].includes(mark.tool) || mark.start.x === mark.end.x || mark.start.y === mark.end.y;
}
function invalidSegmentGuidance(guidance: EditableImageGuidance) {
  return guidance.mode !== "markup" || !guidance.marks.length || guidance.marks.some(invalidSegmentMark);
}
function hasSegmentTarget(options: Record<string, unknown>, guidance: EditableImageGuidance | null) {
  return Boolean(guidance) || Boolean(options.marked_image_url) || (Array.isArray(options.objects) && options.objects.length > 0);
}
export function segmentSelectionError(model: MediaModelSummary | null, options: Record<string, unknown>, guidance: EditableImageGuidance | null) {
  if (model?.key !== SEGMENT_MODEL) return null;
  if (guidance && invalidSegmentGuidance(guidance)) return "Use Rectangle or Ellipse to mark objects. The marks will be sent in red.";
  return hasSegmentTarget(options, guidance) ? null : "Name the objects to cut out, mark them on the image, or do both.";
}
export function segmentComposerRail<T extends string>(model: MediaModelSummary | null, rail: T): T | "multi-image" {
  return model?.key === SEGMENT_MODEL ? "multi-image" : rail;
}
