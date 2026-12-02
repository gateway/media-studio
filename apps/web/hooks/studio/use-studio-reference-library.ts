"use client";

import { useCallback, useRef, useState } from "react";

import type { StudioAttachmentReplacement } from "@/hooks/studio/use-studio-attachments";
import type {
  AttachmentRecord,
  ComposerStatusMessage,
} from "@/lib/media-studio-contract";
import type {
  OrderedImageInput,
  PresetSlotState,
  StudioComposerSlot,
  StructuredPresetImageSlot,
  StudioReferencePreview,
} from "@/lib/media-studio-helpers";
import type { MediaReference } from "@/lib/types";
import {
  libraryItemKind,
  type StudioLibraryCapacity,
  type StudioLibraryItem,
} from "@/lib/studio-library-items";
import type { useStudioAttachments } from "@/hooks/studio/use-studio-attachments";

export type ReferenceLibraryTarget = { browseAllKinds?: boolean } & (
  | { type: "browse"; title: string }
  | {
      type: "attachment";
      title: string;
      role?: "first_frame" | "last_frame" | "reference" | null;
      allowedKinds?: AttachmentRecord["kind"][];
      replacement?: StudioAttachmentReplacement;
    }
  | {
      type: "standard-slot";
      title: string;
      slotIndex: number;
      label: string;
      allowedKinds?: AttachmentRecord["kind"][];
    }
  | { type: "preset-slot"; title: string; slotKey: string }
);

const libraryKindByAttachmentKind = {
  images: "image",
  videos: "video",
  audios: "audio",
} as const;

export function studioReferenceLibraryCapacity(state: {
  maxImageInputs: number;
  maxVideoInputs: number;
  maxAudioInputs: number;
  stagedImageCount: number;
  stagedVideoCount: number;
  stagedAudioCount: number;
  seedanceComposer: boolean;
  seedanceReferenceImages: readonly unknown[];
  seedanceReferenceVideos: readonly unknown[];
  seedanceReferenceAudios: readonly unknown[];
}): StudioLibraryCapacity {
  const counts = state.seedanceComposer
    ? [
        state.seedanceReferenceImages.length,
        state.seedanceReferenceVideos.length,
        state.seedanceReferenceAudios.length,
      ]
    : [state.stagedImageCount, state.stagedVideoCount, state.stagedAudioCount];
  return {
    image: Math.max(0, state.maxImageInputs - counts[0]),
    video: Math.max(0, state.maxVideoInputs - counts[1]),
    audio: Math.max(0, state.maxAudioInputs - counts[2]),
  };
}

function recordReferenceUse(referenceId: string) {
  // Usage history is best effort; a failed request must not prevent staging.
  return fetch(`/api/control/reference-media/${referenceId}/use`, {
    method: "POST",
    credentials: "same-origin",
  });
}

function consumeTarget(
  target: ReferenceLibraryTarget | null,
  consumed: ReferenceLibraryTarget | null,
) {
  return target === consumed ? null : target;
}

function seedanceLibraryTarget(
  start: AttachmentRecord | null,
  end: AttachmentRecord | null,
  mode: string,
): ReferenceLibraryTarget {
  if (!start) {
    return {
      type: "attachment",
      title: "Pick a reusable image for the Seedance start frame.",
      role: "first_frame",
      allowedKinds: ["images"],
    };
  }
  if (mode === "first_last_frames" && !end) {
    return {
      type: "attachment",
      title: "Pick a reusable image for the Seedance end frame.",
      role: "last_frame",
      allowedKinds: ["images"],
    };
  }
  return {
    type: "attachment",
    title: "Pick a reusable image for Seedance reference guidance.",
    role: "reference",
    allowedKinds: ["images"],
  };
}

function contextualStandardImageSlot(
  enabled: boolean,
  slots: StudioComposerSlot[],
) {
  if (!enabled) return null;
  return (
    slots.find(({ kind, filled }) => kind === "image" && !filled) ??
    slots.find(({ kind }) => kind === "image")
  );
}

function composerReferenceTitle(role: AttachmentRecord["role"]) {
  if (!role || role === "reference")
    return "Pick a reusable reference from your library.";
  return `Pick a reusable image for the ${role === "first_frame" ? "start" : "end"} frame.`;
}

type AddReferenceMediaOptions = StudioAttachmentReplacement & {
  role?: "first_frame" | "last_frame" | "reference";
  allowedKinds?: AttachmentRecord["kind"][];
  insertImageIndex?: number;
  successMessage?: string;
};

type UseStudioReferenceLibraryOptions = {
  canOpenReferenceLibrary: boolean;
  capacity: StudioLibraryCapacity;
  assignPresetSlotAsset: ReturnType<
    typeof useStudioAttachments
  >["assignPresetSlotAsset"];
  addGalleryAssetAsAttachment: ReturnType<
    typeof useStudioAttachments
  >["addGalleryAssetAsAttachment"];
  structuredPresetActive: boolean;
  structuredPresetImageSlots: StructuredPresetImageSlot[];
  presetSlotStates: Record<string, PresetSlotState>;
  seedanceComposer: boolean;
  seedanceFirstFrameAttachment: AttachmentRecord | null;
  seedanceLastFrameAttachment: AttachmentRecord | null;
  effectiveSeedanceMode: string;
  standardComposerUsesExplicitSlots: boolean;
  standardComposerSlots: StudioComposerSlot[];
  orderedImageInputs: OrderedImageInput[];
  dedicatedImageReferenceRailActive: boolean;
  setOpenPicker: (value: null) => void;
  setFormMessage: (message: ComposerStatusMessage | null) => void;
  assignPresetSlotReference: (
    slotKey: string,
    reference: MediaReference,
  ) => void;
  addReferenceMediaAsAttachment: (
    reference: MediaReference,
    options?: AddReferenceMediaOptions,
  ) => void;
  orderedImageReplacement: (
    slot: OrderedImageInput,
  ) => StudioAttachmentReplacement;
};

export function useStudioReferenceLibrary({
  canOpenReferenceLibrary,
  capacity,
  assignPresetSlotAsset,
  addGalleryAssetAsAttachment,
  structuredPresetActive,
  structuredPresetImageSlots,
  presetSlotStates,
  seedanceComposer,
  seedanceFirstFrameAttachment,
  seedanceLastFrameAttachment,
  effectiveSeedanceMode,
  standardComposerUsesExplicitSlots,
  standardComposerSlots,
  orderedImageInputs,
  dedicatedImageReferenceRailActive,
  setOpenPicker,
  setFormMessage,
  assignPresetSlotReference,
  addReferenceMediaAsAttachment,
  orderedImageReplacement,
}: UseStudioReferenceLibraryOptions) {
  const [selectedReferencePreview, setSelectedReferencePreview] =
    useState<StudioReferencePreview | null>(null);
  const referenceLibraryReturnFocus = useRef<HTMLElement | null>(null);
  const consumedTarget = useRef<ReferenceLibraryTarget | null>(null);
  const [referenceLibraryTarget, setReferenceLibraryTarget] =
    useState<ReferenceLibraryTarget | null>(null);

  const openReferencePreview = useCallback(
    (preview: StudioReferencePreview | null) => {
      if (!preview?.url) {
        return;
      }
      setSelectedReferencePreview(preview);
    },
    [],
  );

  const openReferenceLibrary = useCallback(
    (
      target: ReferenceLibraryTarget,
      returnFocusTo: HTMLElement | null = null,
    ) => {
      referenceLibraryReturnFocus.current = returnFocusTo;
      setOpenPicker(null);
      setReferenceLibraryTarget(target);
    },
    [setOpenPicker],
  );

  function openComposerReferenceLibrary(
    kind: AttachmentRecord["kind"],
    role: AttachmentRecord["role"] = "reference",
    returnFocusTo?: HTMLElement | null,
    replacement?: StudioAttachmentReplacement,
  ) {
    openReferenceLibrary(
      {
        type: "attachment",
        title: replacement
          ? "Choose a replacement from your reference library."
          : composerReferenceTitle(role),
        role,
        allowedKinds: [kind],
        replacement,
      },
      returnFocusTo,
    );
  }

  const openPresetSlotReferenceLibrary = useCallback(
    (slot: StructuredPresetImageSlot, returnFocusTo?: HTMLElement) =>
      openReferenceLibrary(
        {
          type: "preset-slot",
          title: `Pick a reusable image for ${slot.label}.`,
          slotKey: slot.key,
        },
        returnFocusTo,
      ),
    [openReferenceLibrary],
  );

  const openStandardSlotReferenceLibrary = useCallback(
    (slot: StudioComposerSlot, returnFocusTo?: HTMLElement) =>
      openReferenceLibrary(
        {
          type: "standard-slot",
          title:
            slot.role === "end_frame"
              ? "Pick a reusable image for the end frame."
              : slot.role === "start_frame"
                ? "Pick a reusable image for the start frame."
                : "Pick a reusable image for this input.",
          slotIndex: slot.slotIndex,
          label: slot.label,
          allowedKinds: ["images"],
        },
        returnFocusTo,
      ),
    [openReferenceLibrary],
  );

  const openContextualReferenceTarget = useCallback(() => {
    if (!canOpenReferenceLibrary) {
      openReferenceLibrary({
        type: "browse",
        title: "Reference Library",
      });
      return;
    }
    if (structuredPresetActive && structuredPresetImageSlots.length) {
      const targetSlot =
        structuredPresetImageSlots.find((slot) => {
          const slotState = presetSlotStates[slot.key];
          return (
            !slotState?.assetId && !slotState?.referenceId && !slotState?.file
          );
        }) ?? structuredPresetImageSlots[0];
      openPresetSlotReferenceLibrary(targetSlot);
      return;
    }
    if (seedanceComposer) {
      openReferenceLibrary(
        seedanceLibraryTarget(
          seedanceFirstFrameAttachment,
          seedanceLastFrameAttachment,
          effectiveSeedanceMode,
        ),
      );
      return;
    }
    const standardSlot = contextualStandardImageSlot(
      standardComposerUsesExplicitSlots,
      standardComposerSlots,
    );
    if (standardSlot) {
      openStandardSlotReferenceLibrary(standardSlot);
      return;
    }
    openReferenceLibrary({
      type: "attachment",
      title: "Pick a reusable image from your reference library.",
      role: dedicatedImageReferenceRailActive ? "reference" : undefined,
      allowedKinds: ["images"],
    });
  }, [
    canOpenReferenceLibrary,
    dedicatedImageReferenceRailActive,
    effectiveSeedanceMode,
    openPresetSlotReferenceLibrary,
    openReferenceLibrary,
    openStandardSlotReferenceLibrary,
    presetSlotStates,
    seedanceComposer,
    seedanceFirstFrameAttachment,
    seedanceLastFrameAttachment,
    standardComposerSlots,
    standardComposerUsesExplicitSlots,
    structuredPresetActive,
    structuredPresetImageSlots,
  ]);

  const openContextualReferenceLibrary = useCallback(() => {
    openContextualReferenceTarget();
    // Browse every type from the header while retaining the target's attachment rules.
    setReferenceLibraryTarget((target) =>
      target ? { ...target, browseAllKinds: true } : target,
    );
  }, [openContextualReferenceTarget]);

  const { singleSelection, referenceLibraryCapacity, allowedKinds } =
    librarySelectionSettings(referenceLibraryTarget, capacity);
  async function handleReferenceLibraryAdd(items: StudioLibraryItem[]) {
    const target = consumeTarget(
      referenceLibraryTarget,
      consumedTarget.current,
    );
    if (!target || !items.length) return;
    if (target.type === "browse") {
      setFormMessage({
        tone: "warning",
        text: "This model cannot use image references. Switch to a model with image inputs to stage a library image.",
      });
      setReferenceLibraryTarget(null);
      return;
    }
    const selected = eligibleLibrarySelection(
      items,
      allowedKinds,
      referenceLibraryCapacity,
      singleSelection,
    );
    if (!selected.length) return;
    consumedTarget.current = target;
    for (const item of selected) {
      const pending = stageLibraryItem(target, item, {
        assignPresetSlotAsset,
        assignPresetSlotReference,
        addGalleryAssetAsAttachment,
        addReferenceMediaAsAttachment,
        orderedImageInputs,
        orderedImageReplacement,
        setFormMessage,
      });
      if (pending) await pending;
      if (item.reference)
        recordReferenceUse(item.reference.reference_id).catch(() => {});
    }
    setReferenceLibraryTarget(null);
  }
  const handleReferenceLibrarySelect = (reference: MediaReference) => {
    handleReferenceLibraryAdd([{ reference }]).catch((cause) =>
      setFormMessage({ tone: "warning", text: String(cause) }),
    );
  };

  return {
    selectedReferencePreview,
    referenceLibraryTarget,
    referenceLibraryReturnFocus,
    setSelectedReferencePreview,
    setReferenceLibraryTarget,
    openReferencePreview,
    openContextualReferenceLibrary,
    openComposerReferenceLibrary,
    openPresetSlotReferenceLibrary,
    openStandardSlotReferenceLibrary,
    handleReferenceLibrarySelect,
    handleReferenceLibraryAdd,
    referenceLibraryProps: {
      browseAllKinds: referenceLibraryTarget?.browseAllKinds ?? false,
      kind: allowedKinds.length === 1 ? allowedKinds[0] : ("all" as const),
      capacity: referenceLibraryCapacity,
      allowedKinds: [...allowedKinds],
      maxSelection: singleSelection
        ? 1
        : Object.values(referenceLibraryCapacity).reduce(
            (sum, count) => sum + count,
            0,
          ),
      onAdd: handleReferenceLibraryAdd,
    },
  };
}

function libraryAllowedKinds(
  target: ReferenceLibraryTarget | null,
): ("image" | "video" | "audio")[] {
  if (target?.type === "browse") return ["image", "video", "audio"];
  if (target?.type === "attachment" && target.allowedKinds?.length)
    return target.allowedKinds.map((kind) => libraryKindByAttachmentKind[kind]);
  return ["image"];
}

function librarySelectionSettings(
  target: ReferenceLibraryTarget | null,
  capacity: StudioLibraryCapacity,
) {
  const attachment = target?.type === "attachment" ? target : null;
  const singleSelection =
    !attachment ||
    Boolean(
      attachment.replacement ||
      (attachment.role && attachment.role !== "reference"),
    );
  return {
    singleSelection,
    referenceLibraryCapacity: singleSelection
      ? { image: 1, video: 1, audio: 1 }
      : capacity,
    allowedKinds: libraryAllowedKinds(target),
  };
}

function eligibleLibrarySelection(
  items: StudioLibraryItem[],
  allowedKinds: ("image" | "video" | "audio")[],
  capacity: StudioLibraryCapacity,
  single: boolean,
) {
  const limits = { ...capacity };
  return items.slice(0, single ? 1 : items.length).filter((item) => {
    const kind = libraryItemKind(item);
    if (!allowedKinds.includes(kind) || limits[kind] <= 0) return false;
    limits[kind] -= 1;
    return true;
  });
}

type LibraryStaging = Pick<
  UseStudioReferenceLibraryOptions,
  | "assignPresetSlotAsset"
  | "assignPresetSlotReference"
  | "addGalleryAssetAsAttachment"
  | "addReferenceMediaAsAttachment"
  | "orderedImageInputs"
  | "orderedImageReplacement"
  | "setFormMessage"
>;
type LibraryStagingTarget = Exclude<ReferenceLibraryTarget, { type: "browse" }>;

function libraryAttachmentPlacement(
  target: Exclude<LibraryStagingTarget, { type: "preset-slot" }>,
  staging: LibraryStaging,
): AddReferenceMediaOptions | null {
  if (target.type === "attachment")
    return {
      role: target.role ?? undefined,
      allowedKinds: target.allowedKinds,
      ...target.replacement,
    };
  if (target.slotIndex > staging.orderedImageInputs.length) {
    staging.setFormMessage({
      tone: "warning",
      text: "Fill the earlier image slot first.",
    });
    return null;
  }
  const input = staging.orderedImageInputs[target.slotIndex];
  return {
    allowedKinds: target.allowedKinds,
    ...(input
      ? staging.orderedImageReplacement(input)
      : { insertImageIndex: target.slotIndex }),
    successMessage: `Reference image loaded into ${target.label}.`,
  };
}

function stageLibraryItem(
  target: LibraryStagingTarget,
  item: StudioLibraryItem,
  staging: LibraryStaging,
) {
  if (target.type === "preset-slot") {
    if (item.asset) staging.assignPresetSlotAsset(target.slotKey, item.asset);
    else staging.assignPresetSlotReference(target.slotKey, item.reference);
    staging.setFormMessage({
      tone: "healthy",
      text: "Reference image loaded into the preset slot.",
    });
    return;
  }
  const placement = libraryAttachmentPlacement(target, staging);
  if (!placement) return;
  if (item.asset)
    return staging.addGalleryAssetAsAttachment(
      item.asset,
      placement.role ?? null,
      placement.allowedKinds,
      placement,
    );
  else staging.addReferenceMediaAsAttachment(item.reference, placement);
}
