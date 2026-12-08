import "server-only";

import path from "node:path";

import { readFirstThumbnail, resolveThumbnailRelativePath, storeThumbnailWebp } from "@/lib/thumbnail-storage";

const PROMPT_RECIPE_THUMBNAILS_DIR = path.resolve(process.cwd(), "..", "..", "data", "prompt-recipe-thumbnails");

export function safePromptRecipeThumbnailSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export async function storePromptRecipeThumbnailBuffer({
  sourceBuffer,
  recipeLabel,
}: {
  sourceBuffer: Buffer;
  recipeLabel: string;
  sourceName?: string | null;
}) {
  const baseName = safePromptRecipeThumbnailSlug(recipeLabel) || "prompt-recipe-thumbnail";
  const { fileName, outputPath } = await storeThumbnailWebp(PROMPT_RECIPE_THUMBNAILS_DIR, baseName, sourceBuffer);

  return {
    fileName,
    outputPath,
    thumbnail_path: `prompt-recipe-thumbnails/${fileName}`,
    thumbnail_url: `/api/prompt-recipe-thumbnails/${fileName}`,
  };
}

export function resolvePromptRecipeThumbnailCandidatePaths(thumbnailPath: string | null | undefined) {
  const safePath = resolveThumbnailRelativePath(thumbnailPath, /^prompt-recipe-thumbnails[\\/]/);
  if (!safePath) return [];
  return [path.join(PROMPT_RECIPE_THUMBNAILS_DIR, safePath)];
}

export async function readPromptRecipeThumbnailBuffer(thumbnailPath: string | null | undefined) {
  return readFirstThumbnail(resolvePromptRecipeThumbnailCandidatePaths(thumbnailPath));
}
