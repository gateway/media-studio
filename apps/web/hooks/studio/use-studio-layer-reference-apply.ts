import { cutoutSelectorIssue } from "@/lib/studio-layer-guidance";
import { useRef, useState, type ReactNode } from "react";
import type { EditableImageGuidance, ImageGuidance } from "@/lib/studio-image-editor-marks";
import type { ImageEditorSource, GuidanceMode } from "@/lib/studio-image-guidance";
import { buildLayerGuidance, type EditorGuidancePolicy } from "./use-studio-layer-guidance";
import type { LoadedLayerStack } from "./use-studio-layer-images";
import type { StackLayer } from "@/lib/studio-layer-stack";
import { exportLayerStack, layerExportKey } from "@/lib/studio-layer-export";

export type SharedEditorReference = {
  models?: import("@/lib/types").MediaModelSummary[]; modelKey?: string; onModelChange?: (key: string) => void;
  source: ImageEditorSource; initial: EditableImageGuidance | null; policy: EditorGuidancePolicy;
  prompt: string; onPromptChange: (prompt: string) => void; references: ReactNode;
  referencesChanged?: boolean;
  stagingFiles: boolean; suspended: boolean;
  onApply: (guidance: ImageGuidance | null, composition?: File) => Promise<void>;
};
export function useStudioLayerReferenceApply(reference: SharedEditorReference | undefined, layers: StackLayer[], initial: StackLayer[], images: LoadedLayerStack | null, mode: GuidanceMode, prompt: string) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const changed = layerExportKey(layers) !== layerExportKey(initial);
  const restriction = (mode === "markup" ? reference?.policy.markupRestriction : null) || cutoutSelectorIssue(layers, mode, reference?.policy.selector);
  const allowed = referenceAllowed(reference, mode) && Boolean(images) && !restriction;
  async function apply(approved: boolean) {
    if (running.current || !allowed) return;
    if (changed && !approved) { setConfirming(true); return; }
    running.current = true; setBusy(true); setError("");
    try {
      const guidance = await buildLayerGuidance(layers, images!, mode, reference!.source.id, reference!.policy);
      const file = await editedComposition(changed, layers, images!);
      await reference!.onApply(guidance, file);
      reference!.onPromptChange(prompt);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not apply the edit. Your draft is still here."); }
    finally { running.current = false; setBusy(false); }
  }
  return { busy, error, allowed, confirming, restriction, cancel: () => setConfirming(false),
    apply: () => { apply(false).catch(() => {}); }, confirm: () => { setConfirming(false); apply(true).catch(() => {}); } };
}

function referenceAllowed(reference: SharedEditorReference | undefined, mode: GuidanceMode) {
  if (!reference) return false;
  const { policy } = reference;
  if (mode === "mask") return policy.canMask && !policy.restriction;
  return policy.canMarkup && !policy.markupRestriction;
}
async function editedComposition(changed: boolean, layers: StackLayer[], images: LoadedLayerStack) {
  return changed ? new File([await exportLayerStack(layers, images)], "Edited image.png", { type: "image/png" }) : undefined;
}
