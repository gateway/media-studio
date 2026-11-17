"use client";
import { Image as ImageIcon, Pencil, Play, RefreshCcw } from "lucide-react";
import { useId, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";

type StudioInspectorActionsProps = {
  showImageActions: boolean;
  showReviseAction: boolean;
  imageEditorAction?: () => void;
  onAnimate: () => void;
  onUseImage: () => void;
  onRevise: () => void;
};
export function StudioInspectorActions({
  showImageActions,
  showReviseAction,
  imageEditorAction,
  onAnimate,
  onUseImage,
  onRevise,
}: StudioInspectorActionsProps) {
  if (!showImageActions && !showReviseAction) return null;
  return (
    <div className="studio-media-inspector-creative-actions">
      {showImageActions ? (
        <>
          <Button
            appearance="admin"
            size="default"
            variant="subtle"
            data-testid="studio-inspector-animate"
            onClick={onAnimate}
          >
            <Play className="size-4" />
            <span>Animate</span>
          </Button>
          <Button
            appearance="admin"
            size="default"
            variant="subtle"
            data-testid="studio-inspector-use-image"
            onClick={onUseImage}
          >
            <ImageIcon className="size-4" />
            <span>Use image</span>
          </Button>
        </>
      ) : null}
      {imageEditorAction && (
        <Button
          appearance="admin"
          size="default"
          variant="subtle"
          onClick={imageEditorAction}
        >
          <Pencil className="size-4" />
          <span>Edit image</span>
        </Button>
      )}
      {showReviseAction ? (
        <Button
          appearance="admin"
          size="default"
          variant="subtle"
          data-testid="studio-inspector-revise"
          onClick={onRevise}
        >
          <RefreshCcw className="size-4" />
          <span>Create Revision</span>
        </Button>
      ) : null}
    </div>
  );
}

export function StudioImageTargetDialog({
  title,
  description,
  confirmLabel,
  onCancel,
  onConfirm,
  returnFocusFallback,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  returnFocusFallback?: RefObject<HTMLElement | null>;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useDialogFocus(onCancel, false, returnFocusFallback);
  return (
    <div className="admin-theme-root studio-browser-theme overlay-backdrop z-[120] grid place-items-center p-4">
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="overlay-panel w-full max-w-sm space-y-4 p-5 text-[var(--text-primary)] outline-none"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.stopPropagation();
          }
        }}
      >
        <h2 id={titleId} className="text-base font-medium">
          {title}
        </h2>
        <p id={descriptionId} className="text-sm text-[var(--text-muted)]">
          {description}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button appearance="admin" variant="subtle" onClick={onCancel}>
            Cancel
          </Button>
          <Button appearance="admin" variant="primary" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
