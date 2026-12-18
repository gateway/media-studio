import { blobToImageElement } from "@/lib/studio-composer-file-utils";
import { useEffect, useState } from "react";
import { exportLayerStack } from "@/lib/studio-layer-export";
import { cutoutSelectorIssue, canvasPng, formatLayerMask, layerGuideCanvas, worldLayerMarks } from "@/lib/studio-layer-guidance";
import type { StackLayer } from "@/lib/studio-layer-stack";
import { brushGuidanceExplanation, type GuidanceMode } from "@/lib/studio-image-guidance";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import type { LoadedLayerStack } from "./use-studio-layer-images";

export type EditorGuidancePolicy = {
  label: string; canMask: boolean; canMarkup: boolean; brushPair?: boolean; markupRestriction?: string | null;
  maskConvention?: "transparent" | "white-on-black"; selector?: boolean; restriction?: string | null;
};
export function guidanceStatus(policy: EditorGuidancePolicy | undefined, mode: GuidanceMode) {
  if (!policy) return null;
  const supported = mode === "mask" ? policy.canMask : policy.canMarkup;
  if (!supported) return "Guidance is paused for this model or format. Your marks stay here; local tools remain available.";
  if (mode === "mask") return policy.restriction ?? null;
  if (policy.markupRestriction) return policy.markupRestriction;
  return policy.brushPair ? brushGuidanceExplanation : null;
}
export function guidanceRestriction(policy: EditorGuidancePolicy | undefined, mode: GuidanceMode) {
  if (!policy) return "Local preview. Stage the clean image in Composer to choose a supported editing model.";
  return guidanceStatus(policy, mode) ?? "Apply stages guidance only. Generate in Composer remains a separate action.";
}
export async function buildLayerGuidance(layers: StackLayer[], images: LoadedLayerStack, mode: GuidanceMode, sourceId: string, policy?: EditorGuidancePolicy): Promise<ImageGuidance | null> {
  const issue = cutoutSelectorIssue(layers, mode, policy?.selector);
  if (issue) throw new Error(issue);
  const marks = worldLayerMarks(layers, images, mode);
  if (!marks.length) return null;
  const canvas = layerGuideCanvas(layers, images, mode);
  if (mode === "mask") formatLayerMask(canvas, "transparent");
  try { return { sourceId, mode, marks, png: await canvasPng(canvas) }; }
  finally { canvas.width = 0; canvas.height = 0; }
}
export function useStudioLayerPreview(layers: StackLayer[], images: LoadedLayerStack | null, mode: GuidanceMode, policy?: EditorGuidancePolicy) {
  const [preview, setPreview] = useState<{ clean: string; guide: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => () => {
    if (preview) { URL.revokeObjectURL(preview.clean); URL.revokeObjectURL(preview.guide); }
  }, [preview]);
  async function open() {
    if (!images || busy) return;
    setBusy(true); setError("");
    try {
      const clean = await exportLayerStack(layers, images);
      const canvas = await previewGuide(clean, layers, images, mode, policy);
      const guide = await canvasPng(canvas);
      canvas.width = 0; canvas.height = 0;
      setPreview({ clean: URL.createObjectURL(clean), guide: URL.createObjectURL(guide) });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not preview the edit."); }
    finally { setBusy(false); }
  }
  return { preview, error, busy, open: () => { open().catch(() => {}); }, close: () => setPreview(null) };
}

async function previewGuide(clean: Blob, layers: StackLayer[], images: LoadedLayerStack, mode: GuidanceMode, policy?: EditorGuidancePolicy) {
  const guide = layerGuideCanvas(layers, images, mode);
  if (mode === "mask") return formatLayerMask(guide, policy?.maskConvention ?? "transparent");
  const marked = document.createElement("canvas");
  marked.width = guide.width; marked.height = guide.height;
  const context = marked.getContext("2d");
  if (!context) throw new Error("Image preview is unavailable in this browser.");
  context.drawImage(await blobToImageElement(clean, "Could not open the clean preview."), 0, 0);
  context.drawImage(guide, 0, 0);
  guide.width = 0; guide.height = 0;
  return marked;
}
