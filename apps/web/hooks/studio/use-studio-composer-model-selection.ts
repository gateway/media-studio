import { useRef, type Dispatch, type SetStateAction } from "react";
import { happywanResolutionUpdate, happywanResolutionOptions } from "@/lib/studio-happywan";
import { studioStillFormat } from "@/lib/studio-output";
import { buildNormalizedStudioOptions, modelInputLimit } from "@/lib/media-studio-helpers";
import { isNb3ComposerModel } from "@/lib/studio-nb3-composer";
import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

export function useStudioComposerModelSelection({ models, optionModels = models, requestOutputFormat, modelKey, optionValues, attachments, sourceAsset,
  setModelKey, setOptionValues, setValidation, setFormMessage, setOpenPicker }: {
  models: MediaModelSummary[]; optionModels?: MediaModelSummary[]; requestOutputFormat?: unknown;
  modelKey: string; optionValues: Record<string, unknown>;
  attachments: AttachmentRecord[]; sourceAsset: MediaAsset | null;
  setModelKey: (key: string) => void;
  setOptionValues: Dispatch<SetStateAction<Record<string, unknown>>>;
  setValidation: (value: null) => void;
  setFormMessage: (message: ComposerStatusMessage | null) => void;
  setOpenPicker: (value: string | null) => void;
}) {
  const modeOptions = useRef(new Map<string, Record<string, unknown>>());
  function selectModel(value: string) {
    modeOptions.current.clear();
    const model = models.find((entry) => entry.key === value) ?? null;
    setModelKey(value);
    setOptionValues(buildNormalizedStudioOptions(model, {}, null));
    setValidation(null);
  }
  function selectNb3Mode(value: string) {
    const model = models.find((entry) => entry.key === value && entry.studio_exposed !== false);
    if (!isNb3ComposerModel(value) || !model) return;
    if (hasTooManyReferences(model, attachments, sourceAsset)) {
      setFormMessage({ tone: "warning", text: "Remove extra references before switching modes. Your current draft is still here." });
      return;
    }
    if (value === modelKey) return;
    modeOptions.current.set(modelKey, optionValues);
    setModelKey(value);
    setOptionValues(buildNormalizedStudioOptions(model, modeOptions.current.get(value) ?? {}, null));
    setValidation(null);
    setOpenPicker(null);
    setFormMessage(null);
  }
  function updateOption(optionKey: string, value: unknown) {
    const selection = happywanResolutionUpdate(modelKey, optionKey, value, optionModels);
    if (selection) {
      const next = happywanResolutionOptions(selection.target, optionValues, selection.resolution);
      setModelKey(selection.modelKey);
      setOptionValues(buildNormalizedStudioOptions(selection.target, next, null));
      setValidation(null);
      return;
    }
    setOptionValues((current) => {
      const next = { ...current, [optionKey]: value };
      if (optionKey === "output_format") {
        next.studio_still_format = studioStillFormat({ ...current, output_format: requestOutputFormat });
      }
      return next;
    });
  }

  return { selectModel, selectNb3Mode, updateOption, clearNb3ModeOptions: () => modeOptions.current.clear() };
}

function hasTooManyReferences(model: MediaModelSummary, attachments: AttachmentRecord[], source: MediaAsset | null) {
  const limits = [["images", "image_inputs", "image"], ["videos", "video_inputs", "video"], ["audios", "audio_inputs", "audio"]] as const;
  return limits.some(([kind, input, generationKind]) =>
    attachments.filter((item) => item.kind === kind).length + Number(source?.generation_kind === generationKind) > modelInputLimit(model, input));
}
