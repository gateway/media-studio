"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  CircleAlert,
  Download,
  FileText,
  Heart,
  Image as ImageIcon,
  Layers3,
  LoaderCircle,
  Music2,
  Play,
} from "lucide-react";

import {
  jobStatusLabel,
  mediaThumbnailUrl,
  prettifyModelLabel,
} from "@/lib/media-studio-helpers";
import { galleryTileSizeBand, type GalleryTile } from "@/lib/studio-gallery";
import {
  mediaDownloadName,
  mediaDownloadUrl,
  mediaVariantUrl,
  studioAssetFormat,
} from "@/lib/studio-media-urls";
import type { MediaAsset } from "@/lib/types";
import { cn } from "@/lib/utils";
import { studioAssetLabel } from "@/lib/studio-asset-label";

type StudioGalleryTileProps = {
  tile: GalleryTile;
  index: number;
  selectedAssetId: string | number | null;
  favoriteAssetIdBusy: string | number | null;
  onSelectAsset: (assetId: string | number) => void;
  onSelectFailedJob: (jobId: string) => void;
  onDragAsset: (
    event: React.DragEvent<HTMLDivElement>,
    asset: MediaAsset | null,
  ) => void;
  onToggleFavorite: (asset: MediaAsset | null) => void;
};

function tileBandClassName(tile: GalleryTile) {
  const band = galleryTileSizeBand(tile);
  if (band === "tall") {
    return "row-span-5";
  }
  if (band === "short") {
    return "row-span-2";
  }
  return "row-span-3";
}

export function StudioGalleryTile({
  tile,
  index,
  selectedAssetId,
  favoriteAssetIdBusy,
  onSelectAsset,
  onSelectFailedJob,
  onDragAsset,
  onToggleFavorite,
}: StudioGalleryTileProps) {
  const format = studioAssetFormat(tile.asset);
  const download = mediaVariantUrl(tile.asset, "original") ? mediaDownloadUrl(tile.asset) : null;
  const [hovered, setHovered] = useState(false);
  const batchTile = tile.batch;
  const batchJob = tile.job;
  const assetId = tile.asset?.asset_id;
  const inspectableAsset = assetId != null && !batchTile;
  const selected = inspectableAsset && assetId === selectedAssetId;
  const failedBatchTile = Boolean(batchTile && batchJob?.status === "failed");
  const canInspect = inspectableAsset || failedBatchTile;
  const modelLabel = prettifyModelLabel(
    batchJob?.model_key ?? tile.asset?.model_key ?? batchTile?.model_key,
  );
  const status = batchJob?.status ?? batchTile?.status;

  function selectTile() {
    if (inspectableAsset) {
      onSelectAsset(assetId);
    } else if (failedBatchTile && batchJob?.job_id) {
      onSelectFailedJob(batchJob.job_id);
    }
  }

  return (
    <div
      data-testid={
        batchTile ? "studio-gallery-batch-card" : "studio-gallery-card"
      }
      data-asset-id={assetId?.toString()}
      data-job-id={tile.job?.job_id ?? undefined}
      data-generation-kind={tile.asset?.generation_kind ?? undefined}
      draggable={inspectableAsset && format !== "SVG"}
      onDragStart={(event) => onDragAsset(event, tile.asset)}
      onPointerEnter={(event) => {
        if (event.pointerType !== "touch") setHovered(true);
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => setHovered(false)}
      className={cn(
        "studio-gallery-tile group",
        tileBandClassName(tile),
        selected ? "studio-gallery-tile-selected" : "",
        failedBatchTile ? "cursor-pointer" : "",
        inspectableAsset ? "cursor-pointer" : "",
        inspectableAsset ? "cursor-grab active:cursor-grabbing" : "",
      )}
    >
      <StudioGalleryTilePreview tile={tile} eager={index < 4} format={format} hovered={hovered && !batchTile} />
      <div className="studio-gallery-scrim" />
      {canInspect ? (
        <button
          type="button"
          className="studio-gallery-select"
          aria-label={
            failedBatchTile
              ? `View details for failed ${modelLabel} job`
              : `Inspect ${format ?? tile.asset?.generation_kind ?? "media"}: ${studioAssetLabel(tile.asset, tile.label)}`
          }
          aria-pressed={selected}
          onClick={selectTile}
        />
      ) : null}
      {batchTile ? (
        <StudioGalleryJobState
          status={status}
          failed={failedBatchTile}
          modelLabel={modelLabel}
        />
      ) : null}
      {!batchTile ? (
        <div className="studio-gallery-footer">
          <div className="studio-gallery-icon-row">
            <div className="studio-icon-button studio-gallery-icon-button-sm">
              <StudioGalleryTileIcon
                format={format}
                kind={tile.asset?.generation_kind}
              />
            </div>
            {download ? (
              <a
                href={download}
                download
                aria-label={`Download ${format ?? "original media"}`}
                className="studio-icon-button studio-gallery-icon-button-sm pointer-events-auto"
              >
                <Download className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}
            {tile.asset?.asset_id != null ? (
              <button
                type="button"
                data-testid="studio-favorite-toggle"
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleFavorite(tile.asset ?? null);
                }}
                disabled={favoriteAssetIdBusy === tile.asset.asset_id}
                className={cn(
                  "studio-icon-button studio-gallery-icon-button-sm studio-gallery-favorite",
                  tile.asset.favorited ? "studio-icon-button-favorite" : "",
                  favoriteAssetIdBusy === tile.asset.asset_id
                    ? "opacity-60"
                    : "",
                )}
                aria-label={
                  tile.asset.favorited
                    ? "Unfavorite media asset"
                    : "Favorite media asset"
                }
                aria-pressed={Boolean(tile.asset.favorited)}
              >
                <Heart
                  className={cn(
                    "size-3.5",
                    tile.asset.favorited ? "fill-current" : "",
                  )}
                />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function StudioGalleryTilePreview({
  tile,
  eager,
  format,
  hovered,
}: {
  tile: GalleryTile;
  eager: boolean;
  format: string | undefined;
  hovered: boolean;
}) {
  if (format === "SVG")
    return <StudioGallerySvgPreview tile={tile} eager={eager} />;
  const preview = format === "GIF"
    ? mediaVariantUrl(tile.asset, "thumb") ?? mediaVariantUrl(tile.asset, "poster")
    : mediaThumbnailUrl(tile.asset);
  return (
    <>
      {preview ? <StudioGalleryImage tile={tile} eager={eager} src={preview} /> : <div className="studio-gallery-placeholder h-full w-full" />}
      {hovered ? (
        <StudioGalleryHoverPreview asset={tile.asset} />
      ) : null}
    </>
  );
}

function StudioGalleryHoverPreview({ asset }: { asset: GalleryTile["asset"] }) {
  const [failed, setFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = videoRef.current;
    // Strict Mode replays cleanup on mount, so setup must resume playback too.
    if (element) void element.play().catch(() => undefined);
    return () => element?.pause();
  }, []);
  const video = asset?.generation_kind === "video";
  if (!video && studioAssetFormat(asset) !== "GIF") return null;
  const preview = mediaVariantUrl(asset, "web");
  // Hover must never fall back to the full original (some imported assets alias it).
  if (!preview || failed || preview === mediaVariantUrl(asset, "original")) return null;
  const props = {
    src: preview,
    className: "studio-gallery-hover-preview",
    onError: () => setFailed(true),
  };
  return video ? (
    <video {...props} ref={videoRef} autoPlay muted loop playsInline aria-hidden="true" />
  ) : (
    <img {...props} alt="" aria-hidden="true" />
  );
}

function StudioGallerySvgPreview({
  tile,
  eager,
}: {
  tile: GalleryTile;
  eager: boolean;
}) {
  const [failedPreviews, setFailedPreviews] = useState<string[]>([]);
  const preview = [
    mediaThumbnailUrl(tile.asset),
    mediaVariantUrl(tile.asset, "original"),
  ].find((url) => url && !failedPreviews.includes(url));
  return preview ? (
    <StudioGalleryImage
      tile={tile}
      eager={eager}
      src={preview}
      onError={() => setFailedPreviews((urls) => [...urls, preview])}
    />
  ) : (
    <StudioGalleryFile asset={tile.asset} />
  );
}

function StudioGalleryImage({
  tile,
  eager,
  src,
  onError,
}: {
  tile: GalleryTile;
  eager: boolean;
  src: string;
  onError?: () => void;
}) {
  return (
    <img
      src={src}
      alt={studioAssetLabel(tile.asset, tile.label)}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : "auto"}
      decoding="async"
      onError={onError}
      className={cn(
        "transition duration-500 group-hover:scale-[1.03]",
        onError && "studio-gallery-svg-preview",
      )}
    />
  );
}

function StudioGalleryFile({ asset }: { asset: GalleryTile["asset"] }) {
  const name = mediaDownloadName(asset);
  return (
    <div className="studio-gallery-placeholder h-full w-full">
      <div className="studio-gallery-file">
        <FileText aria-hidden="true" className="size-8" />
        <span>SVG preview unavailable</span>
        <span className="studio-gallery-file-name" title={name}>
          {name}
        </span>
      </div>
    </div>
  );
}

function StudioGalleryTileIcon({
  format,
  kind,
}: {
  format?: string;
  kind?: string | null;
}) {
  if (format) return <span className="text-[0.6rem]">{format}</span>;
  if (kind === "video") return <Play className="size-3.5" />;
  if (kind === "audio") return <Music2 className="size-3.5" />;
  return <ImageIcon className="size-3.5" />;
}

function StudioGalleryJobState({
  status,
  failed,
  modelLabel,
}: {
  status: string | null | undefined;
  failed: boolean;
  modelLabel: string;
}) {
  return (
    <div className="studio-gallery-overlay" data-status={status}>
      <div className="studio-gallery-state-visual" aria-hidden="true">
        {status === "queued" ? (
          <Layers3 className="size-10" />
        ) : failed ? (
          <ImageIcon className="size-10" />
        ) : (
          <LoaderCircle className="size-10 animate-spin" />
        )}
      </div>
      <div className="studio-gallery-state-footer">
        <span className="studio-gallery-state-label">
          {failed ? (
            <CircleAlert className="studio-gallery-state-danger size-4" />
          ) : status === "queued" ? (
            <Layers3 className="size-4" />
          ) : null}
          {jobStatusLabel(status)}
        </span>
        {failed ? (
          <span className="studio-gallery-state-details">
            View details
            <ChevronRight className="size-4" />
          </span>
        ) : null}
      </div>
      <span className="sr-only">{modelLabel}</span>
      {failed ? (
        <span className="sr-only">
          Render failed. Open this tile to review the issue and retry in Studio.
        </span>
      ) : null}
    </div>
  );
}
