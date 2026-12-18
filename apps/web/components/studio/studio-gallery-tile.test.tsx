// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MediaAsset } from "@/lib/types";
import { StudioGalleryTile } from "./studio-gallery-tile";

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderTile(overrides: Partial<MediaAsset> = {}, reactStrictMode = false) {
  const asset: MediaAsset = {
    asset_id: "saved",
    created_at: "2026-12-02",
    generation_kind: "image",
    hero_original_path: "outputs/original/result.png",
    hero_web_path: "outputs/web/result.webp",
    hero_thumb_path: "outputs/thumb/result.webp",
    ...overrides,
  };
  const onSelectAsset = vi.fn();
  const onToggleFavorite = vi.fn();
  const result = render(
    <StudioGalleryTile
      tile={{ asset, label: "Saved output", batch: null, job: null }}
      index={0}
      selectedAssetId={null}
      favoriteAssetIdBusy={null}
      onSelectAsset={onSelectAsset}
      onSelectFailedJob={vi.fn()}
      onDragAsset={vi.fn()}
      onToggleFavorite={onToggleFavorite}
    />,
    { reactStrictMode },
  );
  return { ...result, onSelectAsset, onToggleFavorite };
}

function hover(pointerType = "mouse") {
  const event = new MouseEvent("pointerover", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(screen.getByTestId("studio-gallery-card"), event);
}

it.each([
  ["image", "png"],
  ["image", "gif"],
  ["image", "svg"],
  ["video", "mp4"],
  ["audio", "mp3"],
])(
  "downloads the original %s/%s independently of inspection and favorites",
  (kind, extension) => {
    const { onSelectAsset, onToggleFavorite } = renderTile({
      generation_kind: kind,
      hero_original_path: `outputs/original/result.${extension}`,
    });
    const download = screen.getByRole("link", { name: /Download/ });
    download.addEventListener("click", (event) => event.preventDefault());
    expect(download.getAttribute("href")).toBe(
      `/api/control/files/outputs/original/result.${extension}?download=1&filename=result.${extension}`,
    );
    fireEvent.click(download);
    expect(onSelectAsset).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: "Favorite media asset" }),
    );
    expect(onToggleFavorite).toHaveBeenCalledOnce();
    expect(onSelectAsset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Inspect/ }));
    expect(onSelectAsset).toHaveBeenCalledWith("saved");
  },
);

it.each(["gif", "mp4"])(
  "loads only the web %s preview on hover and removes it on exit",
  (extension) => {
    const pause = vi
      .spyOn(HTMLMediaElement.prototype, "pause")
      .mockImplementation(() => undefined);
    const { container } = renderTile({
      generation_kind: extension === "mp4" ? "video" : "image",
      hero_original_path: `outputs/original/result.${extension}`,
      hero_web_path: `outputs/web/result.${extension === "mp4" ? "mp4" : "webp"}`,
    });
    expect(container.querySelector(".studio-gallery-hover-preview")).toBeNull();
    hover();
    const preview = container.querySelector<
      HTMLVideoElement | HTMLImageElement
    >(".studio-gallery-hover-preview")!;
    expect(preview.getAttribute("src")).toBe(
      `/api/control/files/outputs/web/result.${extension === "mp4" ? "mp4" : "webp"}`,
    );
    if (preview instanceof HTMLVideoElement) {
      expect(preview.autoplay).toBe(true);
      expect(preview.muted).toBe(true);
      expect(preview.playsInline).toBe(true);
      expect(preview.loop).toBe(true);
    }
    fireEvent.pointerLeave(screen.getByTestId("studio-gallery-card"));
    expect(container.querySelector(".studio-gallery-hover-preview")).toBeNull();
    expect(pause).toHaveBeenCalledTimes(extension === "mp4" ? 1 : 0);
  },
);

it("keeps touch inspection independent of hover playback", () => {
  const { container, onSelectAsset } = renderTile({ generation_kind: "video" });
  hover("touch");
  expect(container.querySelector("video")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Inspect/ }));
  expect(onSelectAsset).toHaveBeenCalledWith("saved");
});

it("resumes hover playback after Strict Mode effect replay and pauses on exit", () => {
  const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  const { container } = renderTile({
    generation_kind: "video",
    hero_web_path: "outputs/web/result.mp4",
  }, true);
  hover();
  expect(pause).toHaveBeenCalledOnce();
  expect(play).toHaveBeenCalledTimes(2);
  expect(play.mock.invocationCallOrder[1]).toBeGreaterThan(pause.mock.invocationCallOrder[0]!);
  fireEvent.pointerLeave(screen.getByTestId("studio-gallery-card"));
  expect(container.querySelector("video")).toBeNull();
  expect(pause).toHaveBeenCalledTimes(2);
});

it.each([null, "outputs/original/result.gif"])(
  "never substitutes the original for a missing or aliased web preview (%s)",
  (hero_web_path) => {
    const { container } = renderTile({
      hero_original_path: "outputs/original/result.gif",
      hero_web_path,
    });
    hover();
    expect(container.querySelector(".studio-gallery-hover-preview")).toBeNull();
    expect(screen.getByRole("img").getAttribute("src")).toBe(
      "/api/control/files/outputs/thumb/result.webp",
    );
  },
);

it("keeps the static thumbnail and controls when a hover preview fails", () => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    () => undefined,
  );
  const { container } = renderTile({ generation_kind: "video" });
  hover();
  fireEvent.error(container.querySelector("video")!);
  expect(container.querySelector("video")).toBeNull();
  expect(screen.getByRole("link", { name: /Download/ })).toBeTruthy();
});

it("does not advertise a preview as an original download", () => {
  renderTile({ hero_original_path: null });
  expect(screen.queryByRole("link", { name: /Download/ })).toBeNull();
});


it.each([[
  "nano-banana-3-layer-decomposition", "Background", "Background",
], ["nano-banana-3-layer-decomposition", "Layer 2", "Layer 2"], ["nano-banana-3-upscale", undefined, "Upscaled image"]])(
  "names promptless %s previews and inspect controls with their stable display label",
  (modelKey, displayLabel, expected) => {
    renderTile({ model_key: modelKey, display_label: displayLabel, prompt_summary: "", generation_kind: "image" });
    expect(screen.getByRole("img", { name: expected })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Inspect image: ${expected}` })).toBeTruthy();
  },
);
