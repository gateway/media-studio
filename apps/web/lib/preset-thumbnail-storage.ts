import "server-only";

import path from "node:path";

import { readFirstThumbnail, resolveThumbnailRelativePath, storeThumbnailWebp } from "@/lib/thumbnail-storage";

const PRESET_THUMBNAILS_DIR = path.resolve(
  process.env.MEDIA_STUDIO_DATA_ROOT ||
    path.resolve(process.cwd(), "..", "..", "data"),
  "preset-thumbnails",
);
const SHIPPED_PRESET_THUMBNAILS_DIR = path.resolve(
  process.cwd(),
  "..",
  "..",
  "apps",
  "api",
  "app",
  "seed_assets",
  "preset-thumbnails",
);

export function safePresetThumbnailSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function presetThumbnailExtension(sourceName: string | null | undefined) {
  const extension = path.extname(sourceName ?? "").toLowerCase();
  return extension === ".png" ||
    extension === ".jpg" ||
    extension === ".jpeg" ||
    extension === ".webp"
    ? extension
    : ".webp";
}

export async function storePresetThumbnailBuffer({
  sourceBuffer,
  presetLabel,
  sourceName,
}: {
  sourceBuffer: Buffer;
  presetLabel: string;
  sourceName?: string | null;
}) {
  const baseName =
    safePresetThumbnailSlug(
      presetLabel || (sourceName ?? "").replace(/\.[^.]+$/, ""),
    ) || "preset-thumbnail";
  const extension = presetThumbnailExtension(sourceName);
  const { fileName, outputPath } = await storeThumbnailWebp(PRESET_THUMBNAILS_DIR, baseName, sourceBuffer);

  return {
    fileName,
    outputPath,
    thumbnail_path: `preset-thumbnails/${fileName}`,
    thumbnail_url: `/api/preset-thumbnails/${fileName}`,
    sourceExtension: extension,
  };
}

export function resolvePresetThumbnailAbsolutePath(
  thumbnailPath: string | null | undefined,
) {
  const candidatePaths = resolvePresetThumbnailCandidatePaths(thumbnailPath);
  return candidatePaths[0] ?? null;
}

export function resolvePresetThumbnailCandidatePaths(
  thumbnailPath: string | null | undefined,
) {
  const safePath = resolveThumbnailRelativePath(thumbnailPath, /^preset-thumbnails[\\/]/);
  if (!safePath) return [];
  return [
    path.join(PRESET_THUMBNAILS_DIR, safePath),
    path.join(SHIPPED_PRESET_THUMBNAILS_DIR, safePath),
  ];
}

export async function readPresetThumbnailBuffer(
  thumbnailPath: string | null | undefined,
) {
  return readFirstThumbnail(resolvePresetThumbnailCandidatePaths(thumbnailPath));
}
