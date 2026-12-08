import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

export async function storeThumbnailWebp(directory: string, baseName: string, sourceBuffer: Buffer) {
  await mkdir(directory, { recursive: true });
  const fileName = `${baseName}-${Date.now()}.webp`;
  const outputPath = path.join(directory, fileName);

  const optimizedBuffer = await sharp(sourceBuffer)
    .rotate()
    .resize(512, 512, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80, effort: 4 })
    .toBuffer();
  await writeFile(outputPath, optimizedBuffer);
  return { fileName, outputPath };
}

export async function readFirstThumbnail(candidatePaths: string[]) {
  for (const absolutePath of candidatePaths) {
    try {
      return await readFile(absolutePath);
    } catch {
      continue;
    }
  }
  return null;
}

export function resolveThumbnailRelativePath(
  thumbnailPath: string | null | undefined,
  storagePrefix: RegExp,
) {
  const normalized = String(thumbnailPath ?? "").trim().replace(/^\/+/, "");
  if (!normalized) return null;
  const safePath = path.normalize(normalized)
    .replace(/^(\.\.(\/|\\|$))+/, "")
    .replace(storagePrefix, "");
  return safePath && !safePath.startsWith("..") ? safePath : null;
}
