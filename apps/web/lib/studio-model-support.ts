import type { MediaModelSummary } from "@/lib/types";
import { isRecord } from "@/lib/utils";
import { isFrameReferenceVideoModel } from "@/lib/seedance-model";

export const HIDDEN_STUDIO_OPTION_KEYS = new Set<string>();

const KNOWN_STUDIO_INPUT_PATTERNS = new Set([
  "prompt_only",
  "single_image",
  "image_edit",
  "first_last_frames",
  "motion_control",
  "multimodal_reference",
]);

export type StudioModelSupportStatus = "fully_supported" | "generic_supported" | "unsupported";

export type StudioModelSupport = {
  status: StudioModelSupportStatus;
  exposed: boolean;
  supportedInputPatterns: string[];
  unsupportedInputPatterns: string[];
  hiddenReason: string | null;
  supportSummary: string | null;
  unsupportedOptionKeys: string[];
};

// Studio uses the required count as its slot capacity when the maximum is unspecified.
export function modelInputLimit(
  model: MediaModelSummary | null,
  inputKey: "image_inputs" | "video_inputs" | "audio_inputs",
) {
  const candidate = model?.[inputKey];
  const input = isRecord(candidate) ? candidate : null;
  const rawMax = input?.required_max;
  const raw =
    rawMax !== null && rawMax !== undefined && rawMax !== ""
      ? rawMax
      : input?.required_min;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.max(0, Math.trunc(parsed));
}

function specInputPatterns(model: MediaModelSummary | null) {
  const rawPrompt = (model?.prompt as Record<string, unknown> | undefined) ?? undefined;
  const byPattern =
    (rawPrompt?.default_profile_keys_by_input_pattern as Record<string, unknown> | undefined) ?? undefined;
  if (byPattern && typeof byPattern === "object") {
    return Object.keys(byPattern).filter(Boolean);
  }
  return [];
}

export function supportedModelInputPatterns(model: MediaModelSummary | null) {
  return Array.from(new Set([...(model?.input_patterns ?? []), ...specInputPatterns(model)]));
}

export function hasStillImageTaskModes(modes: string[]) {
  return modes.length > 0 && modes.every((mode) => ["text_to_image", "image_edit", "image_generation", "text_to_picture"].includes(mode));
}

function hasStillVideoInputLimits(model: MediaModelSummary | null) {
  return modelInputLimit(model, "image_inputs") > 1 && modelInputLimit(model, "video_inputs") === 1 && modelInputLimit(model, "audio_inputs") === 0;
}

export function supportsStillVideoReferences(model: MediaModelSummary | null) {
  const modes = model?.task_modes ?? [];
  const patterns = supportedModelInputPatterns(model);
  return modes.includes("image_edit") && modes.every((mode) => ["text_to_image", "image_edit"].includes(mode)) &&
    patterns.includes("multimodal_reference") &&
    patterns.every((pattern) => ["prompt_only", "single_image", "image_edit", "multimodal_reference"].includes(pattern)) &&
    hasStillVideoInputLimits(model);
}

export type StudioComposerInputRail = "none" | "multi-image" | "seedance" | "standard";

export function resolveStudioComposerInputRail(input: {
  structuredPresetActive: boolean;
  seedanceComposer: boolean;
  standardComposerUsesExplicitSlots: boolean;
  maxImageInputs: number;
  maxVideoInputs: number;
  maxAudioInputs: number;
  stillVideoReferences?: boolean;
}): StudioComposerInputRail {
  if (input.structuredPresetActive) return "none";
  if (input.seedanceComposer) return "seedance";
  if (input.standardComposerUsesExplicitSlots) return "standard";
  if (input.stillVideoReferences) return "multi-image";
  if (input.maxImageInputs > 1 && input.maxVideoInputs === 0 && input.maxAudioInputs === 0) return "multi-image";
  return "none";
}

export function optionChoices(schema: Record<string, unknown>, currentValue: unknown) {
  let declared: unknown[] = [];
  if (Array.isArray(schema.allowed)) {
    declared = schema.allowed;
  } else if (Array.isArray(schema.enum)) {
    declared = schema.enum;
  } else if (Array.isArray(schema.allowed_values)) {
    declared = schema.allowed_values;
  } else if (Array.isArray(schema.choices)) {
    declared = schema.choices;
  }
  if (schema.type === "int_range" && typeof schema.min === "number" && typeof schema.max === "number") {
    const min = Number(schema.min);
    const max = Number(schema.max);
    if (Number.isInteger(min) && Number.isInteger(max) && max >= min && (declared.length || max - min <= 20)) {
      const ranged = Array.from({ length: max - min + 1 }, (_, index) => min + index);
      return [...declared, ...ranged.filter((value) => !declared.includes(value))];
    }
  }
  if (declared.length > 0) {
    return declared;
  }
  if (schema.type === "bool" || schema.type === "boolean" || typeof currentValue === "boolean" || typeof schema.default === "boolean") {
    return [true, false] as unknown[];
  }
  if (
    (schema.type === "float_range" || schema.type === "number_range") &&
    typeof schema.min === "number" &&
    typeof schema.max === "number"
  ) {
    const min = Number(schema.min);
    const max = Number(schema.max);
    if (Number.isFinite(min) && Number.isFinite(max) && max >= min && max - min <= 20) {
      return Array.from({ length: max - min + 1 }, (_, index) => min + index);
    }
  }
  return [] as unknown[];
}

export function legacyStudioOptionEntries(model: MediaModelSummary | null) {
  const options = model?.options;
  if (!isRecord(options)) return [];
  return Object.entries(options).filter(
    (entry): entry is [string, Record<string, unknown>] =>
      !HIDDEN_STUDIO_OPTION_KEYS.has(entry[0]) && isRecord(entry[1]) && entry[1].hidden_from_studio !== true,
  );
}

function supportsStudioOptionControl(schema: Record<string, unknown>) {
  if (optionChoices(schema, schema.default).length > 0) {
    return true;
  }
  if (schema.type === "int_range" && (typeof schema.min === "number" || typeof schema.max === "number")) {
    return true;
  }
  if (schema.type === "string_list") return schema.ui_control === "ordered_list";
  if (schema.type === "string") {
    return schema.ui_control === "text";
  }
  return false;
}

function deriveUnsupportedOptionKeys(model: MediaModelSummary | null) {
  const controls = new Map(model?.studio_dynamic_options?.map((option) => [option.key, option]) ?? []);
  return legacyStudioOptionEntries(model)
    .filter(([key, schema]) => !supportsStudioOptionControl(controls.get(key) ?? schema))
    .map(([optionKey]) => optionKey)
    .sort((left, right) => left.localeCompare(right));
}

function buildUnsupportedSummary(hiddenReason: string, unsupportedOptionKeys: string[]) {
  if (!unsupportedOptionKeys.length) {
    return hiddenReason;
  }
  return `${hiddenReason} Unsupported option controls: ${unsupportedOptionKeys.join(", ")}.`;
}

function genericImageOnlyContract(patterns: Set<string>, images: number, videos: number, audios: number) {
  const imagePatterns = new Set(["prompt_only", "single_image", "image_edit"]);
  return images > 1 && videos === 0 && audios === 0 &&
    Array.from(patterns).every((pattern) => imagePatterns.has(pattern)) &&
    ["single_image", "image_edit"].some((pattern) => patterns.has(pattern));
}

export function deriveStudioModelSupport(model: MediaModelSummary | null): StudioModelSupport {
  if (!model) {
    return {
      status: "unsupported",
      exposed: false,
      supportedInputPatterns: [],
      unsupportedInputPatterns: [],
      hiddenReason: "Studio could not load this model definition.",
      supportSummary: "Studio could not load this model definition.",
      unsupportedOptionKeys: [],
    };
  }

  const patterns = supportedModelInputPatterns(model);
  const unsupportedInputPatterns = patterns.filter((pattern) => !KNOWN_STUDIO_INPUT_PATTERNS.has(pattern));
  const unsupportedOptionKeys = deriveUnsupportedOptionKeys(model);
  const maxImageInputs = modelInputLimit(model, "image_inputs");
  const maxVideoInputs = modelInputLimit(model, "video_inputs");
  const maxAudioInputs = modelInputLimit(model, "audio_inputs");
  const patternSet = new Set(patterns);

  if (!patterns.length) {
    const hiddenReason = "Studio could not recognize any supported input pattern for this model.";
    return {
      status: "unsupported",
      exposed: false,
      supportedInputPatterns: [],
      unsupportedInputPatterns,
      hiddenReason,
      supportSummary: buildUnsupportedSummary(hiddenReason, unsupportedOptionKeys),
      unsupportedOptionKeys,
    };
  }

  if (unsupportedInputPatterns.length) {
    const hiddenReason = `Studio does not understand this model's input pattern yet: ${unsupportedInputPatterns.join(", ")}.`;
    return {
      status: "unsupported",
      exposed: false,
      supportedInputPatterns: patterns.filter((pattern) => KNOWN_STUDIO_INPUT_PATTERNS.has(pattern)),
      unsupportedInputPatterns,
      hiddenReason,
      supportSummary: buildUnsupportedSummary(hiddenReason, unsupportedOptionKeys),
      unsupportedOptionKeys,
    };
  }

  if (patternSet.has("multimodal_reference") && !(isFrameReferenceVideoModel(model.key) || supportsStillVideoReferences(model))) {
    const hiddenReason = "Studio only exposes multimodal reference contracts through the dedicated Seedance flow right now.";
    return {
      status: "unsupported",
      exposed: false,
      supportedInputPatterns: patterns,
      unsupportedInputPatterns,
      hiddenReason,
      supportSummary: buildUnsupportedSummary(hiddenReason, unsupportedOptionKeys),
      unsupportedOptionKeys,
    };
  }

  const promptOnly = patternSet.size === 1 && patternSet.has("prompt_only");
  const explicitFirstLastFrames =
    patternSet.has("first_last_frames") && maxImageInputs === 2 && maxVideoInputs === 0 && maxAudioInputs === 0;
  const explicitMotionControl =
    patternSet.has("motion_control") && maxImageInputs === 1 && maxVideoInputs === 1 && maxAudioInputs === 0;
  const explicitSingleImage =
    !patternSet.has("motion_control") &&
    !patternSet.has("multimodal_reference") &&
    maxImageInputs === 1 &&
    maxVideoInputs === 0 &&
    maxAudioInputs === 0 &&
    (patternSet.has("single_image") || patternSet.has("image_edit"));
  const genericImageOnly = genericImageOnlyContract(patternSet, maxImageInputs, maxVideoInputs, maxAudioInputs);
  const supportedSeedance =
    isFrameReferenceVideoModel(model.key) &&
    Array.from(patternSet).every((pattern) =>
      pattern === "prompt_only" ||
      pattern === "single_image" ||
      pattern === "first_last_frames" ||
      pattern === "multimodal_reference",
    );

  let status: StudioModelSupportStatus;
  let hiddenReason: string | null = null;
  let supportSummary: string | null;

  if (supportedSeedance) {
    status = "fully_supported";
    supportSummary = "Studio can use the dedicated Seedance frame and reference composer for this contract.";
  } else if (explicitMotionControl) {
    status = "fully_supported";
    supportSummary = "Studio can render explicit source-image and driving-video slots for this model.";
  } else if (explicitFirstLastFrames) {
    status = "fully_supported";
    supportSummary = "Studio can render explicit start-frame and end-frame slots for this model.";
  } else if (explicitSingleImage) {
    status = "fully_supported";
    supportSummary = "Studio can render the standard single-image slot for this model.";
  } else if (promptOnly) {
    status = "fully_supported";
    supportSummary = "Studio can use the standard prompt-only composer for this model.";
  } else if (supportsStillVideoReferences(model)) {
    status = "generic_supported";
    supportSummary = `Studio accepts up to ${maxImageInputs} ordered images and one video to guide a still image.`;
  } else if (genericImageOnly) {
    status = "generic_supported";
    supportSummary = `Studio will use the generic attachment composer for up to ${maxImageInputs} image inputs.`;
  } else {
    status = "unsupported";
    hiddenReason = "Studio does not have a safe composer contract for this mix of image, video, and audio inputs yet.";
    supportSummary = hiddenReason;
  }

  if (status !== "unsupported" && unsupportedOptionKeys.length) {
    status = "generic_supported";
    const optionSummary = `Some options still rely on provider defaults because Studio does not have dropdown controls for: ${unsupportedOptionKeys.join(", ")}.`;
    supportSummary = supportSummary ? `${supportSummary} ${optionSummary}` : optionSummary;
  }

  return {
    status,
    exposed: status !== "unsupported",
    supportedInputPatterns: patterns,
    unsupportedInputPatterns,
    hiddenReason,
    supportSummary,
    unsupportedOptionKeys,
  };
}
