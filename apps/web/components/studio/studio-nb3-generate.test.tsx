// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioComposerControls } from "./studio-composer-controls";
import { StudioMultiImageReferenceStrip } from "./studio-multi-image-reference-strip";
import { stillVideoReferenceGroup } from "./studio-still-video-references";
import { requireYouTubeUrl, stillReferenceInputError } from "@/lib/studio-still-references";
import { resolveStudioOptions } from "@/lib/studio-options";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaModelSummary } from "@/lib/types";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const entries: Array<[string, Record<string, unknown>]> = [
  ["aspect_ratio", { label: "Aspect ratio", type: "enum", allowed: ["auto", "16:9"], default: "auto" }],
  ["num_layers", { label: "Num Layers", type: "int_range", allowed: ["auto"], min: 3, max: 6, default: "auto" }],
  ["resolution", { label: "Resolution", type: "enum", allowed: ["1K", "2K", "4K", "8K"], default: "1K" }],
  ["background", { label: "Background", type: "enum", allowed: ["auto", "opaque", "transparent"], default: "auto" }],
];

function Controls({ modelKey = "nano-banana-3" }: { modelKey?: string }) {
  const [open, setOpen] = useState<string | null>(null);
  return <StudioComposerControls structuredPresetActive={false} openPicker={open} modelKey={modelKey}
    onOpenPickerChange={setOpen} onOptionChange={vi.fn()} modelMaxOutputs={1} outputCount={1} onOutputCountChange={vi.fn()}
    compactOptionEntries={entries} optionValues={{}} canSubmit={false} generateButtonLabel="Generate" />;
}

it("names NB3 closed controls, keeps both Auto titles distinct, and allows labels to wrap", () => {
  render(<Controls />);
  for (const name of ["Aspect ratio: Auto", "Layers: Auto", "Resolution: 1K", "Background: Auto"]) {
    const button = screen.getByRole("button", { name });
    expect(button.textContent).toBe(name);
    expect(button.className).toContain("whitespace-normal");
    expect(button.parentElement?.className).toContain("sm:min-w-[180px]");
  }
});

it("preserves the existing GPT control labels", () => {
  render(<Controls modelKey="gpt-image-2-6-flare-image-to-image" />);
  expect(screen.queryByRole("button", { name: "Aspect ratio: Auto" })).toBeNull();
  expect(screen.getAllByRole("button", { name: "auto" }).length).toBeGreaterThan(0);
});

it("normalizes a saved JPG choice and keeps masks in separate guidance rather than ordinary options", () => {
  const model = { key: "nano-banana-3", studio_dynamic_options: [{ key: "output_format", type: "enum", default: "auto",
    allowed: ["auto", "jpeg", "png", "webp"], value_aliases: { jpg: "jpeg" } }] } as MediaModelSummary;
  expect(resolveStudioOptions(model, { output_format: "jpg", mask_url: "https://example.invalid/mask.png" }, null, "image_edit").options).toEqual({ output_format: "jpeg" });
});

function VideoRail() {
  const [attachments, setAttachments] = useState<AttachmentRecord[]>([]);
  const [expanded, setExpanded] = useState(false);
  const group = stillVideoReferenceGroup({ attachments, sourceAsset: null,
    onAddLink: (remoteUrl) => setAttachments([{ id: "clip", file: null, kind: "videos", previewUrl: null, remoteUrl }]),
    onRemove: () => setAttachments([]), onClearSource: vi.fn(), onAddFiles: vi.fn(), onDrop: vi.fn(), onOpenLibrary: vi.fn() });
  return <StudioMultiImageReferenceStrip modelLabel="Nano Banana 3" expanded={expanded} suspended={false} onExpandedChange={setExpanded}
    isDragActive={false} onSetDragActive={vi.fn()} onOpenPreview={vi.fn()} imageLimit={14} orderedImageInputs={[]}
    onOpenLibrary={vi.fn()} buildOrderedImageInputPreview={() => null} onClearOrderedImageInput={vi.fn()}
    onDropIntoSlot={vi.fn()} onAddImageFilesToOrderedSlot={vi.fn()} onReplaceImageFile={vi.fn()} videoGroup={group} />;
}

it("stages a validated YouTube link and exposes its removal in the shared reference rail", () => {
  render(<VideoRail />);
  fireEvent.click(screen.getByRole("tab", { name: "Videos 0/1" }));
  fireEvent.change(screen.getByRole("textbox", { name: "YouTube link" }), { target: { value: "https://youtube.com.evil.invalid/watch?v=x" } });
  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  expect(screen.getByRole("alert").textContent).toBe("Use a public YouTube video link.");
  fireEvent.change(screen.getByRole("textbox", { name: "YouTube link" }), { target: { value: "https://youtu.be/abcdefghijk" } });
  fireEvent.click(screen.getByRole("button", { name: "Add link" }));
  expect(screen.getByRole("tab", { name: "Videos 1/1" })).toBeTruthy();
  expect(document.querySelector('video[src*="youtu"]')).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove YouTube reference: https://youtu.be/abcdefghijk" }));
  expect(screen.getByRole("textbox", { name: "YouTube link" })).toBeTruthy();
});

it("blocks incompatible backgrounds, too many references, unverified duration and oversized uploads", () => {
  const model = { key: "nano-banana-3" } as MediaModelSummary;
  const image: AttachmentRecord = { id: "image", kind: "images", file: new File(["x"], "x.webp", { type: "image/webp" }), previewUrl: null };
  const check = (attachments: AttachmentRecord[], options: Record<string, unknown> = {}) => stillReferenceInputError({ model, attachments, sourceAsset: null, options });
  expect(check([], { background: "transparent", output_format: "jpeg" })).toContain("Transparent");
  expect(check([image], { background: "opaque" })).toContain("JPEG or PNG");
  expect(check(Array.from({ length: 15 }, () => image))).toContain("14");
  const video: AttachmentRecord = { id: "clip", kind: "videos", file: new File(["x"], "clip.mp4", { type: "video/mp4" }), previewUrl: null };
  expect(check([video])).toContain("verified duration");
  expect(check([{ ...video, durationSeconds: 601 }])).toContain("ten minutes");
  expect(check([{ ...video, durationSeconds: 600 }])).toBeNull();
  Object.defineProperty(video.file, "size", { value: 100 * 1024 ** 2 + 1 });
  expect(check([video])).toContain("100 MB");
});


it.each(["https://youtube.com/playlist?list=abc", "https://youtube.com/@creator", "https://youtube.com/channel/abc", "https://youtube.com/watch", "https://youtube.com/watch?v=", "https://youtu.be/short", "https://youtube.com/watch?v=abcdefghijk&v=12345678901", "https://youtube.com/watch?v=abcdefghijk&v=", "https://youtu.be//abcdefghijk"])("rejects non-video YouTube links: %s", (url) => {
  expect(() => requireYouTubeUrl(url)).toThrow("Use a public YouTube video link.");
});

it.each(["https://youtu.be/abcdefghijk", "https://youtube.com/watch?v=abcdefghijk", "https://m.youtube.com/shorts/abcdefghijk", "https://youtube.com/embed/abcdefghijk", "https://youtube.com/live/abcdefghijk"])("accepts supported video link forms: %s", (url) => {
  expect(requireYouTubeUrl(url)).toBe(url);
});
