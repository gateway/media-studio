"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { MediaAssetPickerItem, MediaReference } from "@/lib/types";
import {
  libraryItemKind,
  libraryItemPlayback,
  mergeLibraryItems,
  type StudioLibraryItem,
  type StudioLibraryKind,
  type StudioLibrarySource,
} from "@/lib/studio-library-items";

const PAGE_SIZE = 60;
type Offsets = { references: number | null; assets: string | null };
const fixtureReferenceItem: MediaReference = {
  reference_id: "fixture-reference-1",
  kind: "image",
  status: "ready",
  original_filename: "fixture-reference.png",
  stored_path: "references/fixture-reference.png",
  mime_type: "image/png",
  file_size_bytes: 2048,
  sha256: "fixture-reference-sha",
  width: 1200,
  height: 1600,
  thumb_url:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 320'%3E%3Crect width='320' height='320' fill='%23131614'/%3E%3Ccircle cx='224' cy='82' r='46' fill='%23d0ff48' opacity='0.72'/%3E%3Cpath d='M0 248 C70 188 116 208 172 154 C226 102 254 204 320 128 V320 H0 Z' fill='%23d88d43' opacity='0.64'/%3E%3Ctext x='32' y='58' font-family='Arial' font-size='26' fill='white'%3EFIXTURE%3C/text%3E%3C/svg%3E",
  stored_url:
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 320'%3E%3Crect width='320' height='320' fill='%23131614'/%3E%3Ccircle cx='224' cy='82' r='46' fill='%23d0ff48' opacity='0.72'/%3E%3Cpath d='M0 248 C70 188 116 208 172 154 C226 102 254 204 320 128 V320 H0 Z' fill='%23d88d43' opacity='0.64'/%3E%3Ctext x='32' y='58' font-family='Arial' font-size='26' fill='white'%3EFIXTURE%3C/text%3E%3C/svg%3E",
  usage_count: 0,
  last_used_at: null,
  created_at: "2026-06-19T00:00:00Z",
  updated_at: "2026-06-19T00:00:00Z",
};

function referenceLibraryFixturePage(offset: number) {
  return {
    items: offset === 0 ? [fixtureReferenceItem] : [],
    next_offset: null,
  };
}

function referenceLibraryFixtureEnabled() {
  if (typeof window === "undefined") return false;
  const params = new URLSearchParams(window.location.search);
  if (
    params.get("studioTestHarness") !== "1" ||
    params.get("studioFixture") !== "reference-library"
  )
    return false;
  return (
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "::1"
  );
}

export function useStudioLibraryFeed(
  kind: StudioLibraryKind | "all",
  source: StudioLibrarySource,
  search: string,
  allowedKinds: StudioLibraryKind[],
) {
  const [items, setItems] = useState<StudioLibraryItem[]>([]);
  const [offsets, setOffsets] = useState<Offsets>({
    references: null,
    assets: null,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const requestRevision = useRef(0);
  const allowedKey = allowedKinds.join(",");

  const fetchPage = useCallback(
    async (page: Offsets, signal?: AbortSignal) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (kind !== "all") params.set("kind", kind);
      if (search.trim()) params.set("q", search.trim());
      if (source !== "all") params.set("source", source);
      const [references, assets] = await Promise.all([
        readReferences(params, page.references, signal),
        readAssets(kind, search, page.assets, signal),
      ]);
      const entries: StudioLibraryItem[] = [
        ...references.items.map((reference) => ({ reference })),
        ...assets.items.map((asset) => ({ asset })),
      ];
      return {
        items: entries.filter(
          (item) =>
            allowedKey.split(",").includes(libraryItemKind(item)) &&
            Boolean(libraryItemPlayback(item)),
        ),
        offsets: {
          references: references.next_offset,
          assets: assets.next_cursor,
        },
      };
    },
    [allowedKey, kind, search, source],
  );

  useEffect(() => {
    const controller = new AbortController();
    const request = ++requestRevision.current;
    setLoading(true);
    setLoadingMore(false);
    setError(null);
    setItems([]);
    setOffsets({ references: null, assets: null });
    void fetchPage(
      { references: 0, assets: source === "uploaded" ? null : "" },
      controller.signal,
    )
      .then((page) => {
        if (controller.signal.aborted) return;
        setItems(mergeLibraryItems([], page.items));
        setOffsets(page.offsets);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(libraryReadError(cause));
      })
      .finally(() => {
        if (request === requestRevision.current && !controller.signal.aborted)
          setLoading(false);
      });
    return () => {
      controller.abort();
      requestRevision.current += 1;
    };
  }, [fetchPage, revision, source]);

  const hasMore = offsets.references !== null || offsets.assets !== null;
  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    const request = requestRevision.current;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await fetchPage(offsets);
      if (request !== requestRevision.current) return;
      setItems((current) => mergeLibraryItems(current, page.items));
      setOffsets(page.offsets);
    } catch (cause) {
      if (request === requestRevision.current)
        setError(libraryReadError(cause));
    } finally {
      if (request === requestRevision.current) setLoadingMore(false);
    }
  }, [fetchPage, hasMore, loading, loadingMore, offsets]);

  return {
    items,
    loading,
    loadingMore,
    hasMore,
    error,
    setError,
    loadMore,
    refresh: () => setRevision((current) => current + 1),
  };
}

function libraryReadError(cause: unknown) {
  return cause instanceof Error
    ? cause.message
    : "Unable to load the reference library.";
}

async function readReferences(
  params: URLSearchParams,
  offset: number | null,
  signal?: AbortSignal,
) {
  if (offset === null)
    return { items: [] as MediaReference[], next_offset: null };
  if (referenceLibraryFixtureEnabled())
    return referenceLibraryFixturePage(offset);
  params.set("offset", String(offset));
  const response = await fetch(`/api/control/reference-media?${params}`, {
    signal,
    credentials: "same-origin",
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    error?: string;
    items?: MediaReference[];
    next_offset?: number | null;
  };
  if (!response.ok || !payload.ok)
    throw new Error(payload.error ?? "Unable to load saved references.");
  return {
    items: payload.items ?? [],
    next_offset: payload.next_offset ?? null,
  };
}

async function readAssets(
  kind: StudioLibraryKind | "all",
  search: string,
  cursor: string | null,
  signal?: AbortSignal,
) {
  if (cursor === null || referenceLibraryFixtureEnabled())
    return { items: [] as MediaAssetPickerItem[], next_cursor: null };
  const params = assetLibraryParams(kind, search, cursor);
  const response = await fetch(`/api/control/media-assets?${params}`, {
    signal,
    credentials: "same-origin",
  });
  const payload = (await response.json()) as {
    ok?: boolean;
    error?: string;
    assets?: MediaAssetPickerItem[];
    next_cursor?: string | null;
  };
  if (!response.ok || !payload.ok)
    throw new Error(payload.error ?? "Unable to load generated media.");
  return {
    items: payload.assets ?? [],
    next_cursor: payload.next_cursor ?? null,
  };
}

function assetLibraryParams(
  kind: StudioLibraryKind | "all",
  search: string,
  cursor: string,
) {
  const params = new URLSearchParams({
    limit: String(PAGE_SIZE),
    pagination: "cursor",
    view: "picker",
  });
  if (cursor) params.set("cursor", cursor);
  if (kind !== "all") params.set("generation_kind", kind);
  if (search.trim()) params.set("q", search.trim());
  return params;
}
