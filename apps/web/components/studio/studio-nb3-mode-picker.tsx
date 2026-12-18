// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"use client";

import { Image as ImageIcon, Layers, Scissors, Expand } from "lucide-react";
import { StudioComposerChoiceSwitch } from "@/components/studio/studio-composer-controls";
import { availableNb3ComposerModes, isNb3ComposerModel } from "@/lib/studio-nb3-composer";
import type { MediaModelSummary } from "@/lib/types";

const icons = { "nano-banana-3": ImageIcon, "nano-banana-3-layer-decomposition": Layers,
  "nano-banana-3-segment": Scissors, "nano-banana-3-upscale": Expand };

export function StudioNb3ModePicker({ modelKey, models, onSelect, hidden = false }: {
  modelKey: string; models: MediaModelSummary[]; hidden?: boolean; onSelect: (key: string) => void;
}) {
  if (hidden || !isNb3ComposerModel(modelKey)) return null;
  return <StudioComposerChoiceSwitch label="Nano Banana 3 mode"
    choices={availableNb3ComposerModes(models).map(({ key, label }) => ({
      key, label, icon: icons[key], selected: modelKey === key, onSelect: () => onSelect(key),
    }))} />;
}
