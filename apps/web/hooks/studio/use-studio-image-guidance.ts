import { useEffect, useRef, useState } from "react";

import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { OrderedImageInput } from "@/lib/media-studio-helpers";
import type { MediaModelSummary, MediaReference } from "@/lib/types";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import {
  guidanceSupportsOutput,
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
  orderedInputs: OrderedImageInput[];
  attachments: AttachmentRecord[];
  model: MediaModelSummary | null;
  output: unknown;
  enabled: boolean;
  appliedSource: string | null;
  restoringAttachments?: boolean;
  setAppliedSource: (source: string | null) => void;
  prompt: string;
  setPrompt: (prompt: string) => void;
  retainAttachments: (ids: ReadonlySet<string>) => void;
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
  {
    promoteOriginal,
    setAppliedSource,
  }: Pick<GuidanceOptions, "promoteOriginal" | "setAppliedSource">,
) {
  const [clearError, setClearError] = useState("");
  const [clearing, setClearing] = useState(false);

  async function removeAppliedDraft() {
    const applied = draft.draft;
    if (!applied) return;
    await clearStudioImageGuidance(applied.source, applied.revision);
    draft.discard(applied);
  }

  async function apply(next: ImageGuidance | null) {
    if (!source) return;
    if (!next) {
      await removeAppliedDraft();
      close();
      return;
    }
    const { key, imported } = await registeredSource(source);
    const applied = await saveStudioImageGuidance(key, next);
    draft.accept(key, applied);
    setAppliedSource(source.id);
    if (imported && source.original instanceof File)
      promoteOriginal?.(source.original, imported);
    close();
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
    supported,
  );
  const persisted = resolvedAppliedDraft(
    draft,
    appliedKey,
    Boolean(editing),
    options.setAppliedSource,
  );
  return { firstImage, draft, persisted, supported };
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
  const blocked = [
    draft.loading,
    draft.loadError,
    incompatible,
    actions.clearing,
  ].some(Boolean);
  return {
    firstImage,
    guidance,
    supportsEditor: enabled && Object.values(modes).some(Boolean),
    excludedFormats: excludedFormats(model, guidance),
    canSubmit: (composerCanSubmit: boolean) => composerCanSubmit && !blocked,
    blocked,
    incompatible,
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
};

function useGuidanceSession({
  attachments,
  prompt,
  setPrompt,
  retainAttachments,
}: {
  attachments: AttachmentRecord[];
  prompt: string;
  setPrompt: (prompt: string) => void;
  retainAttachments: (ids: ReadonlySet<string>) => void;
}) {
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
  };
}
