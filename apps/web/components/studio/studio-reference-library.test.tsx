// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioReferenceLibrary } from "@/components/studio/studio-reference-library";
import type { MediaReference } from "@/lib/types";

const referenceItem: MediaReference = {
  reference_id: "reference-1",
  kind: "image",
  status: "ready",
  original_filename: "reference-one.png",
  stored_path: "references/reference-one.png",
  mime_type: "image/png",
  file_size_bytes: 2048,
  sha256: "sha-reference-1",
  width: 1200,
  height: 1600,
  thumb_url: "/api/control/files/references/reference-one-thumb.png",
  stored_url: "/api/control/files/references/reference-one.png",
  usage_count: 0,
  last_used_at: null,
  created_at: "2026-06-09T00:00:00Z",
  updated_at: "2026-06-09T00:00:00Z",
};

function makeReference(index: number): MediaReference {
  return {
    ...referenceItem,
    reference_id: `reference-${index}`,
    original_filename: `reference-${index}.png`,
    stored_path: `references/reference-${index}.png`,
    sha256: `sha-reference-${index}`,
    thumb_url: `/api/control/files/references/reference-${index}-thumb.png`,
    stored_url: `/api/control/files/references/reference-${index}.png`,
  };
}

function jsonResponse(payload: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(payload), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("StudioReferenceLibrary", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("dismisses only the preview on Escape before dismissing the library", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ ok: true, items: [referenceItem] })),
    );
    const onClose = vi.fn();
    render(
      <StudioReferenceLibrary
        title="Reference Library"
        onClose={onClose}
        onSelect={vi.fn()}
      />,
    );
    expect(
      screen.getByText("Choose references for your next creation."),
    ).toBeTruthy();
    fireEvent.click(
      await screen.findByRole("button", { name: "Preview reference-one.png" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Preview reference-one.png" }),
    ).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("studio-image-lightbox")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("preserves preview, contextual select, and delete behavior", async () => {
    const onSelect = vi.fn();
    let deleted = false;
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/control/media-assets?"))
          return jsonResponse({ ok: true, assets: [] });
        if (url.includes("/api/control/reference-media?")) {
          return jsonResponse({
            ok: true,
            items: deleted ? [] : [referenceItem],
          });
        }
        if (
          url === "/api/control/reference-media/reference-1" &&
          init?.method === "DELETE"
        ) {
          deleted = true;
          return jsonResponse({ ok: true });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <StudioReferenceLibrary
        title="Choose a reference"
        actionLabel="Attach image"
        onClose={vi.fn()}
        onSelect={onSelect}
      />,
    );

    await screen.findByTestId("studio-reference-library-item-reference-1");

    fireEvent.click(
      screen.getByRole("button", { name: "Preview reference-one.png" }),
    );
    expect(screen.getByTestId("studio-image-lightbox")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(screen.getByRole("button", { name: "Attach image" }));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add 1 reference" }));
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({ reference_id: "reference-1" }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: "Delete reference-one.png from the library",
      }),
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/control/reference-media/reference-1",
        expect.objectContaining({
          method: "DELETE",
          credentials: "same-origin",
        }),
      );
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId("studio-reference-library-item-reference-1"),
      ).toBeNull();
    });
  });

  it("preserves upload scanning and backfill summary behavior", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("/api/control/media-assets?"))
          return jsonResponse({ ok: true, assets: [] });
        if (url.includes("/api/control/reference-media?")) {
          const hasBackfilled = fetchMock.mock.calls.some(
            ([calledUrl, calledInit]) =>
              String(calledUrl) === "/api/control/reference-media/backfill" &&
              calledInit?.method === "POST",
          );
          return jsonResponse({
            ok: true,
            items: hasBackfilled ? [referenceItem] : [],
          });
        }
        if (
          url === "/api/control/reference-media/backfill" &&
          init?.method === "POST"
        ) {
          return jsonResponse({
            ok: true,
            scanned: 4,
            imported: 1,
            reused: 2,
            skipped: 1,
            duration_seconds: 0.123,
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    render(
      <StudioReferenceLibrary
        title="Choose a reference"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    await screen.findByText("No reference media is available yet.");
    fireEvent.click(screen.getByTestId("studio-reference-library-scan-empty"));

    await screen.findByTestId("studio-reference-library-backfill-summary");
    expect(screen.getByText(/Scanned 4 uploads/)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Dismiss scan summary" }),
    );
    expect(
      screen.queryByTestId("studio-reference-library-backfill-summary"),
    ).toBeNull();
    expect(
      await screen.findByTestId("studio-reference-library-item-reference-1"),
    ).toBeTruthy();
  });

  it("loads additional reference pages through the hidden scroll sentinel", async () => {
    const references = Array.from({ length: 65 }, (_, index) =>
      makeReference(index),
    );
    let intersectionCallback: IntersectionObserverCallback | null = null;
    class MockIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        intersectionCallback = callback;
      }

      observe = vi.fn();
      disconnect = vi.fn();
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const offset = url.includes("offset=60") ? 60 : 0;
      return jsonResponse({
        ok: true,
        items: references.slice(offset, offset + 60),
        limit: 60,
        offset,
        next_offset: offset === 0 ? 60 : null,
      });
    });
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    vi.stubGlobal("fetch", fetchMock);

    render(
      <StudioReferenceLibrary
        title="Choose a reference"
        onClose={vi.fn()}
        onSelect={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getAllByTestId(/studio-reference-library-item-/),
      ).toHaveLength(60);
      expect(intersectionCallback).not.toBeNull();
    });

    act(() => {
      intersectionCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    await waitFor(() => {
      expect(
        screen.getAllByTestId(/studio-reference-library-item-/),
      ).toHaveLength(65);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/control/reference-media?limit=60&offset=60",
      expect.objectContaining({ credentials: "same-origin" }),
    );
    expect(screen.getByText("65 references")).toBeTruthy();
  });
});

it("shows read errors and leaves stored deletion failures visible without selecting the item", async () => {
  const onSelect = vi.fn();
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE")
        return jsonResponse(
          { ok: false, error: "Item is still in use" },
          { status: 409 },
        );
      return jsonResponse({ ok: true, items: [referenceItem] });
    },
  );
  vi.stubGlobal("fetch", fetchMock);
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      onClose={vi.fn()}
      onSelect={onSelect}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Delete reference-one.png from the library",
    }),
  );
  await screen.findByText("Item is still in use");
  expect(onSelect).not.toHaveBeenCalled();
});

it("keeps the chosen media filter while paging a constrained target", async () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
    String(input).includes("/media-assets?")
      ? jsonResponse({ ok: true, assets: [] })
      : jsonResponse({
          ok: true,
          items: [
            {
              ...(String(input).includes("offset=60")
                ? makeReference(2)
                : referenceItem),
              kind: "video",
            },
          ],
          next_offset: String(input).includes("offset=60") ? null : 60,
        }),
  );
  vi.stubGlobal("fetch", fetchMock);
  render(
    <StudioReferenceLibrary
      kind="video"
      title="Pick a driving video"
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Videos", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/control/reference-media?limit=60&kind=video&offset=60",
      expect.objectContaining({ credentials: "same-origin" }),
    ),
  );
  await waitFor(() =>
    expect(
      screen.getAllByTestId(/studio-reference-library-item-/),
    ).toHaveLength(2),
  );
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
});

it("keeps ordered mixed-media selections across independent source, type and search filters", async () => {
  const upload = { ...referenceItem, source: "uploaded" as const };
  const audio = {
    ...makeReference(2),
    kind: "audio" as const,
    source: "uploaded" as const,
    original_filename: "voice.wav",
    stored_url: "/voice.wav",
    duration_seconds: 5,
  };
  const legacy = {
    ...makeReference(3),
    original_filename: "older.png",
    source: "saved" as const,
  };
  const generated = {
    asset_id: "generated-video",
    generation_kind: "video",
    created_at: "2026-07-01",
    prompt_summary: "River scene",
    hero_original_url: "/api/control/files/river.mp4",
    hero_original_path: "outputs/river.mp4",
    hero_poster_path: "outputs/river.jpg",
    hero_poster_url: "/api/control/files/river.jpg",
    duration_seconds: 14,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    const params = url.searchParams;
    const kind = params.get("kind") || params.get("generation_kind");
    const query = String(params.get("q") || "").toLowerCase();
    if (url.pathname.endsWith("/media-assets"))
      return jsonResponse({
        ok: true,
        assets:
          (!kind || kind === "video") && "river scene".includes(query)
            ? [generated]
            : [],
      });
    const sourcePages = {
      generated: [],
      uploaded: [upload, audio],
      all: [upload, audio, legacy],
    };
    const refs =
      sourcePages[params.get("source") as keyof typeof sourcePages] ||
      sourcePages.all;
    return jsonResponse({
      ok: true,
      items: refs.filter(
        (item) =>
          (!kind || item.kind === kind) &&
          item.original_filename.toLowerCase().includes(query),
      ),
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  const onAdd = vi.fn();
  const onSelect = vi.fn();
  render(
    <StudioReferenceLibrary
      kind="all"
      title="Reference Library"
      maxSelection={3}
      capacity={{ image: 1, video: 1, audio: 1 }}
      onSelect={onSelect}
      onAdd={onAdd}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Select reference-one.png" }),
  );
  expect(
    (
      screen.getByRole("button", {
        name: "Select older.png",
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(
    screen.getByRole("button", { name: "Generated", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Videos", exact: true }));
  fireEvent.change(screen.getByRole("textbox", { name: "Search references" }), {
    target: { value: "River" },
  });
  fireEvent.click(
    await screen.findByRole("button", { name: "Select River scene" }),
  );
  expect(
    screen.queryByRole("button", { name: /Delete River scene/ }),
  ).toBeNull();
  expect(screen.getByText("0:14")).toBeTruthy();
  expect(
    fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input), "http://localhost");
      return (
        url.searchParams.get("source") === "generated" &&
        url.searchParams.get("kind") === "video" &&
        url.searchParams.get("q") === "River"
      );
    }),
  ).toBe(true);
  fireEvent.change(screen.getByRole("textbox", { name: "Search references" }), {
    target: { value: "" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Uploaded", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Audio", exact: true }));
  fireEvent.click(
    await screen.findByRole("button", { name: "Select voice.wav" }),
  );
  expect(screen.getByText("3 selected")).toBeTruthy();
  expect(onSelect).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Add 3 references" }));
  expect(onAdd).toHaveBeenCalledWith([
    { reference: upload },
    { asset: generated },
    { reference: audio },
  ]);
});

it("cancels staged selections without attaching anything", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      jsonResponse({ ok: true, items: [referenceItem], assets: [] }),
    ),
  );
  const onSelect = vi.fn();
  const onClose = vi.fn();
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      onSelect={onSelect}
      onClose={onClose}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Select reference-one.png" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledOnce();
  expect(onSelect).not.toHaveBeenCalled();
});

it("deduplicates a saved alias of a generated original while keeping selection across sources", async () => {
  const asset = {
    asset_id: "original",
    generation_kind: "image",
    created_at: "2026-07-01",
    prompt_summary: "Original",
    hero_original_path: referenceItem.stored_path,
    hero_original_url: referenceItem.stored_url,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("/media-assets?")
        ? jsonResponse({ ok: true, assets: [asset] })
        : jsonResponse({ ok: true, items: [referenceItem] }),
    ),
  );
  const onAdd = vi.fn();
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      maxSelection={2}
      onSelect={vi.fn()}
      onAdd={onAdd}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Select Original" }),
  );
  expect(screen.getAllByTestId(/studio-reference-library-item-/)).toHaveLength(
    1,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Uploaded", exact: true }),
  );
  const select = await screen.findByRole("button", {
    name: "Select reference-one.png",
  });
  expect(select.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("1 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add 1 reference" }));
  expect(onAdd).toHaveBeenCalledWith([{ asset }]);
});

it("continues generated pages with the existing opaque cursor", async () => {
  vi.stubGlobal("IntersectionObserver", undefined);
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (!url.pathname.endsWith("/media-assets"))
      return jsonResponse({ ok: true, items: [] });
    const more = url.searchParams.has("cursor");
    return jsonResponse({
      ok: true,
      assets: [
        {
          asset_id: more ? "second" : "first",
          generation_kind: "image",
          created_at: "2026-07-01",
          hero_original_path: more ? "outputs/second.png" : "outputs/first.png",
        },
      ],
      next_cursor: more ? null : "opaque-continuation",
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      onSelect={vi.fn()}
      onAdd={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await screen.findByTestId("studio-reference-library-item-asset-second");
  expect(screen.getAllByTestId(/studio-reference-library-item-/)).toHaveLength(
    2,
  );
  expect(
    fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input), "http://localhost");
      return (
        url.searchParams.get("pagination") === "cursor" &&
        url.searchParams.get("cursor") === "opaque-continuation" &&
        !url.searchParams.has("offset")
      );
    }),
  ).toBe(true);
});

it("browses all media from an image target while preserving selection restrictions", async () => {
  const video = {
    ...makeReference(701),
    kind: "video" as const,
    original_filename: "clip.mp4",
  };
  const audio = {
    ...makeReference(702),
    kind: "audio" as const,
    original_filename: "voice.wav",
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const kind = url.searchParams.get("kind");
      return jsonResponse({
        ok: true,
        assets: [],
        items: [referenceItem, video, audio].filter(
          (item) => !kind || item.kind === kind,
        ),
      });
    }),
  );
  const onAdd = vi.fn();
  render(
    <StudioReferenceLibrary
      title="Pick an image for this input."
      kind="image"
      onAdd={onAdd}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getByText("Choose references for your next creation."),
  ).toBeTruthy();
  fireEvent.click(
    await screen.findByRole("button", { name: "Videos", exact: true }),
  );
  const select = await screen.findByRole("button", { name: "Select clip.mp4" });
  expect((select as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(select);
  expect(screen.getByText("0 selected")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Preview clip.mp4" }));
  expect(screen.getByTestId("studio-image-lightbox")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Audio", exact: true }));
  expect(
    await screen.findByRole("button", { name: "Preview voice.wav" }),
  ).toBeTruthy();
  expect(onAdd).not.toHaveBeenCalled();
});

it("explains unidentified legacy uploads and returns to All sources without scanning", async () => {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    return jsonResponse({
      ok: true,
      assets: [],
      items:
        url.searchParams.get("source") === "uploaded" ? [] : [referenceItem],
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "Select reference-one.png" });
  fireEvent.click(
    screen.getByRole("button", { name: "Uploaded", exact: true }),
  );
  await screen.findByText("No uploads are identified yet.");
  expect(
    screen.getByText(/Older saved references without source information/),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "View all sources" }));
  expect(
    await screen.findByRole("button", { name: "Select reference-one.png" }),
  ).toBeTruthy();
  expect(
    fetchMock.mock.calls.every(
      ([input]) => !String(input).includes("/backfill"),
    ),
  ).toBe(true);
});

it("automatically clears a successful scan notice using the existing notice duration", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith("/backfill")
        ? jsonResponse({
            ok: true,
            scanned: 0,
            imported: 0,
            reused: 0,
            skipped: 0,
          })
        : jsonResponse({ ok: true, items: [referenceItem], assets: [] }),
    ),
  );
  render(
    <StudioReferenceLibrary
      title="Reference Library"
      onClose={vi.fn()}
      onSelect={vi.fn()}
    />,
  );
  await screen.findByRole("button", { name: "Select reference-one.png" });
  vi.useFakeTimers();
  await act(async () => {
    fireEvent.click(screen.getByTestId("studio-reference-library-scan"));
  });
  expect(
    screen.getByTestId("studio-reference-library-backfill-summary"),
  ).toBeTruthy();
  act(() => {
    vi.advanceTimersByTime(2400);
  });
  expect(
    screen.queryByTestId("studio-reference-library-backfill-summary"),
  ).toBeNull();
  expect(
    screen.getByRole("button", { name: "Select reference-one.png" }),
  ).toBeTruthy();
});
