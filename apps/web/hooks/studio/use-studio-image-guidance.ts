import { useEffect, useRef, useState } from "react";

import type { AttachmentRecord } from "@/lib/media-studio-contract";
import {
  orderedImageInputKey,
  type OrderedImageInput,
} from "@/lib/media-studio-helpers";
import type { MediaModelSummary } from "@/lib/types";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import {
  guidanceSupportsOutput,
  referenceEditorSource,
  type ImageEditorSource,
} from "@/lib/studio-image-guidance";

export function useStudioImageGuidance({
  orderedInputs,
  attachments,
  model,
  output,
  enabled,
  prompt,
  setPrompt,
  retainAttachments,
}: {
  orderedInputs: OrderedImageInput[];
  attachments: AttachmentRecord[];
  model: MediaModelSummary | null;
  output: unknown;
  enabled: boolean;
  prompt: string;
  setPrompt: (prompt: string) => void;
  retainAttachments: (ids: ReadonlySet<string>) => void;
}) {
  const { source, open, close, cancel, stageFiles, stagingFiles } =
    useGuidanceSession({ attachments, prompt, setPrompt, retainAttachments });
  const [guidance, setGuidance] = useAttachedImageGuidance(orderedInputs);
  const target = orderedInputs[0]
    ? referenceEditorSource(orderedInputs[0], attachments)
    : null;
  const capability = model?.studio_image_guidance;
  const canMask = guidanceSupportsOutput(capability?.mask, output);
  const canMarkup = guidanceSupportsOutput(capability?.markup, output);

  return {
    supportsEditor: enabled && [canMask, canMarkup].some(Boolean),
    target,
    guidance,
    excludedFormats: guidance ? capability?.[guidance.mode] : undefined,
    canSubmit: (composerCanSubmit: boolean) => composerCanSubmit && !guidance,
    source,
    initial: guidanceForSource(guidance, source),
    canMask,
    canMarkup,
    open,
    stageFiles,
    stagingFiles,
    editorCanAdd: (available: boolean) => available && !stagingFiles,
    apply: (next: ImageGuidance | null) => {
      setGuidance(next);
      close();
    },
    cancel,
    clear: () => setGuidance(null),
  };
}

function guidanceForSource(
  guidance: ImageGuidance | null,
  source: ImageEditorSource | null,
) {
  return guidance?.sourceId === source?.id ? guidance : null;
}

function useAttachedImageGuidance(orderedInputs: OrderedImageInput[]) {
  const [saved, setSaved] = useState<ImageGuidance | null>(null);
  const attached =
    saved &&
    orderedInputs[0] &&
    orderedImageInputKey(orderedInputs[0], 0) === saved.sourceId;
  useEffect(() => {
    if (!attached) setSaved(null);
  }, [attached]);
  return [attached ? saved : null, setSaved] as const;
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
