import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import type { MediaReference } from "@/lib/types";

export type StudioImageGuidanceInput = { source: string; revision: string };
export type StudioImageGuidanceDraft = StudioImageGuidanceInput &
  Pick<ImageGuidance, "mode" | "marks"> & { png_path: string };

async function requestDraft(
  source: string,
  init?: RequestInit,
  revision?: string,
) {
  const base = `/api/control/image-guidance/${encodeURIComponent(source)}`;
  const query = revision ? `?revision=${encodeURIComponent(revision)}` : "";
  const response = await fetch(base + query, init);
  const data = (await response.json()) as {
    draft?: StudioImageGuidanceDraft | null;
    error?: string;
  };
  if (!response.ok)
    throw new Error(data.error || "Could not save or load image guidance.");
  return data.draft ?? null;
}

export function loadStudioImageGuidance(source: string, signal: AbortSignal) {
  return requestDraft(source, { signal });
}

export async function saveStudioImageGuidance(
  source: string,
  guidance: ImageGuidance,
) {
  const form = new FormData();
  form.set("mode", guidance.mode);
  form.set("marks", JSON.stringify(guidance.marks));
  form.set("png", guidance.png, `${guidance.mode}.png`);
  return requestDraft(source, { method: "POST", body: form });
}

export async function clearStudioImageGuidance(
  source: string,
  revision: string,
) {
  await requestDraft(source, { method: "DELETE" }, revision);
}

export async function registerGuidanceOriginal(file: File) {
  const form = new FormData();
  form.set("file", file);
  const response = await fetch("/api/control/reference-media/import", {
    method: "POST",
    body: form,
  });
  const data = (await response.json()) as {
    item?: MediaReference;
    error?: string;
  };
  if (!response.ok || !data.item)
    throw new Error(data.error || "Could not save the original image.");
  return data.item;
}
