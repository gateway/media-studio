"use client";

import { Check, ChevronDown, Copy, FileText, X } from "lucide-react";
import { useId } from "react";
import { SelectedAssetPromptPanelContent } from "@/components/studio/selected-asset-prompt-panel-content";
import { StudioInspectorActions } from "@/components/studio/studio-inspector-actions";
import { StudioInspectorInfo } from "@/components/studio/studio-inspector-info";
import { StudioInspectorUtilities } from "@/components/studio/studio-inspector-utilities";
import { StudioInspectorMedia } from "@/components/studio/studio-inspector-media";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import type {
  StructuredPresetImageSlot,
  StructuredPresetTextField,
  StudioReferencePreview,
} from "@/lib/media-studio-helpers";
import { mediaDownloadUrl, studioAssetFormat } from "@/lib/studio-media-urls";
import type { MediaAsset } from "@/lib/types";

type StudioAssetInspectorProps = {
  suspended?: boolean;
  selectedAsset: MediaAsset;
  selectedAssetModelLabel?: string | null;
  selectedAssetDisplayVisual: string | null;
  selectedAssetPlaybackVisual: string | null;
  selectedAssetPrompt: string | null;
  selectedAssetStructuredPresetActive: boolean;
  selectedAssetPresetLabel: string | null;
  selectedAssetPresetLoadKey: string | null;
  selectedAssetPresetDescription: string | null;
  selectedAssetPresetSlots: StructuredPresetImageSlot[];
  selectedAssetPresetSlotValues: Record<string, unknown>;
  selectedAssetPresetFields: StructuredPresetTextField[];
  selectedAssetPresetInputValues: Record<string, string>;
  selectedAssetProjectLabel: string | null;
  selectedAssetReferencePreviews: StudioReferencePreview[];
  favoriteAssetIdBusy: string | number | null;
  copyPromptStatus: "idle" | "copied" | "error";
  mobileInspectorPromptOpen: boolean;
  downloadActionLabel: string;
  showReviseAction: boolean;
  onClose: () => void;
  onOpenLightbox: () => void;
  onCopyPrompt: () => void;
  onToggleFavorite: (asset: MediaAsset | null) => void;
  onUsePreset: (presetIdOrKey: string) => void;
  onOpenProject: (projectId: string | null) => void;
  onOpenReference: (reference: StudioReferencePreview | null) => void;
  onMobileInspectorPromptOpenChange: (open: boolean) => void;
  onDownload: () => void;
  onDismiss: () => void;
  imageEditorAction?: { disabled: boolean; onClick: () => void };
  onAnimate: () => void;
  onUseImage: () => void;
  onRevise: () => void;
};

export function StudioAssetInspector({
  suspended = false,
  selectedAsset,
  selectedAssetModelLabel,
  selectedAssetDisplayVisual,
  selectedAssetPlaybackVisual,
  selectedAssetPrompt,
  selectedAssetStructuredPresetActive,
  selectedAssetPresetLabel,
  selectedAssetPresetLoadKey,
  selectedAssetPresetDescription,
  selectedAssetPresetSlots,
  selectedAssetPresetSlotValues,
  selectedAssetPresetFields,
  selectedAssetPresetInputValues,
  selectedAssetProjectLabel,
  selectedAssetReferencePreviews,
  favoriteAssetIdBusy,
  copyPromptStatus,
  mobileInspectorPromptOpen,
  downloadActionLabel,
  showReviseAction,
  onClose,
  onOpenLightbox,
  onCopyPrompt,
  onToggleFavorite,
  onUsePreset,
  onOpenProject,
  onOpenReference,
  onMobileInspectorPromptOpenChange,
  onDownload,
  onDismiss,
  imageEditorAction,
  onAnimate,
  onUseImage,
  onRevise,
}: StudioAssetInspectorProps) {
  const panelRef = useDialogFocus(onClose, suspended);
  const titleId = useId();
  const promptId = useId();
  const format = studioAssetFormat(selectedAsset);
  const svg = format === "SVG";
  const kind =
    format ?? selectedAsset.generation_kind ?? selectedAsset.task_mode ?? "Media";
  const title = `${kind.charAt(0).toUpperCase()}${kind.slice(1)} details`;
  return (
    <div className="admin-theme-root studio-browser-theme studio-media-inspector-backdrop">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={!suspended || undefined}
        aria-labelledby={titleId}
        tabIndex={-1}
        inert={suspended || undefined}
        data-testid="studio-inspector"
        className="studio-media-inspector"
      >
        <header className="studio-media-inspector-header">
          <div className="studio-media-inspector-title">
            <h2 id={titleId}>{title}</h2>
            <p>
              {selectedAssetProjectLabel ||
                (selectedAsset.project_id
                  ? String(selectedAsset.project_id)
                  : "Global")}{" "}
              <span>/</span> {kind}
            </p>
          </div>
          <IconButton
            appearance="admin"
            size="touch"
            icon={X}
            quiet
            title="Close media details"
            aria-label="Close media details"
            onClick={onClose}
            className="studio-media-inspector-close"
          />
        </header>
        <div className="studio-media-inspector-media-column">
          <StudioInspectorMedia
            asset={selectedAsset}
            displayVisual={selectedAssetDisplayVisual}
            playbackVisual={selectedAssetPlaybackVisual}
            onOpenLightbox={onOpenLightbox}
          />
          <div className="studio-media-inspector-action-bar">
            <div className="studio-media-inspector-media-actions">
              <StudioInspectorActions
                showImageActions={selectedAsset.generation_kind === "image" && !svg}
                showReviseAction={showReviseAction && !svg}
                imageEditorAction={imageEditorAction}
                onAnimate={onAnimate}
                onUseImage={onUseImage}
                onRevise={onRevise}
              />
            </div>
            <StudioInspectorUtilities
              selectedAsset={selectedAsset}
              favoriteAssetIdBusy={favoriteAssetIdBusy}
              onToggleFavorite={onToggleFavorite}
              canDownload={Boolean(mediaDownloadUrl(selectedAsset))}
              downloadActionLabel={svg ? "Download SVG" : downloadActionLabel}
              onDownload={onDownload}
              onDismiss={onDismiss}
            />
          </div>
        </div>
        <div className="studio-media-inspector-details">
          <StudioInspectorInfo
            selectedAsset={selectedAsset}
            modelLabel={selectedAssetModelLabel}
            projectLabel={selectedAssetProjectLabel}
            onOpenProject={onOpenProject}
            presetLabel={selectedAssetPresetLabel}
            presetLoadKey={selectedAssetPresetLoadKey}
            onUsePreset={onUsePreset}
            referencePreviews={selectedAssetReferencePreviews}
            onOpenReference={onOpenReference}
          >
            <section className="studio-media-inspector-prompt">
              <div className="studio-media-inspector-section-heading">
                <h3>
                  <FileText aria-hidden="true" className="size-4" />
                  {selectedAssetStructuredPresetActive
                    ? "Preset Details"
                    : "Prompt"}
                </h3>
                <div className="flex items-center gap-1">
                  {!selectedAssetStructuredPresetActive ? (
                    <Button
                      appearance="admin"
                      variant="ghost"
                      size="inline"
                      aria-label={
                        copyPromptStatus === "copied"
                          ? "Copied"
                          : copyPromptStatus === "error"
                            ? "Copy failed"
                            : "Copy"
                      }
                      onClick={onCopyPrompt}
                    >
                      {copyPromptStatus === "copied" ? (
                        <Check className="size-4" />
                      ) : (
                        <Copy className="size-4" />
                      )}
                      <span role="status">
                        {copyPromptStatus === "copied"
                          ? "Copied"
                          : copyPromptStatus === "error"
                            ? "Copy failed"
                            : "Copy"}
                      </span>
                    </Button>
                  ) : null}
                  <IconButton
                    appearance="admin"
                    size="touch"
                    icon={ChevronDown}
                    quiet
                    title={
                      mobileInspectorPromptOpen
                        ? "Collapse prompt"
                        : "Expand prompt"
                    }
                    aria-label={
                      mobileInspectorPromptOpen
                        ? "Collapse prompt"
                        : "Expand prompt"
                    }
                    aria-expanded={mobileInspectorPromptOpen}
                    aria-controls={promptId}
                    onClick={() =>
                      onMobileInspectorPromptOpenChange(
                        !mobileInspectorPromptOpen,
                      )
                    }
                    className="studio-media-inspector-disclosure"
                  />
                </div>
              </div>
              <div
                id={promptId}
                data-open={mobileInspectorPromptOpen}
                className="studio-media-inspector-prompt-content"
              >
                <SelectedAssetPromptPanelContent
                  structuredPresetActive={selectedAssetStructuredPresetActive}
                  presetLabel={selectedAssetPresetLabel || "Preset"}
                  presetDescription={selectedAssetPresetDescription}
                  presetSlots={selectedAssetPresetSlots}
                  presetSlotValues={selectedAssetPresetSlotValues}
                  presetFields={selectedAssetPresetFields}
                  presetInputValues={selectedAssetPresetInputValues}
                  prompt={selectedAssetPrompt}
                  promptContainerClassName="studio-media-inspector-prompt-text"
                />
              </div>
            </section>
          </StudioInspectorInfo>
        </div>
      </div>
    </div>
  );
}
