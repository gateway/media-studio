"use client";

import { StudioMediaSlotAddTile } from "@/components/studio/studio-media-slot-add-tile";
import {
  StudioMobileInputsGroup,
  StudioMobileInputsSection,
} from "@/components/studio/studio-mobile-inputs-section";
import { StudioStagedMediaTile } from "@/components/studio/studio-staged-media-tile";
import {
  StudioStandardSlotRail,
  type StudioStandardSlotRailProps,
} from "@/components/studio/studio-standard-slot-rail";
import {
  seedanceFrameDragHandlers,
  type StudioFrameInputProps,
} from "@/components/studio/studio-composer-input-types";
import type { StudioComposerInputRail } from "@/lib/studio-model-support";

type StudioMobileInputsContentProps = StudioFrameInputProps & {
  inputRail: StudioComposerInputRail;
  effectiveSeedanceMode: string;
  standardComposerSectionTitle: string;
  standardComposerSummaryLabel: string | null;
  standardSlotRailProps: StudioStandardSlotRailProps;
  mobileAddTilePlusIconClassName: string;
};

export function StudioMobileInputsContent({
  inputRail,
  modelKey,
  effectiveSeedanceMode,
  isDragActive,
  seedanceFirstFrameAttachment,
  seedanceLastFrameAttachment,
  standardComposerSectionTitle,
  standardComposerSummaryLabel,
  standardSlotRailProps,
  mobileAddTilePlusIconClassName,
  buildAttachmentPreview,
  onSetDragActive,
  onSetFormWarning,
  onDropIntoSourceSlot,
  onOpenPreview,
  onRemoveAttachment,
  onAddFiles,
  onResetFileInput,
}: StudioMobileInputsContentProps) {
  if (inputRail === "seedance") {
    return (
      <StudioMobileInputsSection title="Inputs">
        <div className="grid gap-3">
          <StudioMobileInputsGroup
            label="Frames"
            summary={
              effectiveSeedanceMode === "first_last_frames"
                ? `${seedanceFirstFrameAttachment ? 1 : 0}/${seedanceLastFrameAttachment ? 2 : 1}`
                : seedanceFirstFrameAttachment
                  ? "1/1"
                  : "0/1"
            }
          >
            <div className="studio-media-slot-grid">
              {[
                {
                  label: "Start frame",
                  role: "first_frame" as const,
                  attachment: seedanceFirstFrameAttachment,
                },
                ...(effectiveSeedanceMode === "first_last_frames"
                  ? [
                      {
                        label: "End frame",
                        role: "last_frame" as const,
                        attachment: seedanceLastFrameAttachment,
                      },
                    ]
                  : []),
              ].map((slot, slotIndex) => {
                const dragHandlers = seedanceFrameDragHandlers(
                  slotIndex,
                  onSetDragActive,
                  onDropIntoSourceSlot,
                );
                const attachmentPreview = slot.attachment
                  ? buildAttachmentPreview(
                      slot.attachment,
                      slot.label,
                      `mobile-seedance-${slot.role}`,
                    )
                  : null;
                return (
                  <div
                    key={`mobile-seedance-${slot.role}`}
                    className="studio-fixed-slot-media"
                  >
                    {slot.attachment && attachmentPreview ? (
                      <div
                        {...dragHandlers}
                        className="h-full w-full"
                      >
                        <StudioStagedMediaTile
                          preview={attachmentPreview}
                          visualUrl={slot.attachment.previewUrl}
                          onOpenPreview={onOpenPreview}
                          onRemove={() =>
                            onRemoveAttachment(slot.attachment?.id ?? "")
                          }
                          className="h-full w-full"
                          testId={`studio-mobile-seedance-slot-${slot.role}`}
                        />
                      </div>
                    ) : (
                      <StudioMediaSlotAddTile
                        accept="image/*"
                        isDragActive={isDragActive}
                        testId={`studio-mobile-seedance-slot-input-${slot.role}`}
                        required={slot.role === "first_frame" && !modelKey?.startsWith("happywan")}
                        wrapperClassName="h-full w-full"
                        tileClassName="studio-fixed-slot-add"
                        plusIconClassName={mobileAddTilePlusIconClassName}
                        {...dragHandlers}
                        onPickFiles={(fileList, input) => {
                          if (
                            slot.role === "last_frame" &&
                            !seedanceFirstFrameAttachment && !modelKey?.startsWith("happywan")
                          ) {
                            onSetFormWarning(
                              "Add a start frame before the end frame.",
                            );
                            onResetFileInput(input);
                            return;
                          }
                          onAddFiles(fileList, {
                            role: slot.role,
                            allowedKinds: ["images"],
                          });
                          onResetFileInput(input);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </StudioMobileInputsGroup>
        </div>
      </StudioMobileInputsSection>
    );
  }

  if (inputRail === "standard") {
    return (
      <StudioMobileInputsSection
        title={standardComposerSectionTitle}
        summary={standardComposerSummaryLabel}
      >
        <div>
          <StudioStandardSlotRail {...standardSlotRailProps} mobile />
        </div>
      </StudioMobileInputsSection>
    );
  }

  return null;
}
