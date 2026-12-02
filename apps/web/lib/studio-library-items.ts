import type { MediaAssetPickerItem, MediaReference } from "@/lib/types";
import {
  mediaPlaybackUrl,
  mediaThumbnailUrl,
  mediaVariantUrl,
  referencePlaybackUrl,
  referencePreviewUrl,
} from "@/lib/studio-media-urls";

export type StudioLibraryItem =
  | { asset: MediaAssetPickerItem; reference?: never }
  | { reference: MediaReference; asset?: never };
export type StudioLibraryKind = MediaReference["kind"];
export type StudioLibrarySource = "all" | "generated" | "uploaded";
export type StudioLibraryCapacity = Record<StudioLibraryKind, number>;

export function libraryItemId(item: StudioLibraryItem) {
  const path = item.asset
    ? item.asset.hero_original_path
    : item.reference.stored_path;
  if (path) return `file:${path}`;
  return item.asset
    ? `asset:${item.asset.asset_id}`
    : `reference:${item.reference.reference_id}`;
}

export function libraryItemKind(item: StudioLibraryItem): StudioLibraryKind {
  return item.asset
    ? (item.asset.generation_kind as StudioLibraryKind)
    : item.reference.kind;
}

export function libraryItemLabel(item: StudioLibraryItem) {
  return item.asset
    ? item.asset.prompt_summary || String(item.asset.asset_id)
    : item.reference.original_filename || item.reference.reference_id;
}

export function libraryItemPreview(item: StudioLibraryItem) {
  return item.asset
    ? (mediaThumbnailUrl(item.asset) ??
        (item.asset.generation_kind === "image"
          ? mediaVariantUrl(item.asset, "original")
          : null))
    : referencePreviewUrl(item.reference);
}

export function libraryItemPlayback(item: StudioLibraryItem) {
  return item.asset
    ? (mediaPlaybackUrl(item.asset) ??
        mediaVariantUrl(item.asset, "original") ??
        mediaVariantUrl(item.asset, "web"))
    : referencePlaybackUrl(item.reference);
}

export function libraryItemSource(item: StudioLibraryItem) {
  return item.asset ? "generated" : (item.reference.source ?? "saved");
}

export function mergeLibraryItems(
  current: StudioLibraryItem[],
  next: StudioLibraryItem[],
) {
  const byId = new Map(current.map((item) => [libraryItemId(item), item]));
  next.forEach((item) => {
    const id = libraryItemId(item);
    // A saved alias of an original remains usable without becoming a second tile.
    if (item.asset || !byId.get(id)?.asset) byId.set(id, item);
  });
  return [...byId.values()].sort(
    (left, right) =>
      libraryItemDate(right).localeCompare(libraryItemDate(left)) ||
      libraryItemId(left).localeCompare(libraryItemId(right)),
  );
}
function libraryItemDate(item: StudioLibraryItem) {
  return String(
    item.asset ? item.asset.created_at : (item.reference.created_at ?? ""),
  );
}
