"use client";
import type { MediaModelSummary } from "@/lib/types";
import type { ReactNode } from "react";
import StudioLayerEditor from "./studio-layer-editor";
import type { EditableImageGuidance, ImageGuidance } from "@/lib/studio-image-editor-marks";
import type { ImageEditorSource } from "@/lib/studio-image-guidance";
import type { EditorGuidancePolicy } from "@/hooks/studio/use-studio-layer-guidance";

type ImageEditorProps = {
  source: ImageEditorSource; initial: EditableImageGuidance | null; canMask: boolean; canMarkup: boolean;
  referencesChanged?: boolean;
  suspended: boolean; stagingFiles: boolean; references: ReactNode; prompt: string;
  policy?: EditorGuidancePolicy;
  models?: MediaModelSummary[]; modelKey?: string; onModelChange?: (key: string) => void;
  onPromptChange: (prompt: string) => void;
  onApply: (draft: ImageGuidance | null, composition?: File) => Promise<void>;
  onCancel: () => void;
};
export default function StudioImageEditorDialog({ source, initial, canMask, canMarkup, suspended, stagingFiles, references, prompt, policy, models, modelKey, onModelChange, referencesChanged,
  onPromptChange, onApply, onCancel }: ImageEditorProps) {
  return <StudioLayerEditor sourceUrl={typeof source.original === "string" ? source.original : "local-reference"} onClose={onCancel}
    reference={{ source, initial, suspended, stagingFiles, references, prompt, onPromptChange, onApply, models, modelKey, onModelChange, referencesChanged,
      policy: policy ?? { label: "Current model", canMask, canMarkup } }} />;
}
