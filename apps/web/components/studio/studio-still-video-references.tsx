"use client";

import { useState } from "react";
import type { StudioComposerController } from "@/hooks/studio/use-studio-composer";
import type { useStudioReferenceLibrary } from "@/hooks/studio/use-studio-reference-library";
import type { useStudioSourceAsset } from "@/hooks/studio/use-studio-source-asset";
import type { DragEvent } from "react";
import { Button } from "@/components/ui/button";
import type { StudioReferenceGroup } from "@/components/studio/studio-reference-manager";
import type { StudioAttachmentReplacement } from "@/hooks/studio/use-studio-attachments";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset } from "@/lib/types";
import { buildAssetReferencePreview, buildAttachmentPreview } from "@/lib/studio-reference-previews";
import { requireYouTubeUrl } from "@/lib/studio-still-references";

function YouTubeLinkInput({ onAdd }: { onAdd: (url: string) => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  return <div className="flex flex-wrap items-center gap-2">
    <label className="studio-composer-option-input">
      <span>YouTube link</span>
      <input type="url" aria-label="YouTube link" value={url}
        className="min-w-0 w-full bg-transparent" placeholder="Paste a public video link"
        onChange={(event) => { setUrl(event.target.value); setError(""); }} />
    </label>
    <Button type="button" appearance="admin" variant="ghost" disabled={!url.trim()} onClick={() => {
      try { onAdd(requireYouTubeUrl(url)); setUrl(""); } catch (reason) { setError((reason as Error).message); }
    }}>Add link</Button>
    {error ? <span role="alert">{error}</span> : null}
  </div>;
}

export function stillVideoReferenceGroup({ attachments, sourceAsset, onAddLink, onRemove,
  onAddFiles, onDrop, onOpenLibrary, onClearSource, sourceReplacement }: {
  attachments: AttachmentRecord[]; sourceAsset: MediaAsset | null;
  onAddLink: (url: string) => void; onRemove: (id: string) => void;
  sourceReplacement?: StudioAttachmentReplacement;
  onAddFiles: (files: FileList | null, input: HTMLInputElement, replacement?: StudioAttachmentReplacement) => void; onDrop: (event: DragEvent<HTMLElement>) => void;
  onOpenLibrary: (trigger: HTMLElement | null, replacement?: StudioAttachmentReplacement) => void;
  onClearSource: () => void;
}): StudioReferenceGroup {
  const videos = attachments.filter(({ kind }) => kind === "videos");
  const sourceVideo = sourceAsset?.generation_kind === "video" ? sourceAsset : null;
  const slots: StudioReferenceGroup["slots"] = videos.map((video) => ({
    key: video.id, testId: `studio-video-reference-${video.id}`,
    preview: video.remoteUrl
      ? { key: video.id, label: `YouTube reference: ${video.remoteUrl}`, kind: "videos", url: "" }
      : buildAttachmentPreview(video, "Video reference") ?? { key: video.id, label: "Video reference", kind: "videos", url: "" },
    visualUrl: video.remoteUrl ? null : video.previewUrl,
    onRemove: () => onRemove(video.id),
    onReplace: (files, input) => onAddFiles(files, input, { replaceAttachmentId: video.id }),
    onOpenReplacementLibrary: (trigger) => onOpenLibrary(trigger, { replaceAttachmentId: video.id }),
  }));
  if (sourceVideo) slots.unshift({
    key: String(sourceVideo.asset_id), testId: "studio-source-video-reference",
    preview: buildAssetReferencePreview(sourceVideo, "Video reference") ?? {
      key: String(sourceVideo.asset_id), label: "Video reference", kind: "videos", url: "",
    }, visualUrl: null,
    onRemove: onClearSource, onReplace: (files, input) => onAddFiles(files, input, sourceReplacement),
    onOpenReplacementLibrary: (trigger) => onOpenLibrary(trigger, sourceReplacement),
  });
  return { kind: "videos", limit: 1, slots, uploadTestId: "studio-video-reference-input",
    extraControls: <YouTubeLinkInput onAdd={onAddLink} />,
    onAdd: onAddFiles, onDrop, onOpenLibrary: (trigger) => onOpenLibrary(trigger) };
}

export type ComposerStillVideoActions = {
  onOpenLibrary: ReturnType<typeof useStudioReferenceLibrary>["openComposerReferenceLibrary"];
  prepareSourceReplacement: ReturnType<typeof useStudioSourceAsset>["prepareSourceReplacement"];
  onReportError: (error: unknown) => void;
  onResetFileInput: (input: HTMLInputElement | null) => void;
};

function stageStillVideoLink(composer: StudioComposerController, url: string) {
  const { currentSourceAsset } = composer.derived;
  if (currentSourceAsset?.generation_kind === "video") return;
  composer.actions.setAttachments((current) => current.some(({ kind }) => kind === "videos") ? current : [
    ...current, { id: crypto.randomUUID(), kind: "videos", file: null, previewUrl: null, remoteUrl: url },
  ]);
}

export function composerStillVideoReferenceGroup(composer: StudioComposerController, actions: ComposerStillVideoActions) {
  const { currentSourceAsset } = composer.derived;
  const { addFiles, removeAttachment, clearSourceAsset } = composer.actions;
  const sourceReplacement = currentSourceAsset?.generation_kind === "video" ? {
    claimSourceAsset: actions.prepareSourceReplacement(currentSourceAsset.asset_id, clearSourceAsset),
  } : undefined;
  return stillVideoReferenceGroup({
    attachments: composer.state.attachments, sourceAsset: currentSourceAsset,
    onAddLink: (url) => stageStillVideoLink(composer, url),
    onRemove: removeAttachment, onClearSource: clearSourceAsset, sourceReplacement,
    onAddFiles: (files, input, replacement) => {
      addFiles(files, { allowedKinds: ["videos"], ...replacement }).catch(actions.onReportError);
      actions.onResetFileInput(input);
    },
    onDrop: (event) => {
      event.preventDefault();
      event.stopPropagation();
      addFiles(event.dataTransfer.files, { allowedKinds: ["videos"] }).catch(actions.onReportError);
    },
    onOpenLibrary: (trigger, replacement) => actions.onOpenLibrary("videos", "reference", trigger, replacement),
  });
}
