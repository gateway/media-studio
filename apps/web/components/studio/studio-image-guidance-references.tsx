"use client";

import { Download, Pencil, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import { StudioReferenceSourceMenu } from "@/components/studio/studio-reference-source-menu";
import { IconButton } from "@/components/ui/icon-button";
import { PillSelect } from "@/components/ui/pill-select";
import { toControlApiDataProxyPath } from "@/lib/media-paths";
import {
  guidanceLabels,
  type ImageEditorSource,
} from "@/lib/studio-image-guidance";
import type { StudioImageGuidanceDraft } from "@/lib/studio-image-guidance-storage";

type GuidanceReference = Pick<ImageEditorSource, "id" | "label" | "thumbnail">;

export type GuidanceReferenceUpload = {
  available: boolean;
  onPickFiles: (files: FileList | null, input: HTMLInputElement) => void;
  onOpenLibrary: (trigger: HTMLButtonElement) => void;
};

function EditorReferenceItem({
  source,
  number,
}: {
  source: GuidanceReference;
  number: number;
}) {
  return (
    <div className="studio-guidance-reference-tile">
      {source.thumbnail && (
        <img src={source.thumbnail} alt="" draggable={false} />
      )}
      <span className="studio-guidance-reference-title" title={source.label}>
        Image {number}
      </span>
    </div>
  );
}

export function StudioImageGuidanceReferences({
  source,
  supporting,
  upload,
}: {
  source: ImageEditorSource;
  supporting: GuidanceReference[];
  upload: GuidanceReferenceUpload;
}) {
  return (
    <div className="studio-guidance-references">
      <section aria-label="Image to edit">
        <h3>Image to edit</h3>
        <EditorReferenceItem source={source} number={1} />
      </section>
      {supporting.length > 0 && (
        <section aria-label="Supporting references">
          <h3>Supporting references</h3>
          {supporting.map((reference, index) => (
            <EditorReferenceItem
              key={reference.id}
              source={reference}
              number={index + 2}
            />
          ))}
        </section>
      )}
      {upload.available && (
        <StudioReferenceSourceMenu
          action="Add"
          actionLabel="Add reference"
          label="Add image reference"
          accept="image/*"
          testId="studio-edit-reference-input"
          onPickFiles={upload.onPickFiles}
          onOpenLibrary={upload.onOpenLibrary}
        />
      )}
    </div>
  );
}

function downloadGuidance(guidance: StudioImageGuidanceDraft, label: string) {
  const path = toControlApiDataProxyPath(guidance.png_path);
  if (!path) return;
  const name = `${label.replace(/\.[^.]+$/, "")}-${guidance.mode}.png`;
  const link = document.createElement("a");
  link.href = `${path}?download=1&filename=${encodeURIComponent(name)}`;
  link.download = name;
  link.click();
}

export function StudioImageGuidanceTools({
  source,
  guidance,
  onEdit,
  onClear,
}: {
  source: ImageEditorSource;
  guidance: StudioImageGuidanceDraft | null;
  onEdit: () => void;
  onClear: () => void;
}) {
  const editButton = useRef<HTMLButtonElement>(null);
  const editLabel = guidance
    ? guidanceLabels[guidance.mode].edit
    : "Edit image";
  return (
    <>
      <IconButton
        ref={editButton}
        icon={Pencil}
        appearance="admin"
        quiet
        size="compact"
        className="studio-guidance-tile-edit studio-slot-utility-button"
        aria-label={editLabel}
        title={editLabel}
        onClick={onEdit}
      />
      {guidance && (
        <AppliedGuidanceMenu
          guidance={guidance}
          label={source.label}
          onClear={() => {
            editButton.current?.focus();
            onClear();
          }}
        />
      )}
    </>
  );
}

function AppliedGuidanceMenu({
  guidance,
  label,
  onClear,
}: {
  guidance: StudioImageGuidanceDraft;
  label: string;
  onClear: () => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const labels = guidanceLabels[guidance.mode];
  const status = labels.status;
  return (
    <PillSelect
      pickerId={`image-guidance-${id}`}
      label={`${status} for image 1`}
      triggerLabel={status}
      menuTitle={status}
      className="studio-guidance-tile-menu"
      triggerClassName="studio-guidance-tile-status"
      viewportOverlay
      viewportMenuMinWidth={220}
      open={open}
      onToggle={() => setOpen((current) => !current)}
      onClose={() => setOpen(false)}
      choices={[
        {
          value: "download",
          label: `Download ${guidance.mode === "mask" ? "mask" : "annotations"} PNG`,
        },
        { value: "clear", label: labels.clear },
      ]}
      choiceIcon={({ value }) => (value === "download" ? Download : X)}
      onSelect={(value) => {
        if (value === "download") downloadGuidance(guidance, label);
        if (value === "clear") onClear();
      }}
    />
  );
}
