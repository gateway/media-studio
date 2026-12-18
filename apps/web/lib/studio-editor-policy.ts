import { modelInputLimit } from "./studio-model-support";
import { guidanceSupportsOutput, maskInputError } from "./studio-image-guidance";
import type { MediaModelSummary } from "./types";
import type { EditorGuidancePolicy } from "@/hooks/studio/use-studio-layer-guidance";

export function studioEditorPolicy(model: MediaModelSummary | null, output: unknown, restriction: string | null = null): EditorGuidancePolicy {
  const { key, label, studio_image_guidance: support = {} } = model ?? { key: "", label: "Current model" };
  return { label, canMask: guidanceSupportsOutput(support.mask, output),
    canMarkup: guidanceSupportsOutput(support.markup, output), brushPair: key === "nano-banana-3",
    maskConvention: key === "nano-banana-3" ? "white-on-black" : "transparent", selector: key === "nano-banana-3-segment", restriction };
}
export function editorMaskRestriction(model: MediaModelSummary | null, imageCount: number, hasVideo: boolean, options: Record<string, unknown>) {
  return model?.key === "nano-banana-3" ? maskInputError(imageCount, hasVideo, options) : null;
}
export function editorModelChoices(models: MediaModelSummary[]) {
  return models.filter((model) => model.generation_kind === "image" && modelInputLimit(model, "image_inputs") > 0);
}
