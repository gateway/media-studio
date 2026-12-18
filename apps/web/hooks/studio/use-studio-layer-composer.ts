import type { EditorGuidancePolicy } from "./use-studio-layer-guidance";
import { studioEditorPolicy, editorModelChoices } from "@/lib/studio-editor-policy";
import type { useStudioComposerState } from "./use-studio-composer-state";
import { buildStagedAttachments } from "@/lib/studio-attachment-staging";
import { buildNormalizedStudioOptions } from "@/lib/media-studio-helpers";
import type {
  AttachmentRecord,
  ComposerStatusMessage,
} from "@/lib/media-studio-contract";
import type { MediaModelSummary, MediaReference } from "@/lib/types";

export type StudioLayerComposerAction = {
  replacesDraft: boolean;
  unavailableReason: string | null;
  guidancePolicy?: EditorGuidancePolicy;
  models?: MediaModelSummary[];
  modelKey?: string;
  modelLabel?: string;
  forModel?: (key: string) => Pick<StudioLayerComposerAction, "unavailableReason" | "replacesDraft">;
  onStage: (reference: MediaReference, guidance?: boolean, prompt?: string, modelKey?: string) => void;
};
type Draft = ReturnType<typeof useStudioComposerState>["values"];

/** This intake deliberately starts an Image draft; it never submits a render. */
export function studioLayerComposerAction({
  models,
  draft,
  sourceAssetId,
  clearComposer,
  setModelKey,
  setOptionValues,
  setAttachments,
  setFormMessage,
  setPrompt = () => {},
  setAppliedSource = () => {},
}: {
  models: MediaModelSummary[];
  draft: Draft;
  sourceAssetId: string | number | null;
  clearComposer: () => void;
  setModelKey: (key: string) => void;
  setOptionValues: (options: Record<string, unknown>) => void;
  setAttachments: (attachments: AttachmentRecord[]) => void;
  setFormMessage: (message: ComposerStatusMessage) => void;
  setPrompt?: (prompt: string) => void;
  setAppliedSource?: (source: string | null) => void;
}): StudioLayerComposerAction {
  const choices = editorModelChoices(models);
  const model = defaultComposerModel(choices);
  const currentModel = models.find((entry) => entry.key === draft.modelKey) ?? null;
  function forModel(key: string) {
    return { unavailableReason: modelAvailability(choices, key, draft.busyState),
      replacesDraft: hasComposerDraft(draft, sourceAssetId, currentModel, key) };
  }
  return {
    ...forModel(model?.key ?? ""),
    forModel,
    ...composerModelInfo(model),
    models: choices,
    onStage(reference, guidance, prompt, modelKey) {
      const target = stageModel(choices, modelKey ?? model?.key ?? "", draft.busyState);
      const attachments = layoutAttachment(reference);
      clearComposer();
      setModelKey(target.key);
      setOptionValues(
        buildNormalizedStudioOptions(
          target,
          { output_format: "png", background: "auto", aspect_ratio: "auto" },
          null,
        ),
      );
      setAttachments(attachments);
      setPrompt(prompt ?? "");
      setAppliedSource(guidance ? `attachment:${attachments[0].id}` : null);
      setFormMessage({
        tone: "healthy",
        text: "Layout ready as image 1. Add instructions and choose Generate when ready. A new image may change details.",
      });
    },
  };
}

function hasComposerDraft(
  draft: Draft,
  sourceAssetId: string | number | null,
  currentModel: MediaModelSummary | null,
  targetKey: string,
) {
  return [
    draft.prompt.trim(),
    draft.selectedPresetId,
    draft.selectedPromptIds.length,
    sourceAssetId != null,
    draft.attachments.length,
    draft.modelKey !== targetKey,
    Object.keys(draft.presetSlotStates).length,
    Object.keys(draft.presetInputValues).length,
    JSON.stringify(draft.optionValues) !==
      JSON.stringify(buildNormalizedStudioOptions(currentModel, {}, null)),
  ].some(Boolean);
}

function layoutAttachment(reference: MediaReference) {
  return buildStagedAttachments([{ file: null, kind: "images", referenceId: reference.reference_id, referenceRecord: reference,
    previewUrl: reference.thumb_url ?? reference.stored_url ?? null, width: reference.width, height: reference.height }]);
}

function modelAvailability(models: MediaModelSummary[], key: string, busyState: Draft["busyState"]) {
  if (busyState === "submit") return "Wait for the current request to finish before opening this layout in Composer.";
  return models.some((model) => model.key === key) ? null : "Choose an enabled image model before using this layout in Composer.";
}
function stageModel(models: MediaModelSummary[], key: string, busyState: Draft["busyState"]) {
  const reason = modelAvailability(models, key, busyState);
  if (reason) throw new Error(reason);
  return models.find((model) => model.key === key)!;
}

function defaultComposerModel(models: MediaModelSummary[]) {
  return models.find((entry) => entry.key === "nano-banana-3") ?? models[0];
}
function composerModelInfo(model: MediaModelSummary | undefined) {
  return { modelKey: model?.key, modelLabel: model?.label, guidancePolicy: model ? studioEditorPolicy(model, "png") : undefined };
}
