"use client";

import { Image as ImageIcon, Play, Trash2, X } from "lucide-react";
import type { HTMLAttributes } from "react";

import {
  studioPreviewFallbackClassName,
  studioPreviewOverlayClassName,
} from "@/components/studio/studio-theme";
import type { StudioReferencePreview } from "@/lib/media-studio-helpers";
import { cn } from "@/lib/utils";

type StudioStagedMediaTileProps = {
  preview: StudioReferencePreview;
  visualUrl?: string | null;
  footerLabel?: string | null;
  positionBadge?: React.ReactNode;
  previewBadge?: React.ReactNode;
  onOpenPreview: (preview: StudioReferencePreview) => void;
  onRemove?: () => void;
  overlayControls?: React.ReactNode;
  replaceControl?: React.ReactNode;
  className?: string;
  tileClassName?: string;
  testId?: string;
  dropTarget?: Pick<
    HTMLAttributes<HTMLDivElement>,
    "onDragOver" | "onDragLeave" | "onDrop"
  >;
};

export function StudioStagedMediaTile({
  preview,
  visualUrl,
  footerLabel,
  positionBadge,
  previewBadge,
  onOpenPreview,
  onRemove,
  overlayControls,
  replaceControl,
  className,
  tileClassName,
  testId,
  dropTarget,
}: StudioStagedMediaTileProps) {
  const audio = preview.kind === "audios";
  const image = preview.kind === "images";
  const RemoveIcon = image ? Trash2 : X;

  return (
    <div
      {...dropTarget}
      data-testid={testId}
      className={cn(
        "group relative",
        image && "studio-staged-image-tile",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => onOpenPreview(preview)}
        className={cn(
          "surface-preview-frame relative h-full w-full overflow-hidden text-left",
          tileClassName,
        )}
        title={preview.label}
        aria-label={audio ? `Preview audio: ${preview.label}` : undefined}
      >
        <StudioStagedMediaVisual preview={preview} visualUrl={visualUrl} />
        {previewBadge}
        {footerLabel ? (
          <div className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-[0.5rem] font-semibold uppercase leading-[1.15] tracking-[0.1em] text-white/92">
            {footerLabel}
          </div>
        ) : null}
      </button>
      {positionBadge}
      {replaceControl ? (
        <div className="studio-staged-media-replace absolute z-10">
          {replaceControl}
        </div>
      ) : null}
      {onRemove ? (
        <button
          type="button"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRemove();
          }}
          data-testid={testId ? `${testId}-remove` : undefined}
          className="studio-staged-media-remove studio-slot-utility-button absolute right-1.5 top-1.5 z-10 inline-flex h-8 w-8 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100"
          aria-label={`Remove ${preview.label}`}
          title={`Remove ${preview.label}`}
        >
          <RemoveIcon className="size-3.5" />
        </button>
      ) : null}
      {overlayControls}
    </div>
  );
}

function StudioStagedMediaVisual({
  preview,
  visualUrl,
}: Pick<StudioStagedMediaTileProps, "preview" | "visualUrl">) {
  if (preview.kind === "videos")
    return <StudioStagedVideoVisual preview={preview} visualUrl={visualUrl} />;
  if (preview.kind === "audios") {
    return (
      <span className="studio-staged-audio-content">
        <Play aria-hidden="true" className="studio-staged-audio-icon size-4" />
        <span className="studio-staged-audio-filename">{preview.label}</span>
      </span>
    );
  }
  const src = visualUrl ?? preview.url;
  return src ? (
    <img
      src={src}
      alt={preview.label}
      loading="eager"
      fetchPriority="high"
      decoding="async"
      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
    />
  ) : (
    <span className={studioPreviewFallbackClassName()}>
      <ImageIcon className="size-5" />
    </span>
  );
}

function StudioStagedVideoVisual({
  preview,
  visualUrl,
}: Pick<StudioStagedMediaTileProps, "preview" | "visualUrl">) {
  const videoPoster =
    preview.posterUrl ?? (visualUrl !== preview.url ? visualUrl : null);
  if (!videoPoster && !preview.url) {
    return (
      <span className={studioPreviewFallbackClassName()}>
        <Play className="size-5" />
      </span>
    );
  }
  return (
    <>
      {videoPoster ? (
        <img
          src={videoPoster}
          alt={preview.label}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
      ) : (
        <video
          src={preview.url}
          muted
          playsInline
          preload="metadata"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
        />
      )}
      <span className={studioPreviewOverlayClassName()}>
        <Play className="size-4 text-white" />
      </span>
    </>
  );
}
