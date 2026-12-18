import type { AttachmentRecord } from "./media-studio-contract";
import type { ImageEditorSource } from "./studio-image-guidance";
import type { Dispatch, SetStateAction } from "react";
import type { MediaModelSummary } from "./types";
import type { MediaReference } from "./types";
import { buildStagedAttachments } from "./studio-attachment-staging";

/** A reference edit keeps supporting inputs, options and prompt in their current positions. */
export function editedReferenceAttachment(source: ImageEditorSource, reference: MediaReference, attachments: AttachmentRecord[]) {
  const [next] = buildStagedAttachments([{ file: null, kind: "images", referenceId: reference.reference_id, referenceRecord: reference,
    previewUrl: reference.thumb_url ?? reference.stored_url ?? null, width: reference.width, height: reference.height }]);
  if (!source.id.startsWith("asset:")) next.id = source.id.slice("attachment:".length);
  const previous = attachments.find(({ id }) => id === next.id);
  if (previous?.file && previous.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previous.previewUrl);
  return next;
}

export function editorReferenceReplacement(attachments: AttachmentRecord[], setAttachments: Dispatch<SetStateAction<AttachmentRecord[]>>, clearSource: () => void) {
  return (source: ImageEditorSource, reference: MediaReference) => {
    const next = editedReferenceAttachment(source, reference, attachments);
    if (source.id.startsWith("asset:")) {
      clearSource();
      setAttachments((current) => [next, ...current]);
    } else setAttachments((current) => current.map((item) => item.id === next.id ? next : item));
    return `attachment:${next.id}`;
  };
}
export function editorModelSelection(models: MediaModelSummary[], selectModel: (key: string) => void, originalOptions: Record<string, unknown>, setKey: (key: string) => void, setOptions: (options: Record<string, unknown>) => void) {
  return { models, selectModel, originalOptions, restoreModel: (key: string, options: Record<string, unknown>) => { setKey(key); setOptions(options); } };
}
