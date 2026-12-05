import { useCallback, useEffect, useRef } from "react";

import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import {
  buildNormalizedStudioOptions,
  type PresetSlotState,
  type StructuredPresetTextField,
} from "@/lib/media-studio-helpers";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

type StudioComposerGuardEffectsOptions = {
  draftReady: boolean;
  presetReady: boolean;
  models: MediaModelSummary[];
  enabledModels: MediaModelSummary[];
  studioReadyModels: MediaModelSummary[];
  currentModel: MediaModelSummary | null;
  currentModelExposed: boolean;
  currentModelEnabled: boolean;
  currentModelSupportsStructuredPresets: boolean;
  modelKey: string;
  modelMaxOutputs: number;
  selectedPresetId: string;
  currentPresetId?: string | null;
  currentPresetDefaultOptions: Record<string, unknown> | null;
  currentPresetCompatibleWithModel: boolean;
  structuredPresetTextFields: StructuredPresetTextField[];
  seedanceComposer: boolean;
  sourceAssetId: string | number | null;
  resolvedSourceAsset: MediaAsset | null;
  currentSourceAsset: MediaAsset | null;
  maxImageInputs: number;
  maxVideoInputs: number;
  maxAudioInputs: number;
  attachments: AttachmentRecord[];
  presetSlotStates: Record<string, PresetSlotState>;
  setters: {
    setModelKey: (value: string) => void;
    setSelectedPresetId: (value: string) => void;
    setSelectedPromptIds: (value: string[]) => void;
    setValidation: (value: null) => void;
    setFormMessage: React.Dispatch<React.SetStateAction<ComposerStatusMessage | null>>;
    setStagedSourceAssetSnapshot: React.Dispatch<React.SetStateAction<MediaAsset | null>>;
    setSourceAssetId: React.Dispatch<React.SetStateAction<string | number | null>>;
    setLastStructuredPresetModelKey: (value: string) => void;
    setOutputCount: React.Dispatch<React.SetStateAction<number>>;
    setOptionValues: React.Dispatch<React.SetStateAction<Record<string, unknown>>>;
    setPresetInputValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    setPresetSlotStates: React.Dispatch<React.SetStateAction<Record<string, PresetSlotState>>>;
    setAttachments: React.Dispatch<React.SetStateAction<AttachmentRecord[]>>;
  };
};

function trimComposerAttachments(
  current: AttachmentRecord[],
  remaining: Record<AttachmentRecord["kind"], number>,
) {
  const retained: AttachmentRecord[] = [];
  for (const attachment of current) {
    if (remaining[attachment.kind] <= 0) continue;
    remaining[attachment.kind] -= 1;
    retained.push(attachment);
  }
  return retained.length === current.length ? current : retained;
}

function fallbackModelKey(...catalogs: MediaModelSummary[][]) {
  for (const [first] of catalogs) {
    if (first?.key != null) return first.key;
  }
  return "nano-banana-2";
}

export function useStudioComposerGuardEffects({
  draftReady,
  presetReady,
  models,
  enabledModels,
  studioReadyModels,
  currentModel,
  currentModelExposed,
  currentModelEnabled,
  currentModelSupportsStructuredPresets,
  modelKey,
  modelMaxOutputs,
  selectedPresetId,
  currentPresetId,
  currentPresetDefaultOptions,
  currentPresetCompatibleWithModel,
  structuredPresetTextFields,
  seedanceComposer,
  sourceAssetId,
  resolvedSourceAsset,
  currentSourceAsset,
  maxImageInputs,
  maxVideoInputs,
  maxAudioInputs,
  attachments,
  presetSlotStates,
  setters,
}: StudioComposerGuardEffectsOptions) {
  const {
    setModelKey,
    setSelectedPresetId,
    setSelectedPromptIds,
    setValidation,
    setFormMessage,
    setStagedSourceAssetSnapshot,
    setSourceAssetId,
    setLastStructuredPresetModelKey,
    setOutputCount,
    setOptionValues,
    setPresetInputValues,
    setPresetSlotStates,
    setAttachments,
  } = setters;

  const applyFallbackModel = useCallback((fallbackKey: string, text: string) => {
    if (fallbackKey === modelKey) {
      return;
    }
    setModelKey(fallbackKey);
    setOptionValues(buildNormalizedStudioOptions(models.find((model) => model.key === fallbackKey) ?? null, {}, null));
    setSelectedPresetId("");
    setSelectedPromptIds([]);
    setValidation(null);
    setFormMessage({ tone: "warning", text });
  }, [modelKey, models, setFormMessage, setModelKey, setOptionValues, setSelectedPresetId, setSelectedPromptIds, setValidation]);

  const exposedFallback = fallbackModelKey(enabledModels, studioReadyModels, models);

  useEffect(() => {
    if (currentModelExposed) {
      return;
    }
    applyFallbackModel(
      exposedFallback,
      currentModel?.studio_hidden_reason || "Studio hid that model because its current input contract is not supported yet.",
    );
  }, [
    applyFallbackModel,
    exposedFallback,
    currentModel?.studio_hidden_reason,
    currentModelExposed,
    enabledModels,
    studioReadyModels,
  ]);

  useEffect(() => {
    if (currentModelEnabled) {
      return;
    }
    const fallbackKey = fallbackModelKey(enabledModels, models);
    applyFallbackModel(fallbackKey, "That model is disabled in Settings, so Studio switched to an enabled model.");
  }, [applyFallbackModel, currentModelEnabled, enabledModels, models, studioReadyModels]);

  useEffect(() => {
    if (!draftReady) return;
    if (sourceAssetId == null) {
      setStagedSourceAssetSnapshot(null);
      return;
    }
    if (resolvedSourceAsset) {
      setStagedSourceAssetSnapshot(resolvedSourceAsset);
    }
  }, [draftReady, resolvedSourceAsset, setStagedSourceAssetSnapshot, sourceAssetId]);

  useEffect(() => {
    if (!currentModelSupportsStructuredPresets) {
      return;
    }
    setLastStructuredPresetModelKey(modelKey);
  }, [currentModelSupportsStructuredPresets, modelKey, setLastStructuredPresetModelKey]);

  useEffect(() => {
    setOutputCount((current) => Math.min(Math.max(1, current), modelMaxOutputs));
  }, [modelMaxOutputs, setOutputCount]);

  useEffect(() => {
    if (!presetReady) return;
    setOptionValues((current) => buildNormalizedStudioOptions(currentModel, current, currentPresetDefaultOptions));
  }, [presetReady, currentModel, currentPresetDefaultOptions, currentPresetId, modelKey, setOptionValues]);

  useEffect(() => {
    if (!presetReady || !selectedPresetId || currentPresetCompatibleWithModel) {
      return;
    }
    setSelectedPresetId("");
    setPresetInputValues({});
    setPresetSlotStates((current) => {
      for (const state of Object.values(current)) {
        if (state?.previewUrl && state.file) {
          URL.revokeObjectURL(state.previewUrl);
        }
      }
      return {};
    });
    setValidation(null);
  }, [presetReady, currentPresetCompatibleWithModel, selectedPresetId, setPresetInputValues, setPresetSlotStates, setSelectedPresetId, setValidation]);

  useEffect(() => {
    if (!presetReady) return;
    const nextValues: Record<string, string> = {};
    for (const field of structuredPresetTextFields) {
      nextValues[field.key] = field.defaultValue ?? "";
    }
    setPresetInputValues((current) => ({ ...nextValues, ...current }));
  }, [presetReady, currentPresetId, setPresetInputValues, structuredPresetTextFields]);

  const previewUrls = useRef(new Set<string>());
  useEffect(() => {
    const currentUrls = new Set([...attachments, ...Object.values(presetSlotStates)]
      .flatMap((resource) => resource?.file && resource.previewUrl ? [resource.previewUrl] : []));
    for (const url of previewUrls.current) {
      if (!currentUrls.has(url)) URL.revokeObjectURL(url);
    }
    previewUrls.current = currentUrls;
  }, [attachments, presetSlotStates]);

  useEffect(() => {
    return () => {
      for (const url of previewUrls.current) URL.revokeObjectURL(url);
      previewUrls.current.clear();
    };
  }, []);

  const shouldTrimStandardInputs = draftReady && !seedanceComposer;
  useEffect(() => {
    if (!shouldTrimStandardInputs) return;
    const sourceKind = currentSourceAsset?.generation_kind ?? null;
    if ((sourceKind === "image" && maxImageInputs <= 0) || (sourceKind === "video" && maxVideoInputs <= 0)) {
      setStagedSourceAssetSnapshot(null);
      setSourceAssetId(null);
    }
    setAttachments((current) => trimComposerAttachments(current, {
      images: maxImageInputs - Number(sourceKind === "image"),
      videos: maxVideoInputs - Number(sourceKind === "video"),
      audios: maxAudioInputs,
    }));
  }, [currentSourceAsset, maxAudioInputs, maxImageInputs, maxVideoInputs, shouldTrimStandardInputs, setAttachments, setSourceAssetId, setStagedSourceAssetSnapshot]);
}
