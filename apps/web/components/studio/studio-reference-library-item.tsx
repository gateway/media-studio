"use client";

import { Square, LoaderCircle, Trash2 } from "lucide-react";

import { MediaBrowserItem } from "@/components/media/media-browser-item";
import { IconButton } from "@/components/ui/icon-button";
import type { MediaReference } from "@/lib/types";
import { formatDateTime } from "@/lib/utils";

type StudioReferenceLibraryItemProps = {
  item: MediaReference;
  kind: "image" | "video" | "audio" | "all";
  actionLabel?: string;
  deleting: boolean;
  onPreview: (item: MediaReference) => void;
  onSelect: (item: MediaReference) => void;
  onDelete: (referenceId: string) => void;
};

function referenceDimensions(item: MediaReference) {
  if (!item.width || !item.height) return "Unknown size";
  return `${item.width}x${item.height}`;
}

function referencePreviewUrl(item: MediaReference) {
  if (item.kind === "audio") return null;
  return (
    item.thumb_url ??
    item.poster_url ??
    (item.kind === "image" ? item.stored_url : null)
  );
}

function defaultActionLabel(kind: StudioReferenceLibraryItemProps["kind"]) {
  if (kind === "all") return "Use reference";
  if (kind === "video") return "Use video";
  if (kind === "audio") return "Use audio";
  return "Use image";
}

export function StudioReferenceLibraryItem({
  item,
  kind,
  actionLabel,
  deleting,
  onPreview,
  onSelect,
  onDelete,
}: StudioReferenceLibraryItemProps) {
  const audio = item.kind === "audio";
  const label = item.original_filename ?? item.reference_id;
  const selectLabel = actionLabel ?? defaultActionLabel(kind);
  const lastUsedLabel = item.last_used_at
    ? formatDateTime(item.last_used_at)
    : "never";
  const sizeLabel = `${Math.max(1, Math.round(item.file_size_bytes / 1024))} KB`;
  const details = audio
    ? sizeLabel
    : `${referenceDimensions(item)} · ${sizeLabel}`;

  return (
    <MediaBrowserItem
      testId={`studio-reference-library-item-${item.reference_id}`}
      label={label}
      layout={audio ? "audio" : "tile"}
      previewUrl={referencePreviewUrl(item)}
      previewLabel={`Preview ${label}`}
      previewTitle={`${label} · ${details} · Last used ${lastUsedLabel}`}
      onPreview={() => onPreview(item)}
      metadata={
        <>
          <div>{details}</div>
          <div>Last used {lastUsedLabel}</div>
        </>
      }
      actions={
        <>
          <IconButton
            icon={Square}
            tone="primary"
            onClick={() => onSelect(item)}
            appearance="admin"
            size="compact"
            quiet
            disabled={deleting}
            aria-label={selectLabel}
            title={selectLabel}
          />
          <IconButton
            icon={deleting ? LoaderCircle : Trash2}
            onClick={() => onDelete(item.reference_id)}
            disabled={deleting}
            tone="danger"
            appearance="admin"
            size="compact"
            quiet
            iconClassName={deleting ? "animate-spin" : undefined}
            aria-label={`Delete ${label} from the library`}
            title="Delete from library"
          />
        </>
      }
    />
  );
}
