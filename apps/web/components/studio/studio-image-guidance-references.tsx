"use client";

import { Download, Ellipsis, Pencil, Trash2, X } from "lucide-react";
import type { DragEvent, MouseEvent, ReactNode } from "react";

import { StudioReferenceSourceMenu } from "@/components/studio/studio-reference-source-menu";
import { IconButton } from "@/components/ui/icon-button";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import {
  guidanceLabels,
  type ImageEditorSource,
} from "@/lib/studio-image-guidance";

export type GuidanceReference = {
  id: string;
  label: string;
  thumbnail: string | null;
  onRemove?: () => void;
  onPreview?: () => void;
  onDrop?: (event: DragEvent<HTMLElement>) => void;
  replacement?: ReactNode;
};

export type ReferenceTileActions = Pick<
  GuidanceReference,
  "onRemove" | "replacement" | "onPreview" | "onDrop"
>;

function referenceTileDropProps(onDrop: GuidanceReference["onDrop"]) {
  if (!onDrop) return {};
  return {
    onDragOver: (event: DragEvent<HTMLElement>) => event.preventDefault(),
    onDrop,
  };
}

export type GuidanceReferenceUpload = {
  available: boolean;
  onDrop?: GuidanceReference["onDrop"];
  onPickFiles: (files: FileList | null, input: HTMLInputElement) => void;
  onOpenLibrary: (trigger: HTMLButtonElement) => void;
};

function downloadGuidance(guidance: ImageGuidance, label: string) {
  const url = URL.createObjectURL(guidance.png);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${label.replace(/\.[^.]+$/, "")}-${guidance.mode}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

function ReferenceThumbnail({
  source,
  number,
}: {
  source: GuidanceReference;
  number: number;
}) {
  if (!source.thumbnail) return <span aria-hidden="true" />;
  // The library thumbnails have already been sized for the reference rail.
  const thumbnail = <img src={source.thumbnail} alt="" draggable={false} />;
  if (!source.onPreview) return thumbnail;
  return (
    <button
      type="button"
      aria-label={`Preview image ${number}`}
      className="studio-guidance-reference-preview"
      onClick={source.onPreview}
    >
      {thumbnail}
    </button>
  );
}

function closeReferenceMenu(event: MouseEvent<HTMLButtonElement>) {
  event.currentTarget.closest("details")?.removeAttribute("open");
}

function GuidanceTileActions({
  guidance,
  source,
  onClear,
  onEdit,
}: {
  guidance: ImageGuidance;
  source: GuidanceReference;
  onClear: () => void;
  onEdit: () => void;
}) {
  const labels = guidanceLabels[guidance.mode];
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          closeReferenceMenu(event);
          onEdit();
        }}
      >
        <Pencil />
        {labels.edit}
      </button>
      <button
        type="button"
        onClick={(event) => {
          closeReferenceMenu(event);
          downloadGuidance(guidance, source.label);
        }}
      >
        <Download />
        Download {guidance.mode === "mask" ? "mask" : "annotations"} PNG
      </button>
      <button
        type="button"
        onClick={(event) => {
          closeReferenceMenu(event);
          onClear();
        }}
      >
        <X />
        {labels.clear}
      </button>
    </>
  );
}

function GuidanceReferenceTile({
  source,
  number,
  guidance,
  onClear,
  onEdit,
}: {
  source: GuidanceReference;
  number: number;
  guidance?: ImageGuidance | null;
  onClear?: () => void;
  onEdit?: () => void;
}) {
  const editLabel = guidance
    ? guidanceLabels[guidance.mode].edit
    : "Edit image";
  return (
    <div
      className="studio-guidance-reference-tile"
      data-target={number === 1 || undefined}
      {...referenceTileDropProps(source.onDrop)}
    >
      <ReferenceThumbnail source={source} number={number} />
      <div className="studio-guidance-reference-title">
        <span title={source.label}>
          {number} · {source.label}
        </span>
        {guidance && (
          <span className="studio-guidance-reference-badge">
            {guidanceLabels[guidance.mode].status}
          </span>
        )}
      </div>
      {onEdit && (
        <IconButton
          icon={Pencil}
          appearance="admin"
          quiet
          size="compact"
          aria-label={editLabel}
          title={editLabel}
          onClick={onEdit}
        />
      )}
      <ReferenceTileMenu {...{ source, number, guidance, onClear, onEdit }} />
    </div>
  );
}

export function StudioImageGuidanceReferences({
  source,
  supporting,
  guidance,
  upload,
  onClear,
  onEdit,
  targetActions,
}: {
  source: ImageEditorSource;
  supporting: GuidanceReference[];
  guidance?: ImageGuidance | null;
  upload: GuidanceReferenceUpload;
  onClear?: () => void;
  onEdit?: () => void;
  targetActions?: ReferenceTileActions;
}) {
  return (
    <div className="studio-guidance-references">
      <section aria-label="Image to edit">
        <h3>Image to edit</h3>
        <GuidanceReferenceTile
          source={{ ...source, ...targetActions }}
          number={1}
          {...{ guidance, onClear, onEdit }}
        />
      </section>
      {supporting.length > 0 && (
        <section aria-label="Supporting references">
          <h3>Supporting references</h3>
          <div className="studio-guidance-supporting">
            {supporting.map((reference, index) => (
              <GuidanceReferenceTile
                key={reference.id}
                source={reference}
                number={index + 2}
              />
            ))}
          </div>
        </section>
      )}
      {upload.available && (
        <div {...referenceTileDropProps(upload.onDrop)}>
          <StudioReferenceSourceMenu
            action="Add"
            actionLabel="Add reference"
            label="Add image reference"
            accept="image/*"
            testId="studio-edit-reference-input"
            onPickFiles={upload.onPickFiles}
            onOpenLibrary={upload.onOpenLibrary}
          />
        </div>
      )}
    </div>
  );
}

function ReferenceTileMenu({
  source,
  number,
  guidance,
  onClear,
  onEdit,
}: {
  source: GuidanceReference;
  number: number;
  guidance?: ImageGuidance | null;
  onClear?: () => void;
  onEdit?: () => void;
}) {
  if (!source.onRemove) return null;
  return (
    <details className="studio-guidance-reference-menu">
      <summary
        aria-label={`Image ${number} options`}
        title={`Image ${number} options`}
      >
        <Ellipsis />
      </summary>
      <div className="studio-guidance-reference-actions">
        {guidance && onClear && onEdit && (
          <GuidanceTileActions {...{ guidance, source, onClear, onEdit }} />
        )}
        {source.replacement}
        <button
          type="button"
          onClick={(event) => {
            closeReferenceMenu(event);
            source.onRemove?.();
          }}
        >
          <Trash2 />
          Remove image
        </button>
      </div>
    </details>
  );
}
