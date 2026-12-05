"use client";

import {
  AudioLines,
  Check,
  ImageIcon,
  LoaderCircle,
  Play,
  Square,
  Trash2,
} from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import {
  libraryItemId,
  libraryItemKind,
  libraryItemLabel,
  libraryItemPreview,
  libraryItemSource,
  type StudioLibraryItem,
} from "@/lib/studio-library-items";

export function StudioReferenceLibraryItem({
  item,
  selectedOrder,
  disabled,
  deleting,
  actionLabel,
  onPreview,
  onSelect,
  onDelete,
}: {
  item: StudioLibraryItem;
  selectedOrder: number;
  disabled: boolean;
  deleting: boolean;
  actionLabel?: string;
  onPreview: (item: StudioLibraryItem) => void;
  onSelect: (item: StudioLibraryItem) => void;
  onDelete: (id: string) => void;
}) {
  const label = libraryItemLabel(item);
  const kind = libraryItemKind(item);
  const source = libraryItemSource(item);
  const id = item.asset
    ? `asset-${item.asset.asset_id}`
    : item.reference.reference_id;
  return (
    <article
      data-testid={`studio-reference-library-item-${id}`}
      data-selected={Boolean(selectedOrder)}
      className="studio-library-tile"
    >
      <TilePreview item={item} onPreview={onPreview} />
      <TileSelection
        label={actionLabel ?? `Select ${label}`}
        order={selectedOrder}
        disabled={deleting || disabled}
        onSelect={() => onSelect(item)}
      />
      <TileDelete item={item} deleting={deleting} onDelete={onDelete} />
      <TileMedia item={item} />
      <span className="sr-only">
        {libraryItemId(item)} ·{" "}
        {source === "saved" ? "Saved reference; source unknown" : source} ·{" "}
        {kind}
      </span>
    </article>
  );
}

const MEDIA_ICONS = { image: ImageIcon, video: Play, audio: AudioLines };
function TilePreview({
  item,
  onPreview,
}: {
  item: StudioLibraryItem;
  onPreview: (item: StudioLibraryItem) => void;
}) {
  const label = libraryItemLabel(item);
  const kind = libraryItemKind(item);
  const preview = libraryItemPreview(item);
  const source = libraryItemSource(item);
  const Icon = MEDIA_ICONS[kind];
  return (
    <button
      type="button"
      className="studio-library-preview"
      aria-label={`Preview ${label}`}
      title={`${label} · ${source === "saved" ? "Saved reference (source unknown)" : source}`}
      onClick={() => onPreview(item)}
    >
      {preview && kind !== "audio" ? (
        <img src={preview} alt={label} loading="lazy" decoding="async" />
      ) : (
        <Icon aria-hidden="true" className="studio-library-placeholder" />
      )}
    </button>
  );
}
function TileSelection({
  label,
  order,
  disabled,
  onSelect,
}: {
  label: string;
  order: number;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className="studio-library-select"
      aria-label={label}
      aria-pressed={Boolean(order)}
      disabled={disabled}
      onClick={onSelect}
    >
      {order ? (
        <>
          <Check aria-hidden="true" />
          <span>{order}</span>
        </>
      ) : (
        <Square aria-hidden="true" />
      )}
    </button>
  );
}
function TileDelete({
  item,
  deleting,
  onDelete,
}: {
  item: StudioLibraryItem;
  deleting: boolean;
  onDelete: (id: string) => void;
}) {
  if (!item.reference) return null;
  const reference = item.reference;
  return (
    <IconButton
      icon={deleting ? LoaderCircle : Trash2}
      className="studio-library-delete"
      onClick={() => onDelete(reference.reference_id)}
      disabled={deleting}
      appearance="admin"
      size="compact"
      quiet
      aria-label={`Delete ${libraryItemLabel(item)} from the library`}
      title="Remove saved reference from library"
      iconClassName={deleting ? "animate-spin" : undefined}
    />
  );
}
function TileMedia({ item }: { item: StudioLibraryItem }) {
  const kind = libraryItemKind(item);
  const Icon = MEDIA_ICONS[kind];
  const duration = item.asset
    ? item.asset.duration_seconds
    : item.reference.duration_seconds;
  return (
    <>
      <span className="studio-library-media" title={kind}>
        <Icon aria-hidden="true" />
        <span className="sr-only">{kind}</span>
      </span>
      {kind !== "image" && duration != null ? (
        <span className="studio-library-duration">
          {Math.floor(duration / 60)}:
          {String(Math.floor(duration % 60)).padStart(2, "0")}
        </span>
      ) : null}
    </>
  );
}
