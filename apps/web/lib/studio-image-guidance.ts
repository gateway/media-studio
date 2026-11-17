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
      label: attachment.file.name,
      thumbnail: attachment.previewUrl,
    };
  }
  const url = reference?.stored_url;
  if (!url) return null;
  return {
    original: toControlApiProxyPath(url) ?? url,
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
