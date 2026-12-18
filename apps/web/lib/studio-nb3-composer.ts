// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import type { MediaModelSummary } from "@/lib/types";

export const nb3ComposerModes = [
  { key: "nano-banana-3", label: "Image" },
  { key: "nano-banana-3-layer-decomposition", label: "Layers" },
  { key: "nano-banana-3-segment", label: "Cutout" },
  { key: "nano-banana-3-upscale", label: "Upscale" },
] as const;

export function isNb3ComposerModel(key: string) {
  return nb3ComposerModes.some((mode) => mode.key === key);
}

export function availableNb3ComposerModes(models: MediaModelSummary[]) {
  return nb3ComposerModes.filter(({ key }) => models.some((model) => model.key === key && model.studio_exposed !== false));
}

export function nb3ComposerModelChoices<T extends { value: string; label: string }>(choices: T[]) {
  const preferred = nb3ComposerModes.map(({ key }) => choices.find(({ value }) => value === key)).find(Boolean);
  let added = false;
  return choices.flatMap((choice) => {
    if (!isNb3ComposerModel(choice.value)) return [choice];
    if (added || !preferred) return [];
    added = true;
    return [{ ...preferred, label: "Nano Banana 3" }];
  });
}

// Composer deliberately omits advanced per-layer descriptions. Keep saved data intact.
export function nb3ComposerOptions(modelKey: string, options: Record<string, unknown>) {
  if (modelKey !== "nano-banana-3-layer-decomposition") return options;
  return Object.fromEntries(Object.entries(options).filter(([key]) => key !== "layer_prompts"));
}

export function nb3ComposerPromptHint(modelKey: string) {
  if (modelKey === "nano-banana-3-layer-decomposition") return "Optionally describe how to separate this image";
  if (modelKey === "nano-banana-3-segment") return "Optionally add instructions for the cutouts";
  return undefined;
}

export function nb3ComposerDefaultModelKey(models: MediaModelSummary[]) {
  const first = models[0]?.key;
  return first && isNb3ComposerModel(first) && models.some((model) => model.key === "nano-banana-3")
    ? "nano-banana-3" : first;
}

export function nb3ComposerLabel(modelKey: string, fallback: string) {
  return isNb3ComposerModel(modelKey) ? "Nano Banana 3" : fallback;
}

export function nb3ComposerSelectedValue(modelKey: string, choices: Array<{ value: string }>) {
  return isNb3ComposerModel(modelKey) ? choices.find((choice) => isNb3ComposerModel(choice.value))?.value : modelKey;
}

export function nb3ComposerOptionEntries(modelKey: string, entries: Array<[string, Record<string, unknown>]>) {
  return entries.filter(([key]) => modelKey !== "nano-banana-3-layer-decomposition" || key !== "layer_prompts");
}

export function nb3ComposerPromptMaxChars(model: MediaModelSummary | null) {
  if (!model || !isNb3ComposerModel(model.key)) return undefined;
  const limits: Record<string, number> = { "nano-banana-3": 20000, "nano-banana-3-layer-decomposition": 2000, "nano-banana-3-segment": 500, "nano-banana-3-upscale": 0 };
  return Number(model.prompt?.max_chars ?? limits[model.key]);
}
