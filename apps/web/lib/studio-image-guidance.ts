import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { OrderedImageInput } from "@/lib/media-studio-helpers";
import {
  mediaDownloadName,
  mediaInlineUrl,
  mediaThumbnailUrl,
  mediaVariantUrl,
  studioAssetFormat,
} from "@/lib/studio-media-urls";
import { toControlApiProxyPath } from "@/lib/media-paths";
import type { MediaAsset, StudioImageGuidanceCapabilities } from "@/lib/types";

export type GuidanceMode = keyof StudioImageGuidanceCapabilities;
export type ImageEditorSource = {
  id: string;
  draftKey: string | null;
  label: string;
  thumbnail: string | null;
  original: string | File;
  byteSize?: number;
  mimeType?: string | null;
};

export const guidanceLabels = {
  mask: {
    status: "Selected area",
    edit: "Edit selection",
    clear: "Clear selection",
  },
  markup: {
    status: "Annotated",
    edit: "Edit annotations",
    clear: "Clear annotations",
  },
} as const;

export function guidanceSupportsOutput(
  excludedFormats: string[] | undefined,
  output: unknown,
) {
  return (
    excludedFormats !== undefined && !excludedFormats.includes(String(output))
  );
}

export function galleryEditorSource(
  asset: MediaAsset,
): ImageEditorSource | null {
  if (asset.generation_kind !== "image") return null;
  if (["GIF", "SVG"].includes(studioAssetFormat(asset) ?? "")) return null;
  if (!mediaVariantUrl(asset, "original")) return null;
  const original = mediaInlineUrl(asset);
  if (!original) return null;
  return {
    id: `asset:${asset.asset_id}`,
    draftKey: `asset:${asset.asset_id}`,
    label: mediaDownloadName(asset),
    thumbnail: mediaThumbnailUrl(asset),
    original,
  };
}

function attachmentSource(attachment: AttachmentRecord) {
  const reference = attachment.referenceRecord;
  if (attachment.file) {
    return {
      original: attachment.file,
      byteSize: attachment.file.size,
      mimeType: attachment.file.type,
      label: attachment.file.name,
      thumbnail: attachment.previewUrl,
    };
  }
  const url = reference?.stored_url;
  if (!url) return null;
  return {
    original: toControlApiProxyPath(url) ?? url,
    byteSize: reference.file_size_bytes,
    mimeType: reference.mime_type,
    label: reference.original_filename || "Reference image",
    thumbnail: attachment.previewUrl ?? reference.thumb_url ?? url,
  };
}

export function referenceEditorSource(
  slot: OrderedImageInput,
  attachments: AttachmentRecord[],
): ImageEditorSource | null {
  if (slot.source === "asset") return galleryEditorSource(slot.asset);
  const attachmentId =
    slot.source === "reference" ? slot.attachmentId : slot.attachment.id;
  const attachment = attachments.find(({ id }) => id === attachmentId);
  if (!attachment) return null;
  const source = attachmentSource(attachment);
  return source
    ? {
        ...source,
        // Keep this staged identity when an upload is saved to the library.
        id: `attachment:${attachment.id}`,
        draftKey: attachment.referenceId
          ? `reference:${attachment.referenceId}`
          : null,
      }
    : null;
}

export function brushInputError(imageCount: number, hasVideo: boolean, options: Record<string, unknown>, capacity = 14) {
  if (imageCount !== 1) return "Brush guidance needs exactly one still image. Remove extra references first.";
  if (capacity < 2) return "This model has no room for the marked copy. Choose a model with two image slots.";
  if (hasVideo || options.reference_video_url) return "Remove the video to use Brush guidance.";
  if (options.mask_url) return "Use Brush or Mask separately. Clear the mask option to use Brush guidance.";
  return null;
}

export function brushSourceError(source: ImageEditorSource | null, output: unknown, options: Record<string, unknown>) {
  if (!source) return "Reopen image 1 before applying Brush guidance.";
  if (brushSourceBytes(source) > 50 * 1024 ** 2) return "Brush images must be 50 MB or smaller.";
  const format = brushSourceFormat(source);
  if (!format) return "Brush needs one still PNG, JPEG or WebP image.";
  return brushFormatError(format, output, options);
}
function brushSourceBytes(source: ImageEditorSource) {
  return source.byteSize ?? (source.original instanceof File ? source.original.size : 0);
}
function brushSourceFormat(source: ImageEditorSource) {
  const mime = source.mimeType || (source.original instanceof File ? source.original.type : "");
  const formats: Record<string, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };
  if (mime) return formats[mime] ?? null;
  return source.label.match(/\.(png|jpe?g|webp)$/i)?.[1].toLowerCase() ?? null;
}
function brushFormatError(format: string, output: unknown, options: Record<string, unknown>) {
  if (format === "webp" && ![undefined, "", "auto"].includes(options.background as string | undefined)) return "WebP references need Background set to Auto.";
  if (options.background === "transparent" && ["jpeg", "jpg"].includes(String(output))) return "Choose PNG or WebP for a transparent output.";
  return null;
}

export const brushGuidanceExplanation = "Brush marks point to the change; they are not the final color or shape. Image 1 stays clean. Image 2 is its aligned marked copy. Only Generate sends the request.";

export function maskInputError(imageCount: number, hasVideo: boolean, options: Record<string, unknown>) {
  if (imageCount < 1 || imageCount > 13) return "Use 1–13 images with a selection on image 1.";
  if (hasVideo) return "Remove the video to use the selected area.";
  if ((options.aspect_ratio ?? "auto") !== "auto") return "Set Aspect ratio to Auto to use the selected area.";
  if ((options.background ?? "auto") !== "auto") return "Set Background to Auto to use the selected area.";
  return null;
}
