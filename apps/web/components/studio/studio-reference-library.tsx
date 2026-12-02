"use client";

import { LoaderCircle, ScanLine, X } from "lucide-react";
import { useId, useState, type RefObject } from "react";
import { StudioImageLightbox } from "@/components/studio/studio-image-lightbox";
import {
  StudioBrowserGrid,
  StudioBrowserLoadSentinel,
  StudioBrowserOverlay,
  StudioBrowserSearchInput,
} from "@/components/studio/studio-browser-surface";
import { StudioReferenceLibraryItem } from "@/components/studio/studio-reference-library-item";
import { StudioStatusCallout } from "@/components/studio/studio-status-callout";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { ToastBanner } from "@/components/ui/toast-banner";
import { useStudioLibraryFeed } from "@/hooks/studio/use-studio-library-feed";
import { useAdminActionNotice } from "@/hooks/use-admin-action-notice";
import {
  libraryItemId,
  libraryItemKind,
  libraryItemLabel,
  libraryItemPlayback,
  libraryItemPreview,
  type StudioLibraryCapacity,
  type StudioLibraryItem,
  type StudioLibraryKind,
  type StudioLibrarySource,
} from "@/lib/studio-library-items";
import type { MediaReference } from "@/lib/types";

type StudioReferenceLibraryProps = {
  kind?: StudioLibraryKind | "all";
  browseAllKinds?: boolean;
  allowedKinds?: StudioLibraryKind[];
  capacity?: StudioLibraryCapacity;
  maxSelection?: number;
  title: string;
  actionLabel?: string;
  onClose: () => void;
  returnFocusFallback?: RefObject<HTMLElement | null>;
  onSelect?: (reference: MediaReference) => void;
  onAdd?: (items: StudioLibraryItem[]) => Promise<void> | void;
};
const ALL_KINDS: StudioLibraryKind[] = ["image", "video", "audio"];
const KIND_LABELS = {
  all: "All",
  image: "Images",
  video: "Videos",
  audio: "Audio",
};
const SOURCE_LABELS = {
  all: "All sources",
  generated: "Generated",
  uploaded: "Uploaded",
};

function LibraryFilters<T extends string>({
  label,
  values,
  labels,
  value,
  onChange,
}: {
  label: string;
  values: T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="studio-library-filters" role="group" aria-label={label}>
      {values.map((option) => (
        <button
          key={option}
          className="studio-library-filter"
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}

export function StudioReferenceLibrary({
  kind = "image",
  browseAllKinds = false,
  allowedKinds,
  capacity,
  maxSelection = 1,
  title,
  actionLabel,
  onClose,
  onSelect = () => {},
  onAdd,
  returnFocusFallback,
}: StudioReferenceLibraryProps) {
  const eligibleKinds = allowedKinds ?? libraryKinds(kind);
  const visibleKinds = browseAllKinds ? ALL_KINDS : eligibleKinds;
  const [mediaFilter, setMediaFilter] = useState<StudioLibraryKind | "all">(
    "all",
  );
  const [source, setSource] = useState<StudioLibrarySource>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<StudioLibraryItem[]>([]);
  const [previewItem, setPreviewItem] = useState<StudioLibraryItem | null>(
    null,
  );
  const [deletingReferenceId, setDeletingReferenceId] = useState<string | null>(
    null,
  );
  const [backfilling, setBackfilling] = useState(false);
  const scanNotice = useAdminActionNotice();
  const [adding, setAdding] = useState(false);
  const searchId = useId();
  const queryKind = libraryQueryKind(mediaFilter, visibleKinds);
  const feed = useStudioLibraryFeed(queryKind, source, search, visibleKinds);

  function canSelect(item: StudioLibraryItem) {
    if (selected.some((entry) => libraryItemId(entry) === libraryItemId(item)))
      return true;
    const itemKind = libraryItemKind(item);
    if (!eligibleKinds.includes(itemKind)) return false;
    return (
      selected.length < maxSelection &&
      selected.filter((entry) => libraryItemKind(entry) === itemKind).length <
        (capacity?.[itemKind] ?? maxSelection)
    );
  }
  function toggleSelection(item: StudioLibraryItem) {
    const id = libraryItemId(item);
    setSelected((current) =>
      current.some((entry) => libraryItemId(entry) === id)
        ? current.filter((entry) => libraryItemId(entry) !== id)
        : canSelect(item)
          ? [...current, item]
          : current,
    );
  }
  async function addSelection() {
    if (!selected.length || adding) return;
    setAdding(true);
    feed.setError(null);
    try {
      if (onAdd) await onAdd(selected);
      else if (selected[0].reference) onSelect(selected[0].reference);
    } catch (cause) {
      feed.setError(
        cause instanceof Error ? cause.message : "Unable to add references.",
      );
    } finally {
      setAdding(false);
    }
  }
  async function triggerBackfill() {
    setBackfilling(true);
    scanNotice.clearNotice();
    feed.setError(null);
    try {
      scanNotice.showNotice("healthy", await scanUploads());
      feed.refresh();
    } catch (cause) {
      feed.setError(
        cause instanceof Error
          ? cause.message
          : "Unable to scan existing uploads.",
      );
    } finally {
      setBackfilling(false);
    }
  }
  async function deleteItem(referenceId: string) {
    setDeletingReferenceId(referenceId);
    feed.setError(null);
    try {
      const response = await fetch(
        `/api/control/reference-media/${encodeURIComponent(referenceId)}`,
        { method: "DELETE", credentials: "same-origin" },
      );
      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
      };
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error ?? "Unable to remove the saved reference.",
        );
      setSelected((current) =>
        current.filter((item) => item.reference?.reference_id !== referenceId),
      );
      setPreviewItem((current) =>
        current?.reference?.reference_id === referenceId ? null : current,
      );
      // Reload after a hide: reference offsets shift, so continuing an old page would skip a row.
      feed.refresh();
    } catch (cause) {
      feed.setError(
        cause instanceof Error
          ? cause.message
          : "Unable to remove the saved reference.",
      );
    } finally {
      setDeletingReferenceId(null);
    }
  }

  return (
    <>
      <StudioBrowserOverlay
        testId="studio-reference-library"
        layout="references"
        zIndexClassName="z-[119]"
        onClose={() => {
          if (!adding) onClose();
        }}
        returnFocusFallback={returnFocusFallback}
        suspended={previewItem != null}
        title="Reference library"
        description={libraryDescription(title, browseAllKinds)}
        center={
          <LibraryFilters
            label="Reference sources"
            values={["all", "generated", "uploaded"]}
            labels={SOURCE_LABELS}
            value={source}
            onChange={setSource}
          />
        }
        actions={
          <LibraryActions
            scanning={backfilling}
            adding={adding}
            onScan={() => {
              triggerBackfill().catch(console.error);
            }}
            onClose={onClose}
          />
        }
        toolbar={
          <div className="studio-library-toolbar">
            <LibraryFilters
              label="Reference media types"
              values={["all", ...visibleKinds]}
              labels={KIND_LABELS}
              value={mediaFilter}
              onChange={setMediaFilter}
            />
            <StudioBrowserSearchInput
              id={searchId}
              label="Search references"
              value={search}
              onChange={setSearch}
              placeholder="Search references"
            />
          </div>
        }
        footer={
          <LibraryFooter
            selected={selected.length}
            adding={adding}
            onClose={onClose}
            onAdd={() => {
              addSelection().catch(console.error);
            }}
          />
        }
      >
        <LibraryContents
          feed={feed}
          summary={scanNotice.notice?.text ?? null}
          onDismissScan={scanNotice.clearNotice}
          onShowAllSources={() => setSource("all")}
          search={search}
          source={source}
          scanning={backfilling}
          onScan={() => {
            triggerBackfill().catch(console.error);
          }}
        >
          <StudioBrowserGrid className="studio-reference-library-grid">
            {feed.items.map((item) => (
              <StudioReferenceLibraryItem
                key={libraryItemId(item)}
                item={item}
                selectedOrder={
                  selected.findIndex(
                    (entry) => libraryItemId(entry) === libraryItemId(item),
                  ) + 1
                }
                disabled={
                  adding || !canSelect(item) || (!onAdd && Boolean(item.asset))
                }
                deleting={deletingReferenceId === item.reference?.reference_id}
                actionLabel={actionLabel}
                onPreview={setPreviewItem}
                onSelect={toggleSelection}
                onDelete={(id) => {
                  deleteItem(id).catch(console.error);
                }}
              />
            ))}
          </StudioBrowserGrid>
        </LibraryContents>
      </StudioBrowserOverlay>
      <LibraryPreview item={previewItem} onClose={() => setPreviewItem(null)} />
    </>
  );
}

function libraryKinds(kind: StudioLibraryKind | "all") {
  return kind === "all" ? ALL_KINDS : [kind];
}
function libraryQueryKind(
  filter: StudioLibraryKind | "all",
  kinds: StudioLibraryKind[],
) {
  return filter === "all" && kinds.length === 1 ? kinds[0] : filter;
}
function libraryDescription(title: string, browseAllKinds: boolean) {
  return browseAllKinds || title.toLowerCase() === "reference library"
    ? "Choose references for your next creation."
    : title;
}

async function scanUploads() {
  const response = await fetch("/api/control/reference-media/backfill", {
    method: "POST",
    credentials: "same-origin",
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    error?: string;
    scanned?: number;
    imported?: number;
    reused?: number;
    skipped?: number;
    duration_seconds?: number;
  };
  if (!response.ok || !payload.ok)
    throw new Error(payload.error ?? "Unable to scan existing uploads.");
  const counts = [
    payload.scanned,
    payload.imported,
    payload.reused,
    payload.skipped,
    payload.duration_seconds,
  ].map((value) => Number(value ?? 0));
  return `Scanned ${counts[0]} uploads · imported ${counts[1]} · reused ${counts[2]} · skipped ${counts[3]} · ${counts[4].toFixed(3)}s`;
}

function LibraryActions({
  scanning,
  adding,
  onScan,
  onClose,
}: {
  scanning: boolean;
  adding: boolean;
  onScan: () => void;
  onClose: () => void;
}) {
  const Icon = scanning ? LoaderCircle : ScanLine;
  return (
    <>
      <Button
        className="studio-library-scan"
        data-testid="studio-reference-library-scan"
        onClick={onScan}
        disabled={scanning || adding}
        variant="subtle"
        appearance="admin"
      >
        <Icon className={scanning ? "size-4 animate-spin" : "size-4"} />
        {scanning ? "Scanning" : "Scan uploads"}
      </Button>
      <IconButton
        icon={X}
        onClick={onClose}
        disabled={adding}
        aria-label="Close reference library"
        appearance="admin"
        quiet
      />
    </>
  );
}

function LibraryFooter({
  selected,
  adding,
  onClose,
  onAdd,
}: {
  selected: number;
  adding: boolean;
  onClose: () => void;
  onAdd: () => void;
}) {
  const label = selected
    ? `Add ${selected} reference${selected === 1 ? "" : "s"}`
    : "Add references";
  return (
    <footer className="studio-library-footer">
      <span aria-live="polite">{selected} selected</span>
      <div>
        <Button
          appearance="admin"
          variant="subtle"
          onClick={onClose}
          disabled={adding}
        >
          Cancel
        </Button>
        <Button
          appearance="admin"
          variant="primary"
          onClick={onAdd}
          disabled={!selected || adding}
        >
          {adding ? "Adding references…" : label}
        </Button>
      </div>
    </footer>
  );
}

function LibraryContents({
  feed,
  summary,
  onDismissScan,
  children,
  ...emptyProps
}: {
  feed: ReturnType<typeof useStudioLibraryFeed>;
  summary: string | null;
  onDismissScan: () => void;
  children: import("react").ReactNode;
  search: string;
  source: StudioLibrarySource;
  onShowAllSources: () => void;
  scanning: boolean;
  onScan: () => void;
}) {
  return (
    <>
      <div className="studio-library-count">
        {libraryCountLabel(feed.items.length, feed.hasMore)}
      </div>
      {summary ? (
        <div className="studio-library-scan-summary">
          <ToastBanner
            data-testid="studio-reference-library-backfill-summary"
            tone="healthy"
            title="Scan complete"
            message={summary}
            className="studio-library-scan-summary-message"
          />
          <IconButton
            icon={X}
            appearance="admin"
            quiet
            size="compact"
            className="studio-library-scan-dismiss"
            onClick={onDismissScan}
            aria-label="Dismiss scan summary"
          />
        </div>
      ) : null}
      {feed.error ? (
        <ToastBanner
          tone="danger"
          title="Library error"
          message={feed.error}
          className="studio-browser-feedback"
        />
      ) : null}
      {feed.loading ? (
        <div className="studio-browser-state">
          <LoaderCircle className="size-5 animate-spin" />
          Loading reference media...
        </div>
      ) : (
        <>
          {children}
          {feed.hasMore ? (
            <StudioBrowserLoadSentinel
              onLoadMore={feed.loadMore}
              disabled={feed.loading}
              loading={feed.loadingMore}
              label="Loading more reference media..."
              actionLabel="Load more"
            />
          ) : null}
          <LibraryEmptyState
            visible={feed.items.length === 0 && !feed.hasMore && !feed.error}
            {...emptyProps}
          />
        </>
      )}
    </>
  );
}

function LibraryEmptyState({
  visible,
  search,
  source,
  onShowAllSources,
  scanning,
  onScan,
}: {
  visible: boolean;
  search: string;
  source: StudioLibrarySource;
  onShowAllSources: () => void;
  scanning: boolean;
  onScan: () => void;
}) {
  if (!visible) return null;
  if (source === "uploaded" && !search)
    return (
      <StudioStatusCallout
        tone="muted"
        title="No uploads are identified yet."
        description="Older saved references without source information remain available in All sources."
        action={
          <Button
            appearance="admin"
            variant="subtle"
            onClick={onShowAllSources}
          >
            View all sources
          </Button>
        }
        className="studio-browser-feedback"
      />
    );
  return (
    <StudioStatusCallout
      tone="muted"
      title="No reference media is available yet."
      description={
        search || source !== "all"
          ? "Try another search or source filter."
          : "Scan your existing uploads to populate the library."
      }
      action={
        <Button
          data-testid="studio-reference-library-scan-empty"
          onClick={onScan}
          disabled={scanning}
          variant="primary"
          appearance="admin"
        >
          Scan existing uploads
        </Button>
      }
      className="studio-browser-feedback"
    />
  );
}

function LibraryPreview({
  item,
  onClose,
}: {
  item: StudioLibraryItem | null;
  onClose: () => void;
}) {
  if (!item) return null;
  const kinds = { image: "images", video: "videos", audio: "audios" } as const;
  return (
    <StudioImageLightbox
      src={libraryItemPlayback(item) ?? ""}
      alt={libraryItemLabel(item)}
      kind={kinds[libraryItemKind(item)]}
      posterSrc={libraryItemPreview(item)}
      onClose={onClose}
    />
  );
}

function libraryCountLabel(count: number, more: boolean) {
  return `${count}${more ? "+" : ""} reference${count === 1 ? "" : "s"}`;
}
