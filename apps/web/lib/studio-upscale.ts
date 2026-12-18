import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary, MediaReference } from "@/lib/types";

export function isPromptlessUpscale(modelKey: string | null | undefined) {
  return modelKey === "nano-banana-3-upscale";
}

function upscaleFormatError(mime: string | null | undefined, name: string | null | undefined) {
  const path = (name ?? "").split(/[?#]/)[0];
  const unsupportedExtension = /\.[a-z0-9]+$/i.test(path) && !/\.(png|jpe?g)$/i.test(path);
  return ((mime && !["image/jpeg", "image/png"].includes(mime)) || unsupportedExtension)
    ? "Use a JPEG or PNG image to upscale." : null;
}

function upscaleSizeError(bytes: number) {
  return bytes > 50 * 1024 ** 2 ? "Choose an image of 50 MB or smaller." : null;
}

function upscaleDimensionError(dimensions: { width?: number | null; height?: number | null } | null) {
  if (!dimensions) return null;
  const { width, height } = dimensions;
  // Upload dimensions are checked from the actual pixels by backend validation.
  if (width == null || height == null) return null;
  const sidesValid = Math.min(width, height) >= 16 && Math.max(width, height) <= 16384;
  const ratio = width / height;
  const ratioValid = ratio >= 1 / 8 && ratio <= 8;
  return [Number.isFinite(width), Number.isFinite(height), sidesValid, ratioValid, width * height <= 67108864].every(Boolean)
    ? null : "Use sides of 16–16,384 pixels, at most 67,108,864 pixels total, and an aspect ratio from 1:8 to 8:1.";
}

function upscaleReferenceError(reference: MediaReference) {
  return upscaleFormatError(reference.mime_type, reference.original_filename) ??
    upscaleSizeError(reference.file_size_bytes) ?? upscaleDimensionError(reference);
}

function upscaleAttachmentError(image: AttachmentRecord) {
  if (image.file) return upscaleFormatError(image.file.type, image.file.name) ??
    upscaleSizeError(image.file.size) ?? upscaleDimensionError(image);
  if (image.referenceRecord) return upscaleReferenceError(image.referenceRecord);
  return upscaleDimensionError(image);
}

function upscaleAssetError(source: MediaAsset) {
  const name = source.hero_original_path || source.hero_original_url;
  return upscaleFormatError(null, name) ?? upscaleDimensionError(source);
}

export function upscaleInputError({ model, attachments, sourceAsset }: {
  model: MediaModelSummary | null;
  attachments: AttachmentRecord[];
  sourceAsset: MediaAsset | null;
}) {
  if (!isPromptlessUpscale(model?.key)) return null;
  if (attachments.some(({ kind }) => kind !== "images")) return "Use one JPEG or PNG image to upscale.";
  if (sourceAsset && sourceAsset.generation_kind !== "image") return "Use one JPEG or PNG image to upscale.";
  if (attachments.length + Number(Boolean(sourceAsset)) !== 1) return "Choose exactly one image to upscale.";
  if (sourceAsset) return upscaleAssetError(sourceAsset);
  return upscaleAttachmentError(attachments[0]);
}
