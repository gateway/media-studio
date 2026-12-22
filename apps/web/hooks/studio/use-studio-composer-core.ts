import { isHappyWanModel } from "@/lib/seedance-model";
import { happywanResolutionUpdate, happywanResolutionOptions } from "@/lib/studio-happywan";
import { editorReferenceReplacement, editorModelSelection } from "@/lib/studio-edited-reference";
import { studioLayerComposerAction } from "./use-studio-layer-composer";
import { useStudioComposerModelSelection } from "@/hooks/studio/use-studio-composer-model-selection";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AttachmentRecord, ComposerStatusMessage } from "@/lib/media-studio-contract";
import {
  buildChoiceList,
  buildOrderedImageInputs,
  buildNormalizedStudioOptions,
  displayChoiceLabel,
  filledStructuredPresetImageSlotCount,
  inferInputPattern,
  isFrameReferenceVideoModel,
  isRecord,
  modelSupportsFirstLastFrames,
  modelSupportsImageDrivenInputs,
  modelSupportsMotionControl,
  modelSupportsStructuredImagePreset,
  modelInputLimit,
  MULTI_SHOT_MODEL_KEYS,
  normalizeStructuredPresetImageSlots,
  normalizeStructuredPresetTextFields,
  optionBooleanValue,
  parseMultiShotScript,
  parseOptionChoice,
  pickerWidth,
  renderStructuredPresetPrompt,
  resolveStandardComposerSlots,
  resolveEnhancementPreviewVisual,
  resolveComposerSourceAsset,
  resolveStudioPresetTargetModel,
  resolveStudioOptions,
  seedanceReferenceTokenGuide,
  serializeOptionChoice,
  isStudioPresetVisible,
  studioPresetSupportedModels,
  studioValidationReady,
} from "@/lib/media-studio-helpers";
import {
  deriveStudioPricingOptions,
  estimateFromPricingSnapshot,
  resolveStudioPricingDisplay,
  studioUsageBasedPricing,
} from "@/lib/studio-pricing";
import {
  findMediaAssetById,
  isStructuredMediaPreset,
  selectedPromptObjects,
} from "@/lib/studio-gallery";
import {
  pendingDraftFileError,
  readStudioComposerDraft,
} from "@/lib/studio-composer-draft";
import { resolveImageMaxBytes } from "@/lib/studio-composer-file-utils";
import { deriveStudioEnhancementState } from "@/lib/studio-enhancement-state";
import {
  studioPresetRequirementError,
  studioRequiredInputError,
  seedanceInputError,
} from "@/lib/studio-composer-requirements";
import { isPromptlessUpscale } from "@/lib/studio-upscale";
import { insertStudioPromptSnippet } from "@/lib/studio-prompt-snippets";
import { resolveStudioComposerInputRail, supportsStillVideoReferences } from "@/lib/studio-model-support";
import { studioStillFormat } from "@/lib/studio-output";
import { useStudioAttachments } from "@/hooks/studio/use-studio-attachments";
import { useStudioComposerDraftEffects } from "@/hooks/studio/use-studio-composer-draft-effects";
import { useStudioComposerGuardEffects } from "@/hooks/studio/use-studio-composer-guard-effects";
import { useStudioPresetDetail } from "@/hooks/studio/use-studio-shell-catalog";
import { useStudioComposerState } from "@/hooks/studio/use-studio-composer-state";
import { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import { useStudioComposerSubmit } from "@/hooks/studio/use-studio-composer-submit";
import type {
  MediaAsset,
  MediaBatch,
  MediaEnhancementConfig,
  MediaJob,
  MediaModelQueuePolicy,
  MediaModelSummary,
  MediaPreset,
  MediaQueueSettings,
  MediaSystemPrompt,
} from "@/lib/types";
import { segmentComposerRail, segmentInputError } from "@/lib/studio-segment";
import { isSingleJobImageTool, layerInputError, singleJobOutputCount } from "@/lib/studio-layers";

function selectComposerAttachmentList<T>(seedance: boolean, dedicated: T, standard: T) {
  return seedance ? dedicated : standard;
}

function standardComposerValue<T>(seedance: boolean, value: T) {
  return seedance ? null : value;
}

type UseStudioComposerParams = {
  models: MediaModelSummary[];
  presets: MediaPreset[];
  prompts: MediaSystemPrompt[];
  enhancementConfigs: MediaEnhancementConfig[];
  queueSettings: MediaQueueSettings | null;
  queuePolicies: MediaModelQueuePolicy[];
  pricingSnapshot?: Record<string, unknown> | null;
  remainingCredits?: number | null;
  localBatches: MediaBatch[];
  localAssets: MediaAsset[];
  favoriteAssets: MediaAsset[] | null;
  projectId: string | null;
  sourceAssetId: string | number | null;
  setSourceAssetId: React.Dispatch<
    React.SetStateAction<string | number | null>
  >;
  setOptimisticBatches: React.Dispatch<React.SetStateAction<MediaBatch[]>>;
  setLocalJobs: React.Dispatch<React.SetStateAction<MediaJob[]>>;
  upsertBatch: (batch: MediaBatch) => void;
  pollJob: (jobId: string) => Promise<void>;
  pollBatch: (batchId: string) => Promise<void>;
  formMessage: ComposerStatusMessage | null;
  setFormMessage: React.Dispatch<
    React.SetStateAction<ComposerStatusMessage | null>
  >;
  showActivity: (
    payload: {
      tone: "healthy" | "warning" | "danger";
      message: string;
      spinning?: boolean;
    },
    options?: { autoHideMs?: number },
  ) => void;
  refreshCreditBalance: () => Promise<void>;
};

export type StudioComposerController = ReturnType<typeof useStudioComposer>;

export function useStudioComposer({
  models,
  presets,
  prompts,
  enhancementConfigs,
  queueSettings,
  queuePolicies,
  pricingSnapshot,
  remainingCredits,
  localBatches,
  localAssets,
  favoriteAssets,
  projectId,
  sourceAssetId,
  setSourceAssetId,
  setOptimisticBatches,
  setLocalJobs,
  upsertBatch,
  pollJob,
  pollBatch,
  formMessage,
  setFormMessage,
  showActivity,
  refreshCreditBalance,
}: UseStudioComposerParams) {
  const draftRef = useRef<ReturnType<typeof readStudioComposerDraft> | undefined>(undefined);
  const [draftPersistenceEnabled, setDraftPersistenceEnabled] = useState(false);
  const [imageGuidanceTargetId, setImageGuidanceTargetId] =
    useState<string | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);
  const autoValidateTimerRef = useRef<number | null>(null);
  const validationRequestIdRef = useRef(0);
  const formMessageHideTimerRef = useRef<number | null>(null);
  const queuePolicyByModelKey = useMemo(
    () => new Map(queuePolicies.map((policy) => [policy.model_key, policy])),
    [queuePolicies],
  );
  const studioReadyModels = useMemo(
    () => models.filter((model) => model.studio_exposed !== false),
    [models],
  );
  const enabledModels = useMemo(
    () =>
      studioReadyModels.filter(
        (model) => queuePolicyByModelKey.get(model.key)?.enabled ?? true,
      ),
    [queuePolicyByModelKey, studioReadyModels],
  );
  const composerState = useStudioComposerState({
    initialDraft: draftRef.current ?? null,
    enabledModels,
    studioReadyModels,
    models,
  });
  const {
    modelKey,
    selectedPresetId,
    selectedPromptIds,
    prompt,
    presetInputValues,
    presetSlotStates,
    optionValues,
    enhanceDialogOpen,
    enhanceBusy,
    enhancePreview,
    enhanceError,
    attachments: draftAttachments,
    stagedSourceAssetSnapshot,
    isDragActive,
    validation,
    busyState,
    floatingComposerStatus,
    mobileComposerCollapsed,
    outputCount,
    openPicker,
    lastStructuredPresetModelKey,
  } = composerState.values;
  const {
    setModelKey,
    setSelectedPresetId,
    setSelectedPromptIds,
    setPrompt,
    setPresetInputValues,
    setPresetSlotStates,
    setOptionValues,
    setEnhanceDialogOpen,
    setEnhanceBusy,
    setEnhancePreview,
    setEnhanceError,
    setAttachments: setDraftAttachments,
    setStagedSourceAssetSnapshot,
    setIsDragActive,
    setValidation,
    setBusyState,
    setMobileComposerCollapsed,
    setOutputCount,
    setOpenPicker,
    setLastStructuredPresetModelKey,
  } = composerState.setters;

  const [seedanceAttachments, setSeedanceAttachments] = useState<AttachmentRecord[]>([]);
  // A pending decode can still commit to its original list after a model switch.
  const ownedAttachments = useMemo(
    () => [...draftAttachments, ...seedanceAttachments],
    [draftAttachments, seedanceAttachments],
  );
  const seedanceComposer = isFrameReferenceVideoModel(modelKey);
  const { attachments, setAttachments } = selectComposerAttachmentList(
    seedanceComposer,
    { attachments: seedanceAttachments, setAttachments: setSeedanceAttachments },
    { attachments: draftAttachments, setAttachments: setDraftAttachments },
  );
  const activeSourceAssetId = standardComposerValue(seedanceComposer, sourceAssetId);
  const pendingFileError = pendingDraftFileError(attachments);

  useEffect(() => {
    if (draftRef.current !== undefined) {
      return;
    }
    const draft = readStudioComposerDraft();
    draftRef.current = draft;
    if (draft) {
      // The draft reader clones these collections and normalizes media nulls.
      setSourceAssetId(draft.sourceAssetId);
      setImageGuidanceTargetId(draft.imageGuidanceTargetId ?? null);
      setModelKey(draft.modelKey);
      setSelectedPresetId(draft.selectedPresetId ?? "");
      setSelectedPromptIds(draft.selectedPromptIds);
      setPrompt(draft.prompt ?? "");
      setPresetInputValues(draft.presetInputValues);
      setPresetSlotStates(draft.presetSlotStates);
      setOptionValues(draft.optionValues);
      setDraftAttachments(draft.attachments);
      setSeedanceAttachments(draft.seedanceAttachments);
      setStagedSourceAssetSnapshot(draft.stagedSourceAssetSnapshot);
      setOutputCount(draft.outputCount ?? 1);
      setLastStructuredPresetModelKey(
        draft.lastNanoPresetModelKey ?? "nano-banana-2",
      );
    }
    setDraftPersistenceEnabled(true);
  }, [
    setDraftAttachments,
    setLastStructuredPresetModelKey,
    setModelKey,
    setOptionValues,
    setOutputCount,
    setPresetInputValues,
    setPresetSlotStates,
    setPrompt,
    setSelectedPresetId,
    setSelectedPromptIds,
    setSourceAssetId,
    setStagedSourceAssetSnapshot,
  ]);

  const currentModel = models.find((model) => model.key === modelKey) ?? null;
  const {
    currentPreset,
    presetDetailPending,
    presetDetailError,
    setPresetDetail,
  } = useStudioPresetDetail(presets, selectedPresetId);
  useEffect(() => {
    if (presetDetailError)
      setFormMessage({ tone: "danger", text: presetDetailError });
  }, [presetDetailError, setFormMessage]);
  const resolvedSourceAsset =
    findMediaAssetById(sourceAssetId, localAssets, favoriteAssets) ?? null;
  const currentSourceAsset = resolveComposerSourceAsset(
    activeSourceAssetId,
    stagedSourceAssetSnapshot,
    localAssets,
    favoriteAssets,
  );
  const {
    enhanceSupportsText,
    enhanceSupportsImage,
    enhanceEnabledForModel,
    enhanceHasSavedSystemPrompt,
    enhanceConfiguredForModel,
    enhanceSetupHref,
    enhanceProviderLabel,
    enhanceProviderModelId,
    enhanceImageAnalysisText,
    enhanceImageAnalysisStatus,
    enhanceModeLabel,
    enhanceReadinessLabel,
    enhanceHelperText,
  } = deriveStudioEnhancementState({
    modelKey,
    enhancementConfigs,
    enhancePreview,
  });
  const currentQueuePolicy = queuePolicyByModelKey.get(modelKey) ?? null;
  const currentModelEnabled = currentQueuePolicy?.enabled ?? true;
  const currentModelExposed = currentModel?.studio_exposed !== false;
  const currentModelSupportsStructuredPresets =
    modelSupportsStructuredImagePreset(currentModel, false) ||
    modelSupportsStructuredImagePreset(currentModel, true);
  const maxConcurrentJobs = Math.max(
    1,
    queueSettings?.max_concurrent_jobs ?? 10,
  );
  const promptlessUpscale = isPromptlessUpscale(modelKey);
  const modelMaxOutputs = singleJobOutputCount(modelKey, Math.max(
    1,
    currentQueuePolicy?.max_outputs_per_run ?? 1,
  ));
  const rawMaxImageInputs = modelInputLimit(currentModel, "image_inputs");
  const maxVideoInputs = modelInputLimit(currentModel, "video_inputs");
  const maxAudioInputs = modelInputLimit(currentModel, "audio_inputs");
  const imageAttachments = attachments.filter(
    (attachment) => attachment.kind === "images",
  );
  const videoAttachments = attachments.filter(
    (attachment) => attachment.kind === "videos",
  );
  const audioAttachments = attachments.filter(
    (attachment) => attachment.kind === "audios",
  );
  const seedanceFirstFrameAttachment =
    attachments.find(
      (attachment) =>
        attachment.kind === "images" && attachment.role === "first_frame",
    ) ?? null;
  const seedanceLastFrameAttachment =
    attachments.find(
      (attachment) =>
        attachment.kind === "images" && attachment.role === "last_frame",
    ) ?? null;
  const seedanceReferenceImages = attachments.filter(
    (attachment) =>
      attachment.kind === "images" && attachment.role === "reference",
  );
  const seedanceReferenceVideos = attachments.filter(
    (attachment) =>
      attachment.kind === "videos" && attachment.role === "reference",
  );
  const seedanceReferenceAudios = attachments.filter(
    (attachment) =>
      attachment.kind === "audios" && attachment.role === "reference",
  );
  const sourceAssetIsImage = currentSourceAsset?.generation_kind === "image";
  const sourceAssetIsVideo = currentSourceAsset?.generation_kind === "video";
  const stagedImageCount =
    imageAttachments.length + (sourceAssetIsImage ? 1 : 0);
  const stagedVideoCount =
    videoAttachments.length + (sourceAssetIsVideo ? 1 : 0);
  const stagedAudioCount = audioAttachments.length;
  const { showFloatingComposerBanner } = composerState;

  const draftReferenceStatus = useStudioComposerDraftEffects({
    initialDraft: draftRef.current ?? null,
    persistenceEnabled: draftPersistenceEnabled,
    presetDetailPending,
    sourceAssetId,
    imageGuidanceTargetId,
    modelKey,
    selectedPresetId,
    selectedPromptIds,
    prompt,
    presetInputValues,
    presetSlotStates,
    optionValues,
    attachments: draftAttachments,
    seedanceAttachments,
    stagedSourceAssetSnapshot,
    outputCount,
    lastStructuredPresetModelKey,
    setAttachments: setDraftAttachments,
    setSeedanceAttachments,
    setPresetSlotStates,
  });

  function stageSourceAsset(asset: MediaAsset | null) {
    setStagedSourceAssetSnapshot(asset);
    setSourceAssetId(asset?.asset_id ?? null);
  }

  function clearSourceAsset() {
    stageSourceAsset(null);
  }

  const structuredPresetTextFields = useMemo(
    () => normalizeStructuredPresetTextFields(currentPreset),
    [currentPreset],
  );
  const structuredPresetImageSlots = useMemo(
    () => normalizeStructuredPresetImageSlots(currentPreset),
    [currentPreset],
  );
  const currentPresetSupportedModelKeys = useMemo(
    () => new Set(studioPresetSupportedModels(currentPreset, models)),
    [currentPreset, models],
  );
  const currentPresetCompatibleWithModel =
    Boolean(currentPreset) && currentPresetSupportedModelKeys.has(modelKey);
  const currentPresetDefaultOptions =
    currentPresetCompatibleWithModel &&
    isRecord(currentPreset?.default_options_json)
      ? currentPreset.default_options_json
      : null;
  const structuredPresetActive =
    currentModelSupportsStructuredPresets &&
    currentPresetCompatibleWithModel &&
    isStructuredMediaPreset(currentPreset);
  const structuredPresetImageInputCount = structuredPresetActive
    ? filledStructuredPresetImageSlotCount(
        presetSlotStates,
        structuredPresetImageSlots,
      )
    : 0;
  const inputPattern = inferInputPattern(
    currentModel,
    attachments,
    currentSourceAsset,
  );
  const effectiveSeedanceMode = seedanceComposer ? inputPattern : "prompt_only";
  const { options: requestOptions, entries: compactOptionEntries } = useMemo(
    () => resolveStudioOptions(currentModel, optionValues, currentPresetDefaultOptions, inputPattern),
    [currentModel, currentPresetDefaultOptions, inputPattern, optionValues],
  );
  const modelHasImageDrivenInputs =
    modelSupportsImageDrivenInputs(currentModel);
  const modelHasFirstLastFrameInputs =
    modelSupportsFirstLastFrames(currentModel);
  const modelHasMotionControlInputs = modelSupportsMotionControl(currentModel);
  const maxImageInputs = modelHasImageDrivenInputs ? rawMaxImageInputs : 0;
  const orderedImageInputs = useMemo(
    () =>
      buildOrderedImageInputs(
        currentSourceAsset,
        imageAttachments,
        sourceAssetIsImage,
      ),
    [currentSourceAsset, imageAttachments, sourceAssetIsImage],
  );
  const standardComposerLayout = useMemo(
    () =>
      structuredPresetActive
        ? { slots: [], summaryLabel: null, usesExplicitSlots: false }
        : resolveStandardComposerSlots({
            model: currentModel,
            attachments,
            sourceAsset: currentSourceAsset,
          }),
    [attachments, currentModel, currentSourceAsset, structuredPresetActive],
  );
  const explicitVideoImageSlots =
    standardComposerLayout.usesExplicitSlots &&
    standardComposerLayout.slots.length > 0 &&
    standardComposerLayout.slots.every((slot) => slot.kind === "image");
  const explicitMotionControlSlots = standardComposerLayout.slots.some(
    (slot) => slot.role === "driving_video",
  );
  const visibleExplicitVideoImageSlots = standardComposerLayout.slots.filter(
    (slot) => slot.kind === "image" && slot.visible,
  ).length;
  const multiShotsEnabled =
    MULTI_SHOT_MODEL_KEYS.has(modelKey) &&
    optionBooleanValue(optionValues["multi_shots"]);
  const multiShotScript = useMemo(
    () => parseMultiShotScript(prompt, optionValues["duration"]),
    [optionValues, prompt],
  );
  const multiShotScriptError = multiShotsEnabled
    ? (multiShotScript.errors[0] ?? null)
    : null;
  const selectedPromptList = selectedPromptObjects(selectedPromptIds, prompts);
  const availableStudioPresets = useMemo(
    () => presets.filter((preset) => isStudioPresetVisible(preset, models)),
    [models, presets],
  );
  const modelPresets = currentModelSupportsStructuredPresets
    ? availableStudioPresets.filter((preset) =>
        studioPresetSupportedModels(preset, models).includes(modelKey),
      )
    : [];
  const structuredPresetPromptPreview = structuredPresetActive
    ? renderStructuredPresetPrompt(
        currentPreset?.prompt_template ?? "",
        presetInputValues,
        presetSlotStates,
        structuredPresetImageSlots,
      )
    : "";
  const presetRequirementError = studioPresetRequirementError({
    presetDetailPending,
    structuredPresetActive,
    currentPresetCompatibleWithModel,
    currentPreset,
    structuredPresetTextFields,
    structuredPresetImageSlots,
    presetInputValues,
    presetSlotStates,
    attachments,
    sourceAsset: currentSourceAsset,
  });
  const requiredInputError = useMemo(
    () =>
      seedanceInputError(currentModel, attachments) ?? studioRequiredInputError({
        slots: standardComposerLayout.slots,
        model: currentModel,
        attachments,
        sourceAsset: currentSourceAsset,
        optionValues: requestOptions,
        stagedImageCount,
        structuredPresetImageInputCount,
      }),
    [
      attachments,
      currentModel,
      currentSourceAsset,
      requestOptions,
      stagedImageCount,
      structuredPresetImageInputCount,
      standardComposerLayout.slots,
    ],
  );
  const missingRequiredInputError = pendingFileError ?? segmentInputError(currentModel, prompt, optionValues, attachments, currentSourceAsset, layerInputError(currentModel, prompt, requestOptions, attachments, currentSourceAsset, requiredInputError));
  const firstPresetSlotPreview =
    structuredPresetImageSlots
      .map((slot) => presetSlotStates[slot.key]?.previewUrl)
      .find((value) => Boolean(value)) ?? null;
  const enhancementPreviewVisual = resolveEnhancementPreviewVisual({
    structuredPresetActive,
    firstPresetSlotPreview,
    orderedImageInputs,
    currentSourceAsset,
    imageAttachmentPreviewUrls: imageAttachments.map(
      (attachment) => attachment.previewUrl,
    ),
  });
  const seedanceReferenceGuideTokens = useMemo(
    () => seedanceReferenceTokenGuide(attachments, modelKey),
    [attachments, modelKey],
  );
  const seedanceReferenceGuideText = seedanceReferenceGuideTokens.length
    ? `Reference staged assets in the prompt with ${seedanceReferenceGuideTokens.join(", ")}.`
    : isHappyWanModel(modelKey) ? "Reference uploads can be mentioned with Image1, Video1, or Audio1 once staged."
      : "Reference uploads can be mentioned in the prompt with @image1, @video1, or @audio1 once staged.";
  const optionSignature = useMemo(
    () => JSON.stringify(requestOptions),
    [requestOptions],
  );
  const pricingOptions = useMemo(() =>
    deriveStudioPricingOptions({
      modelKey,
      options: requestOptions,
      attachments,
      sourceAsset: currentSourceAsset,
    }), [
    attachments,
    currentSourceAsset,
    modelKey,
    requestOptions,
  ]);
  const selectedPromptSignature = useMemo(
    () => selectedPromptIds.join("|"),
    [selectedPromptIds],
  );
  const attachmentSignature = useMemo(
    () =>
      attachments
        .map(
          (attachment) =>
            `${attachment.id}:${attachment.file?.name ?? attachment.referenceId ?? ""}:${attachment.file?.size ?? 0}:${attachment.kind}:${attachment.role ?? ""}`,
        )
        .join("|"),
    [attachments],
  );
  const localPricingEstimate = useMemo(
    () =>
      estimateFromPricingSnapshot(
        pricingSnapshot,
        modelKey,
        pricingOptions,
        outputCount,
      ),
    [modelKey, outputCount, pricingOptions, pricingSnapshot],
  );
  const { estimatedCredits, estimatedCostUsd, generatePriceLabel } = useMemo(
    () =>
      resolveStudioPricingDisplay(
        validation,
        localPricingEstimate,
        outputCount,
      ),
    [outputCount, validation, localPricingEstimate],
  );
  const formattedRemainingCredits =
    typeof remainingCredits === "number"
      ? `${remainingCredits.toFixed(remainingCredits % 1 === 0 ? 0 : 1)}`
      : null;
  const generateButtonLabel =
    busyState === "submit"
      ? promptlessUpscale ? "Upscaling..." : "Generating..."
      : promptlessUpscale ? "Upscale" : "Generate";
  const pricingHelperText = generatePriceLabel
    ? modelMaxOutputs > 1
      ? `Estimated Price shows the total for ${outputCount} output${outputCount === 1 ? "" : "s"}.`
      : "Estimated Price shows the total for this request."
    : null;
  const currentImageMaxBytes = useMemo(
    () => resolveImageMaxBytes(currentModel),
    [currentModel],
  );
  const validationReady = studioValidationReady(validation);
  const composerHasSubmittableInput = structuredPresetActive
    ? Boolean(structuredPresetPromptPreview)
    : multiShotsEnabled
      ? multiShotScript.shots.length > 0 && !multiShotScriptError
      : isSingleJobImageTool(modelKey) ? stagedImageCount === 1 : Boolean(prompt.trim());
  const canSubmit =
    busyState === "idle" &&
    !missingRequiredInputError &&
    !presetRequirementError &&
    composerHasSubmittableInput;
  const composerStatusMessage =
    busyState === "validate"
      ? ({
          tone: "warning",
          text: "Checking your request and refreshing the estimate.",
        } as const)
      : busyState === "submit"
        ? ({ tone: "warning", text: "Sending your render to Studio." } as const)
        : formMessage;
  const imageSlotLabels = standardComposerLayout.slots
    .filter((slot) => slot.kind === "image")
    .map((slot) => slot.label);
  const canUseSourceAsset =
    !seedanceComposer && (maxImageInputs > 0 || maxVideoInputs > 0);
  const canOpenReferenceLibrary =
    (structuredPresetActive && structuredPresetImageSlots.length > 0) ||
    seedanceComposer ||
    maxImageInputs > 0;
  const imageLimitLabel =
    maxImageInputs > 0
      ? `${stagedImageCount} / ${maxImageInputs} images`
      : null;
  const canAddMoreImages =
    maxImageInputs > 0 && stagedImageCount < maxImageInputs;
  const canAddMoreVideos =
    maxVideoInputs > 0 && stagedVideoCount < maxVideoInputs;
  const canAddMoreAudios =
    maxAudioInputs > 0 && stagedAudioCount < maxAudioInputs;

  useStudioComposerGuardEffects({
    draftReady: draftPersistenceEnabled,
    presetReady: draftPersistenceEnabled && !presetDetailPending,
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
    currentPresetId: currentPreset?.preset_id ?? null,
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
    attachments: ownedAttachments,
    presetSlotStates,
    setters: {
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
      setAttachments: setDraftAttachments,
    },
  });

  useEffect(() => {
    return () => {
      if (autoValidateTimerRef.current) {
        window.clearTimeout(autoValidateTimerRef.current);
      }
      if (formMessageHideTimerRef.current) {
        window.clearTimeout(formMessageHideTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (formMessageHideTimerRef.current) {
      window.clearTimeout(formMessageHideTimerRef.current);
      formMessageHideTimerRef.current = null;
    }
    if (busyState !== "idle" || !formMessage?.text) {
      return;
    }
    formMessageHideTimerRef.current = window.setTimeout(() => {
      setFormMessage((current) =>
        current?.text === formMessage.text ? null : current,
      );
      formMessageHideTimerRef.current = null;
    }, 4200);
  }, [busyState, formMessage, setFormMessage]);

  function updateOption(optionKey: string, value: unknown) {
    const selection = happywanResolutionUpdate(modelKey, optionKey, value, models);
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
        next.studio_still_format = studioStillFormat({ ...current, output_format: requestOptions.output_format });
      }
      return next;
    });
  }

  function insertPromptSnippet(snippet: string) {
    insertStudioPromptSnippet({
      snippet,
      input: promptInputRef.current,
      prompt,
      setPrompt,
    });
  }

  const {
    addFiles,
    addRestoredFiles,
    addGalleryAssetAsAttachment,
    addReferenceMediaAsAttachment,
    assignPresetSlotFile,
    assignPresetSlotAsset,
    assignPresetSlotReference,
    clearPresetSlot,
    removeAttachment,
    retainAttachments,
    promoteOriginal,
    clearPresetSlotStateValues,
  } = useStudioAttachments({
    attachments,
    ownedAttachments,
    seedanceComposer,
    resolveRestoreDestination(targetModelKey) {
      const seedance = isFrameReferenceVideoModel(targetModelKey);
      return {
        seedanceComposer: seedance,
        setAttachments: selectComposerAttachmentList(seedance, setSeedanceAttachments, setDraftAttachments),
      };
    },
    maxImageInputs,
    maxVideoInputs,
    maxAudioInputs,
    stagedImageCount,
    stagedVideoCount,
    stagedAudioCount,
    setFormMessage,
    setAttachments,
    setPresetSlotStates,
  });

  const composerInputRail = segmentComposerRail(currentModel, resolveStudioComposerInputRail({
    structuredPresetActive, seedanceComposer,
    standardComposerUsesExplicitSlots: standardComposerLayout.usesExplicitSlots,
    maxImageInputs, maxVideoInputs, maxAudioInputs,
    stillVideoReferences: supportsStillVideoReferences(currentModel),
  }));
  const imageGuidance = useStudioImageGuidance({
    ...editorModelSelection(enabledModels, (key) => selectModel(key), optionValues, setModelKey, setOptionValues),
    orderedInputs: orderedImageInputs,
    attachments,
    model: currentModel,
    output: requestOptions.output_format, options: requestOptions, sourceIsVideo: sourceAssetIsVideo,
    enabled: composerInputRail === "multi-image",
    appliedSource: standardComposerValue(seedanceComposer, imageGuidanceTargetId),
    restoringAttachments: Boolean(pendingFileError),
    setAppliedSource: setImageGuidanceTargetId,
    prompt,
    setPrompt,
    retainAttachments,
    promoteOriginal,
    replaceReference: editorReferenceReplacement(attachments, setAttachments, clearSourceAsset),
  });
  function clearStagedMedia() {
    setDraftAttachments([]);
    setSeedanceAttachments([]);
    clearSourceAsset();
  }
  function clearComposer() {
    clearNb3ModeOptions();
    clearStagedMedia();
    clearPresetSlotStateValues();
    setPresetInputValues({});
    setPrompt("");
    setSelectedPresetId("");
    setSelectedPromptIds([]);
    setOptionValues(buildNormalizedStudioOptions(currentModel, {}, null));
    setOutputCount(1);
    setValidation(null);
    setFormMessage(null);
    setEnhanceDialogOpen(false);
    setEnhancePreview(null);
    setEnhanceError(null);
    setOpenPicker(null);
  }
  const { selectModel, selectNb3Mode, clearNb3ModeOptions } = useStudioComposerModelSelection({
    models: enabledModels, modelKey, optionValues, attachments, sourceAsset: currentSourceAsset,
    setModelKey, setOptionValues, setValidation, setFormMessage, setOpenPicker,
  });
  const layerComposerAction = studioLayerComposerAction({ models: enabledModels,
    draft: { ...composerState.values, attachments: ownedAttachments }, sourceAssetId, clearComposer,
    setModelKey, setOptionValues, setAttachments: setDraftAttachments, setFormMessage, setPrompt, setAppliedSource: setImageGuidanceTargetId });

  function applyPresetSelection(
    value: string,
    options: {
      preferredModelKey?: string | null;
      presetOverride?: MediaPreset | null;
    } = {},
  ) {
    setValidation(null);
    setFormMessage(null);

    if (!value) {
      setSelectedPresetId("");
      setPresetInputValues({});
      clearPresetSlotStateValues();
      return;
    }

    const targetPreset =
      options.presetOverride &&
      (options.presetOverride.preset_id === value ||
        options.presetOverride.key === value)
        ? options.presetOverride
        : (presets.find(
            (preset) => preset.preset_id === value || preset.key === value,
          ) ?? null);
    if (!targetPreset) {
      return;
    }
    if (targetPreset.input_schema_json) setPresetDetail(targetPreset);

    const nextModelKey =
      resolveStudioPresetTargetModel(
        targetPreset,
        options.preferredModelKey ?? modelKey,
        lastStructuredPresetModelKey,
        models,
      ) ?? modelKey;
    if (nextModelKey !== modelKey) {
      setModelKey(nextModelKey);
    }

    const structuredPreset = isStructuredMediaPreset(targetPreset);

    setSelectedPresetId(targetPreset.preset_id ?? targetPreset.key);
    setPresetInputValues(
      Object.fromEntries(
        normalizeStructuredPresetTextFields(targetPreset).map((field) => [
          field.key,
          field.defaultValue,
        ]),
      ),
    );
    clearPresetSlotStateValues();

    if (structuredPreset) {
      clearStagedMedia();
    } else if (targetPreset.prompt_template?.trim()) {
      setPrompt(targetPreset.prompt_template);
    }

    setOptionValues(
      buildNormalizedStudioOptions(
        models.find((model) => model.key === nextModelKey) ?? null,
        {},
        targetPreset.default_options_json,
      ),
    );
  }

  function togglePrompt(promptId: string) {
    setSelectedPromptIds((current) =>
      current.includes(promptId)
        ? current.filter((value) => value !== promptId)
        : [...current, promptId],
    );
  }

  const {
    requestEnhancementPreview,
    openEnhanceDialog,
    requestValidation,
    submitMedia,
  } = useStudioComposerSubmit({
    autoValidateTimerRef,
    validationRequestIdRef,
    currentModelEnabled,
    currentModel,
    currentPreset,
    currentPresetCompatibleWithModel,
    selectedPresetId,
    modelKey,
    requestOptions,
    prompt,
    structuredPresetActive,
    structuredPresetPromptPreview,
    outputCount,
    selectedPromptIds,
    seedanceComposer,
    effectiveSeedanceMode,
    multiShotsEnabled,
    multiShotScript,
    multiShotScriptError,
    presetRequirementError,
    missingRequiredInputError,
    projectId,
    presetInputValues,
    structuredPresetImageSlots,
    presetSlotStates,
    currentImageMaxBytes,
    sourceAssetId: activeSourceAssetId,
    attachments,
    imageGuidance: imageGuidance.guidance,
    imageGuidanceBlocked: imageGuidance.blocked,
    enhanceSupportsImage,
    enhanceSupportsText,
    enhanceEnabledForModel,
    enhanceHasSavedSystemPrompt,
    enhanceConfiguredForModel,
    enhancementPreviewVisual,
    validationReady,
    maxConcurrentJobs,
    localBatches,
    setValidation,
    setFormMessage,
    setBusyState,
    setEnhanceDialogOpen,
    setEnhancePreview,
    setEnhanceError,
    setEnhanceBusy,
    setOptimisticBatches,
    setLocalJobs,
    upsertBatch,
    setMobileComposerCollapsed,
    showActivity,
    showFloatingComposerBanner,
    refreshCreditBalance,
    pollJob,
    pollBatch,
  });

  const presetInputSignature = JSON.stringify(presetInputValues);
  const presetSlotSignature = JSON.stringify(
    Object.fromEntries(
      Object.entries(presetSlotStates).map(([key, value]) => [
        key,
        value.assetId ?? value.referenceId ?? value.file?.name ?? "",
      ]),
    ),
  );
  const validationEffectState = useRef({
    requestValidation,
    setValidation,
  });
  useEffect(() => {
    validationEffectState.current = {
      requestValidation,
      setValidation,
    };
  }, [requestValidation, setValidation]);

  useEffect(() => {
    // Keep the existing input-only debounce triggers. Busy state and callback
    // identities must not restart validation after each validation response.
    const current = validationEffectState.current;
    validationRequestIdRef.current += 1;
    current.setValidation(null);
    if (autoValidateTimerRef.current)
      window.clearTimeout(autoValidateTimerRef.current);
    autoValidateTimerRef.current = window.setTimeout(() => {
      current
        .requestValidation({ silent: true })
        .catch(() => current.setValidation(null));
    }, 180);
    return () => {
      if (autoValidateTimerRef.current)
        window.clearTimeout(autoValidateTimerRef.current);
    };
  }, [
    modelKey,
    prompt,
    outputCount,
    optionSignature,
    selectedPresetId,
    selectedPromptSignature,
    activeSourceAssetId,
    attachmentSignature,
    imageGuidance.guidance?.revision,
    imageGuidance.blocked,
    structuredPresetActive,
    structuredPresetPromptPreview,
    presetInputSignature,
    presetSlotSignature,
  ]);

  return {
    refs: {
      promptInputRef,
    },
    state: {
      modelKey,
      selectedPresetId,
      selectedPromptIds,
      prompt,
      presetInputValues,
      presetSlotStates,
      optionValues,
      enhanceDialogOpen,
      enhanceBusy,
      enhancePreview,
      enhanceError,
      attachments,
      isDragActive,
      validation,
      busyState,
      floatingComposerStatus: draftReferenceStatus ?? floatingComposerStatus,
      draftReferenceStatus,
      mobileComposerCollapsed,
      outputCount,
      openPicker,
    },
    derived: {
      presetDetailPending,
      currentModel,
      currentPreset,
      currentSourceAsset,
      seedanceComposer,
      effectiveSeedanceMode,
      enhanceEnabledForModel,
      enhanceHasSavedSystemPrompt,
      enhanceConfiguredForModel,
      enhanceSetupHref,
      enhanceProviderLabel,
      enhanceProviderModelId,
      enhanceModeLabel,
      enhanceReadinessLabel,
      enhanceHelperText,
      enhanceImageAnalysisText,
      enhanceImageAnalysisStatus,
      structuredPresetTextFields,
      structuredPresetImageSlots,
      structuredPresetActive,
      canOpenReferenceLibrary,
      inputPattern,
      standardComposerLayout,
      explicitVideoImageSlots,
      explicitMotionControlSlots,
      visibleExplicitVideoImageSlots,
      orderedImageInputs,
      composerInputRail,
      imageGuidance,
      multiShotsEnabled,
      multiShotScript,
      multiShotScriptError,
      selectedPromptList,
      availableStudioPresets,
      modelPresets,
      structuredPresetPromptPreview,
      presetRequirementError,
      missingRequiredInputError,
      enhancementPreviewVisual,
      compactOptionEntries,
      requestOptions,
      pricingOptions,
      estimatedCredits,
      estimatedCostUsd,
      generatePriceLabel,
      usageBasedPricing: studioUsageBasedPricing(pricingSnapshot, modelKey),
      pricingHelperText,
      formattedRemainingCredits,
      generateButtonLabel,
      modelMaxOutputs,
      validationReady,
      canSubmit,
      composerStatusMessage,
      imageSlotLabels,
      imageLimitLabel,
      canAddMoreImages,
      canAddMoreVideos,
      canAddMoreAudios,
      modelHasFirstLastFrameInputs,
      modelHasMotionControlInputs,
      seedanceFirstFrameAttachment,
      seedanceLastFrameAttachment,
      seedanceReferenceImages,
      seedanceReferenceVideos,
      seedanceReferenceAudios,
      seedanceReferenceGuideTokens,
      seedanceReferenceGuideText,
      canUseSourceAsset,
      maxImageInputs,
      maxVideoInputs,
      maxAudioInputs,
      stagedImageCount,
      stagedVideoCount,
      stagedAudioCount,
    },
    actions: {
      layerComposerAction,
      setModelKey: selectModel,
      selectNb3Mode,
      setSelectedPresetId,
      setSelectedPromptIds,
      setPrompt,
      setPresetInputValues,
      setPresetSlotStates,
      setOptionValues,
      setEnhanceDialogOpen,
      setEnhancePreview,
      setEnhanceError,
      setAttachments,
      setIsDragActive,
      setValidation,
      setBusyState,
      setMobileComposerCollapsed,
      setOutputCount,
      setOpenPicker,
      stageSourceAsset,
      clearSourceAsset,
      updateOption,
      addFiles,
      addRestoredFiles,
      addGalleryAssetAsAttachment,
      addReferenceMediaAsAttachment,
      assignPresetSlotFile,
      assignPresetSlotAsset,
      assignPresetSlotReference,
      clearPresetSlot,
      insertPromptSnippet,
      removeAttachment,
      clearComposer,
      applyPresetSelection,
      togglePrompt,
      requestEnhancementPreview,
      openEnhanceDialog,
      showFloatingComposerBanner,
      requestValidation,
      submitMedia,
      pickerWidth,
      buildChoiceList,
      displayChoiceLabel,
      parseOptionChoice,
      serializeOptionChoice,
    },
  };
}
