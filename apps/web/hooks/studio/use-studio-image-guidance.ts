import { modelInputLimit } from "@/lib/studio-model-support";
import { studioEditorPolicy, editorMaskRestriction, editorModelChoices } from "@/lib/studio-editor-policy";
import { useEffect, useRef, useState } from "react";

import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { OrderedImageInput } from "@/lib/media-studio-helpers";
import type { MediaModelSummary, MediaReference } from "@/lib/types";
import { segmentSelectionError } from "@/lib/studio-segment";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import {
  guidanceSupportsOutput,
  maskInputError,
  brushInputError,
  brushSourceError,
  referenceEditorSource,
  type ImageEditorSource,
} from "@/lib/studio-image-guidance";
import {
  clearStudioImageGuidance,
  loadStudioImageGuidance,
  registerGuidanceOriginal,
  saveStudioImageGuidance,
  type StudioImageGuidanceDraft,
} from "@/lib/studio-image-guidance-storage";

type GuidanceOptions = {
  models?: MediaModelSummary[];
  selectModel?: (key: string) => void;
  restoreModel?: (key: string, options: Record<string, unknown>) => void;
  originalOptions?: Record<string, unknown>;
  orderedInputs: OrderedImageInput[];
  attachments: AttachmentRecord[];
  model: MediaModelSummary | null;
  output: unknown;
  options?: Record<string, unknown>;
  sourceIsVideo?: boolean;
  enabled: boolean;
  appliedSource: string | null;
  restoringAttachments?: boolean;
  setAppliedSource: (source: string | null) => void;
  prompt: string;
  setPrompt: (prompt: string) => void;
  retainAttachments: (ids: ReadonlySet<string>) => void;
  replaceReference?: (source: ImageEditorSource, reference: MediaReference) => string;
  promoteOriginal?: (file: File, reference: MediaReference) => void;
};

type LoadedDraft = {
  key: string;
  draft: StudioImageGuidanceDraft | null;
  error?: string;
};

function displayError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Could not save or load image guidance.";
}

function loadableDraftKey(
  key: string | null,
  supported: boolean,
  current: LoadedDraft | null,
) {
  return supported && !current ? key : null;
}

function usePersistedDraft(key: string | null, supported: boolean) {
  const [loaded, setLoaded] = useState<LoadedDraft | null>(null);
  const current = key === loaded?.key ? loaded : null;
  const pendingKey = loadableDraftKey(key, supported, current);
  useEffect(() => {
    if (!pendingKey) return;
    const pending = new AbortController();
    loadStudioImageGuidance(pendingKey, pending.signal)
      .then((draft) => {
        if (!pending.signal.aborted) setLoaded({ key: pendingKey, draft });
      })
      .catch((error: unknown) => {
        if (!pending.signal.aborted) {
          setLoaded({
            key: pendingKey,
            draft: null,
            error: displayError(error),
          });
        }
      });
    return () => pending.abort();
  }, [pendingKey]);
  return {
    draft: current ? current.draft : null,
    loading: Boolean(pendingKey),
    missing: current?.draft === null && !current.error,
    loadError: supported ? current?.error : undefined,
    refresh: () => setLoaded(null),
    accept: (key: string, draft: StudioImageGuidanceDraft | null) =>
      setLoaded({ key, draft }),
    discard: ({ source, revision }: StudioImageGuidanceDraft) =>
      setLoaded((current) =>
        current?.key === source && current.draft?.revision === revision
          ? { key: source, draft: null }
          : current,
      ),
  };
}

function attachedTarget({ orderedInputs, attachments }: GuidanceOptions) {
  const first = orderedInputs[0];
  return first ? referenceEditorSource(first, attachments) : null;
}

function useDraftActions(
  source: ImageEditorSource | null,
  draft: ReturnType<typeof usePersistedDraft>,
  close: () => void,
  options: GuidanceOptions,
) {
  const { promoteOriginal, setAppliedSource, replaceReference } = options;
  const [clearError, setClearError] = useState("");
  const [clearing, setClearing] = useState(false);

  async function removeAppliedDraft() {
    const applied = draft.draft;
    if (!applied) return;
    await clearStudioImageGuidance(applied.source, applied.revision);
    draft.discard(applied);
  }

  async function apply(next: ImageGuidance | null, composition?: File) {
    if (!source) return;
    if (!next && !composition) {
      await removeAppliedDraft();
      close();
      return;
    }
    validateDraft(options, next, source);
    if (composition) await applyComposition(composition, next, source);
    else await applyGuidance(next!, source);
    close();
  }

  async function applyComposition(composition: File, next: ImageGuidance | null, source: ImageEditorSource) {
    if (!replaceReference) throw new Error("Reference replacement is unavailable. Your edit is still here.");
    const imported = await registerGuidanceOriginal(composition);
    const key = `reference:${imported.reference_id}`;
    const applied = next ? await saveStudioImageGuidance(key, next) : null;
    const target = replaceReference(source, imported);
    draft.accept(key, applied); setAppliedSource(next ? target : null);
  }
  async function applyGuidance(next: ImageGuidance, source: ImageEditorSource) {
    const { key, imported } = await registeredSource(source);
    const applied = await saveStudioImageGuidance(key, next);
    draft.accept(key, applied); setAppliedSource(source.id);
    if (imported && source.original instanceof File) promoteOriginal?.(source.original, imported);
  }

  function clear() {
    if (!draft.draft || clearing) return;
    setClearing(true);
    setClearError("");
    removeAppliedDraft()
      .catch((error: unknown) => setClearError(displayError(error)))
      .finally(() => setClearing(false));
  }

  function refresh() {
    setClearError("");
    draft.refresh();
  }

  return { apply, clear, clearing, clearError, refresh };
}

async function registeredSource(source: ImageEditorSource) {
  if (source.draftKey) return { key: source.draftKey, imported: null };
  if (!(source.original instanceof File))
    throw new Error("The original image is unavailable.");
  const imported = await registerGuidanceOriginal(source.original);
  return { key: `reference:${imported.reference_id}`, imported };
}

function supportsDrafts(model: MediaModelSummary | null, enabled: boolean) {
  return enabled && Object.keys(model?.studio_image_guidance ?? {}).length > 0;
}

function guidanceModes(model: MediaModelSummary | null, output: unknown) {
  const capability = model?.studio_image_guidance;
  return {
    canMask: guidanceSupportsOutput(capability?.mask, output),
    canMarkup: guidanceSupportsOutput(capability?.markup, output),
  };
}

function guidanceIncompatible(
  guidance: StudioImageGuidanceDraft | null,
  { canMask, canMarkup }: ReturnType<typeof guidanceModes>,
) {
  return Boolean(guidance && !(guidance.mode === "mask" ? canMask : canMarkup));
}

function appliedImageSource(
  { appliedSource, restoringAttachments, setAppliedSource }: GuidanceOptions,
  firstImage: ImageEditorSource | null,
  editorOpen: boolean,
) {
  if (firstImage?.id === appliedSource) return firstImage.draftKey;
  // A canceled editor session may put image 1 back. Other replacements and
  // removals detach the selection without deleting the saved image draft.
  if (appliedSource && !editorOpen && !restoringAttachments) setAppliedSource(null);
  return null;
}

function excludedFormats(
  model: MediaModelSummary | null,
  guidance: StudioImageGuidanceDraft | null,
) {
  return guidance ? model?.studio_image_guidance?.[guidance.mode] : undefined;
}

function resolvedAppliedDraft(
  { draft, missing }: ReturnType<typeof usePersistedDraft>,
  appliedKey: string | null,
  editing: boolean,
  setAppliedSource: GuidanceOptions["setAppliedSource"],
) {
  if (!editing && missing) setAppliedSource(null);
  return draft?.source === appliedKey ? draft : null;
}

function useSelectedImageDraft(
  options: GuidanceOptions,
  editing: ImageEditorSource | null,
) {
  const firstImage = attachedTarget(options);
  const appliedKey = appliedImageSource(options, firstImage, Boolean(editing));
  const supported = supportsDrafts(options.model, options.enabled);
  const draft = usePersistedDraft(
    editing ? editing.draftKey : appliedKey,
    supported || Boolean(editing),
  );
  const persisted = resolvedAppliedDraft(
    draft,
    appliedKey,
    Boolean(editing),
    options.setAppliedSource,
  );
  return { firstImage, draft, persisted, supported };
}

function selectedMaskInputError(options: GuidanceOptions, guidance: StudioImageGuidanceDraft | null) {
  if (options.model?.key !== "nano-banana-3" || guidance?.mode !== "mask") return null;
  const hasVideo = hasGuidanceVideo(options);
  return maskInputError(options.orderedInputs.length, hasVideo, options.options ?? {});
}

export function useStudioImageGuidance(options: GuidanceOptions) {
  const { model, output, enabled } = options;
  const session = useGuidanceSession(options);
  const { firstImage, draft, persisted, supported } = useSelectedImageDraft(
    options,
    session.source,
  );
  const actions = useDraftActions(
    session.source,
    draft,
    session.close,
    options,
  );
  const guidance = supported ? persisted : null;
  const modes = guidanceModes(model, output);
  const incompatible = guidanceIncompatible(guidance, modes);
  const inputError = selectedGuidanceInputError(options, guidance);
  const blocked = [
    draft.loading,
    draft.loadError,
    incompatible,
    inputError,
    actions.clearing,
  ].some(Boolean);
  return {
    firstImage,
    guidance,
    supportsEditor: enabled,
    policy: guidancePolicy(options),
    modelKey: model?.key ?? "",
    models: editorModelChoices(options.models ?? []),
    onModelChange: options.selectModel,
    excludedFormats: excludedFormats(model, guidance),
    canSubmit: (composerCanSubmit: boolean) => composerCanSubmit && !blocked,
    blocked,
    incompatible,
    inputError,
    paused: Boolean(persisted) && !supported,
    ...session,
    ...draft,
    ...actions,
    open: (...args: Parameters<typeof session.open>) => {
      actions.refresh();
      session.open(...args);
    },
    initial: draft.draft,
    ...modes,
    editorCanAdd: (available: boolean) => available && !session.stagingFiles,
  };
}

type GuidanceSession = {
  source: ImageEditorSource;
  originalPrompt: string;
  attachmentIds: ReadonlySet<string>;
  rollbackSource?: () => void;
  modelKey: string;
  modelOptions: Record<string, unknown>;
};

function useGuidanceSession({
  attachments,
  prompt,
  setPrompt,
  retainAttachments,
  model, originalOptions, restoreModel,
}: Pick<GuidanceOptions, "attachments" | "prompt" | "setPrompt" | "retainAttachments" | "model" | "originalOptions" | "restoreModel">) {
  const [session, setSession] = useState<GuidanceSession | null>(null);
  const active = useRef<GuidanceSession | null>(null);
  const pending = useRef(false);
  const [stagingFiles, setStagingFiles] = useState(false);

  function open(source: ImageEditorSource, rollbackSource?: () => void) {
    const next = {
      source,
      originalPrompt: prompt,
      attachmentIds: new Set(attachments.map(({ id }) => id)),
      rollbackSource,
      modelKey: model?.key ?? "",
      modelOptions: originalOptions ?? {},
    };
    active.current = next;
    setSession(next);
  }

  function close() {
    active.current = null;
    pending.current = false;
    setStagingFiles(false);
    setSession(null);
  }

  function cancel() {
    if (!session) return;
    close();
    setPrompt(session.originalPrompt);
    retainAttachments(session.attachmentIds);
    session.rollbackSource?.();
    restoreModel?.(session.modelKey, session.modelOptions);
  }

  async function stageFiles(
    addFiles: (stageAllowed: () => boolean) => Promise<void>,
  ) {
    const started = active.current;
    if (!started || pending.current) return;
    pending.current = true;
    setStagingFiles(true);
    try {
      await addFiles(() => active.current === started);
    } finally {
      if (active.current === started) {
        pending.current = false;
        setStagingFiles(false);
      }
    }
  }

  return {
    source: session?.source ?? null,
    open,
    close,
    cancel,
    stageFiles,
    stagingFiles,
    referencesChanged: Boolean(session && attachments.some(({ id }) => !session.attachmentIds.has(id))),
  };
}

function validateDraft(options: GuidanceOptions, next: ImageGuidance | null, source: ImageEditorSource) {
  const error = segmentSelectionError(options.model, options.options ?? {}, next);
  if (error) throw new Error(error);
  if (!isBrushDraft(options, next)) return;
  validateBrushDraft(options, next!, source);
}
function isBrushDraft(options: GuidanceOptions, next: ImageGuidance | StudioImageGuidanceDraft | null) {
  return next?.mode === "markup" && options.model?.key === "nano-banana-3";
}
function validateBrushDraft(options: GuidanceOptions, next: ImageGuidance, source: ImageEditorSource) {
  const issue = selectedBrushInputError(options);
  if (issue) throw new Error(issue);
  const target = attachedTarget(options);
  if (next.sourceId !== source.id || target?.id !== source.id) throw new Error("Image 1 changed. Reopen it before applying Brush guidance. Your draft is preserved.");
  if (!guidanceModes(options.model, options.output).canMarkup) throw new Error("Brush guidance is unavailable for this output format.");
}
function selectedGuidanceInputError(options: GuidanceOptions, guidance: StudioImageGuidanceDraft | null) {
  if (isBrushDraft(options, guidance)) return selectedBrushInputError(options);
  return selectedMaskInputError(options, guidance) ?? segmentSelectionError(options.model, options.options ?? {}, guidance);
}
function selectedBrushInputError(options: GuidanceOptions) {
  if (options.model?.key !== "nano-banana-3") return null;
  const inputs = brushInputError(options.orderedInputs.length, hasGuidanceVideo(options), options.options ?? {}, modelInputLimit(options.model, "image_inputs"));
  return inputs ?? brushSourceError(attachedTarget(options), options.output, options.options ?? {});
}
function hasGuidanceVideo(options: GuidanceOptions) {
  return Boolean(options.sourceIsVideo || options.attachments.some(({ kind }) => kind === "videos"));
}
function guidancePolicy(options: GuidanceOptions) {
  const hasVideo = hasGuidanceVideo(options);
  const restriction = editorMaskRestriction(options.model, options.orderedInputs.length, hasVideo, options.options ?? {});
  return { ...studioEditorPolicy(options.model, options.output, restriction), markupRestriction: selectedBrushInputError(options) };
}
