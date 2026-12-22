import { nb3ComposerOptions, nb3ComposerOptionEntries } from "@/lib/studio-nb3-composer";

import {
  Clapperboard,
  Clock3,
  Globe2,
  Monitor,
  Ratio,
  RectangleHorizontal,
  RectangleVertical,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";

import {
  HIDDEN_STUDIO_OPTION_KEYS,
  legacyStudioOptionEntries,
  optionChoices,
} from "@/lib/studio-model-support";
import { parseStudioAspectRatio } from "@/lib/studio-aspect-ratio";
import type { MediaModelSummary } from "@/lib/types";
import { isRecord } from "@/lib/utils";

export type StudioChoice = {
  value: string;
  label: string;
};

export type MultiShotParseResult = {
  shots: Array<{ duration: number; prompt: string }>;
  errors: string[];
  totalDuration: number;
};

const STUDIO_PICKER_WIDTHS: Record<string, string> = {
  model: "w-full sm:w-[224px]",
  preset: "w-full sm:w-[162px]",
  "output-count": "w-[calc(50%-0.25rem)] sm:w-[90px]",
  duration: "w-[calc(50%-0.25rem)] sm:w-[124px]",
  aspect_ratio: "w-[calc(50%-0.25rem)] sm:w-[100px]",
  sound: "w-[calc(50%-0.25rem)] sm:w-[96px]",
  audio: "w-[calc(50%-0.25rem)] sm:w-[96px]",
  resolution: "w-[calc(50%-0.25rem)] sm:w-[104px]",
  output_format: "w-[calc(50%-0.25rem)] sm:w-[108px]",
  mode: "w-[calc(50%-0.25rem)] sm:w-[102px]",
  google_search: "w-[calc(50%-0.25rem)] sm:w-[112px]",
};

export function optionEntries(model: MediaModelSummary | null) {
  if (
    Array.isArray(model?.studio_dynamic_options) &&
    model.studio_dynamic_options.length
  ) {
    return model.studio_dynamic_options
      .filter(
        (option) =>
          option &&
          !option.hidden_from_studio &&
          option.key &&
          !HIDDEN_STUDIO_OPTION_KEYS.has(option.key),
      )
      .map((option) => {
        const { key, ...schema } = option;
        return [key, schema] as [string, Record<string, unknown>];
      });
  }
  return legacyStudioOptionEntries(model);
}

export function sanitizeStudioOptions(options: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(options).filter(
      ([key]) => !HIDDEN_STUDIO_OPTION_KEYS.has(key),
    ),
  );
}

export function hasUsableOptionValue(value: unknown) {
  if (value == null) {
    return false;
  }
  if (typeof value === "boolean") {
    return true;
  }
  if (typeof value === "string") {
    return value.trim().length > 0;
  }
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

export function buildNormalizedStudioOptions(
  model: MediaModelSummary | null,
  currentOptions: Record<string, unknown>,
  presetDefaults?: Record<string, unknown> | null,
) {
  const seededOptions: Record<string, unknown> = {
    ...(isRecord(model?.defaults) ? model.defaults : {}),
    ...(isRecord(presetDefaults) ? presetDefaults : {}),
    ...currentOptions,
  };
  for (const [optionKey, schema] of optionEntries(model)) {
    if (
      optionKey === "sound" &&
      !hasUsableOptionValue(currentOptions[optionKey])
    ) {
      seededOptions[optionKey] = false;
      continue;
    }
    if (hasUsableOptionValue(seededOptions[optionKey])) {
      continue;
    }
    const defaultValue = studioOptionDefault(model, optionKey, schema);
    if (hasUsableOptionValue(defaultValue)) {
      seededOptions[optionKey] = defaultValue;
      continue;
    }
    const choices = optionChoices(schema, seededOptions[optionKey]);
    if (choices.length) {
      seededOptions[optionKey] = choices[0];
    }
  }
  return sanitizeStudioOptions(seededOptions);
}

export function resolveStudioOptions(
  model: MediaModelSummary | null,
  currentOptions: Record<string, unknown>,
  presetDefaults: Record<string, unknown> | null,
  inputPattern: string,
) {
  const entries = nb3ComposerOptionEntries(model?.key ?? "", optionEntries(model));
  const schemas = new Map(entries);
  const options = nb3ComposerOptions(model?.key ?? "", buildNormalizedStudioOptions(model, currentOptions, presetDefaults));
  removeComposerGuidanceUrls(model?.key, options);
  delete options.studio_still_format;
  const active = new Map<string, Record<string, unknown> | null>();

  function matches(conditions: unknown) {
    if (!isRecord(conditions)) return true;
    return Object.entries(conditions).every(([field, expected]) => {
      const actual = effectiveValue(field);
      return Array.isArray(expected) ? expected.includes(actual) : expected === actual;
    });
  }

  function effectiveValue(key: string): unknown {
    if (key === "$input_pattern") return inputPattern;
    const schema = schemas.get(key);
    if (!schema) return null;
    resolve(key, schema);
    return options[key] ?? null;
  }

  function resolve(key: string, schema: Record<string, unknown>) {
    if (active.has(key)) return;
    const value = options[key];
    // A recursive lookup sees a missing value until its upstream field is resolved.
    active.set(key, null);
    delete options[key];
    if (!matches(schema.ui_visible_when)) return;
    const effective = resolveStudioOptionValue(schema, value, matches);
    if (effective.schema) active.set(key, effective.schema);
    if (hasUsableOptionValue(effective.value)) options[key] = effective.value;
  }

  for (const [key, schema] of entries) resolve(key, schema);
  const activeEntries = entries.flatMap(([key]): Array<[string, Record<string, unknown>]> => {
    const schema = active.get(key);
    return schema ? [[key, schema]] : [];
  });
  return { options, entries: activeEntries };
}

function resolveStudioOptionValue(
  schema: Record<string, unknown>,
  value: unknown,
  matches: (conditions: unknown) => boolean,
) {
  const aliasKey = typeof value === "string" ? value.toLowerCase() : "";
  const aliases = schema.value_aliases;
  const selected = aliasKey && isRecord(aliases) && Object.hasOwn(aliases, aliasKey)
    ? aliases[aliasKey]
    : value;
  const rules = schema.ui_choice_visible_when;
  if (!isRecord(rules)) return { schema, value: selected };

  const allowed = optionChoices(schema, selected).filter((choice) => {
    const key = String(choice);
    return !Object.hasOwn(rules, key) || matches(rules[key]);
  });
  if (!allowed.length) return { schema: null, value: undefined };
  return {
    schema: { ...schema, effective_choices: allowed },
    value: studioChoiceOrDefault(allowed, selected, schema.default),
  };
}

function studioChoiceOrDefault(choices: unknown[], value: unknown, defaultValue: unknown) {
  if (choices.includes(value)) return value;
  return choices.includes(defaultValue) ? defaultValue : choices[0];
}

export function studioOptionChoices(schema: Record<string, unknown>, value: unknown) {
  return Array.isArray(schema.effective_choices) ? schema.effective_choices : optionChoices(schema, value);
}

function aspectRatioIcon(value: unknown) {
  const dimensions = parseStudioAspectRatio(String(value ?? ""), ":x/");
  if (!dimensions) return Ratio;
  const { width, height } = dimensions;
  if (Math.abs(width - height) < 0.001) {
    return Square;
  }
  return width > height ? RectangleHorizontal : RectangleVertical;
}

export function optionIcon(optionKey: string, value?: unknown) {
  if (optionKey.includes("sound") || optionKey.includes("audio")) {
    return Volume2;
  }
  if (optionKey.includes("google_search") || optionKey.includes("web")) {
    return Globe2;
  }
  if (optionKey.includes("duration")) {
    return Clock3;
  }
  if (optionKey.includes("ratio")) {
    return aspectRatioIcon(value);
  }
  if (optionKey.includes("resolution") || optionKey.includes("size")) {
    return Monitor;
  }
  if (optionKey.includes("preset")) {
    return Sparkles;
  }
  if (optionKey.includes("model")) {
    return Clapperboard;
  }
  if (optionKey.includes("orientation") || optionKey.includes("mode")) {
    return SlidersHorizontal;
  }
  return Monitor;
}

export function pickerWidth(pickerId: string) {
  const exact = STUDIO_PICKER_WIDTHS[pickerId];
  if (exact) {
    return exact;
  }
  if (pickerId.includes("audio")) return STUDIO_PICKER_WIDTHS.audio;
  if (pickerId.includes("duration")) return STUDIO_PICKER_WIDTHS.duration;
  if (pickerId.includes("ratio")) return STUDIO_PICKER_WIDTHS.aspect_ratio;
  if (pickerId.includes("resolution") || pickerId.includes("size"))
    return STUDIO_PICKER_WIDTHS.resolution;
  if (pickerId.includes("format")) return STUDIO_PICKER_WIDTHS.output_format;
  if (pickerId.includes("web")) return STUDIO_PICKER_WIDTHS.google_search;
  return "w-[calc(50%-0.25rem)] sm:w-[108px]";
}

export function pickerMenuHeightCap(pickerId: string) {
  if (pickerId === "model") {
    return 520;
  }
  return 360;
}

export function serializeOptionChoice(value: unknown) {
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return String(value ?? "");
}

export function parseOptionChoice(
  schema: Record<string, unknown>,
  value: string,
) {
  if (
    schema.type === "bool" ||
    schema.type === "boolean" ||
    typeof schema.default === "boolean"
  ) {
    return value === "true";
  }
  if (
    schema.type === "number" ||
    schema.type === "int_range" ||
    schema.type === "float_range" ||
    schema.type === "number_range"
  ) {
    const parsed = Number(value);
    return Number.isNaN(parsed) ? value : parsed;
  }
  return value;
}

export function optionShortLabel(optionKey: string) {
  if (optionKey === "aspect_ratio") return "Aspect";
  if (optionKey === "resolution") return "Resolution";
  if (optionKey === "output_format") return "Format";
  if (optionKey === "duration") return "Duration";
  if (optionKey === "sound") return "Audio";
  if (optionKey === "google_search") return "Web";
  if (optionKey === "multi_shots") return "Multi View";
  if (optionKey === "mode") return "Mode";
  return optionKey.replaceAll("_", " ");
}

export function optionBooleanValue(value: unknown) {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) {
      return true;
    }
    if (["false", "0", "no", "off"].includes(normalized)) {
      return false;
    }
  }
  return false;
}

export function toWholeNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return Math.trunc(parsed);
    }
  }
  return null;
}

export function parseMultiShotScript(
  script: string,
  selectedDuration: unknown,
): MultiShotParseResult {
  const trimmed = script.trim();
  if (!trimmed) {
    return {
      shots: [],
      errors: ["Add one shot per line in the format `seconds | prompt`."],
      totalDuration: 0,
    };
  }

  const errors: string[] = [];
  const shots = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line, index) => {
      const separatorIndex = line.indexOf("|");
      if (separatorIndex === -1) {
        errors.push(`Line ${index + 1} must use \`seconds | prompt\`.`);
        return [];
      }

      const durationText = line.slice(0, separatorIndex).trim();
      const promptText = line.slice(separatorIndex + 1).trim();
      const duration = Number(durationText);

      if (!Number.isInteger(duration) || duration <= 0) {
        errors.push(
          `Line ${index + 1} needs a whole-number duration before the pipe.`,
        );
        return [];
      }

      if (duration < 1 || duration > 12) {
        errors.push(
          `Line ${index + 1} duration must stay between 1 and 12 seconds.`,
        );
        return [];
      }

      if (!promptText) {
        errors.push(`Line ${index + 1} needs prompt text after the pipe.`);
        return [];
      }

      return [{ duration, prompt: promptText }];
    });

  const totalDuration = shots.reduce((sum, shot) => sum + shot.duration, 0);
  const expectedDuration = toWholeNumber(selectedDuration);
  if (
    expectedDuration != null &&
    shots.length &&
    totalDuration !== expectedDuration
  ) {
    errors.push(
      `Shot durations total ${totalDuration}s, but the selected duration is ${expectedDuration}s.`,
    );
  }

  return { shots, errors, totalDuration };
}

export function displayChoiceLabel(
  optionKey: string,
  schema: Record<string, unknown>,
  value: unknown,
) {
  if (value == null || value === "") {
    return "Select";
  }
  const labels = schema.ui_choice_labels;
  const label =
    isRecord(labels) && Object.hasOwn(labels, String(value))
      ? labels[String(value)]
      : undefined;
  if (typeof label === "string") return label;
  if (optionKey === "mode" && typeof value === "string") {
    if (value === "std" || value === "720p") return "Standard";
    if (value === "pro" || value === "1080p") return "High";
  }
  if (optionKey === "duration") {
    return durationChoiceLabel(value);
  }
  if (optionKey === "output_format" && typeof value === "string") {
    return value.toUpperCase();
  }
  if (
    (optionKey === "resolution" || optionKey === "size") &&
    typeof value === "string"
  ) {
    return value.replaceAll("_", " ").toUpperCase();
  }
  if (typeof value === "boolean") {
    return value ? "On" : "Off";
  }
  if (typeof value === "string") {
    return value.replaceAll("_", " ");
  }
  return String(value);
}

export function displayOptionControlLabel(
  optionKey: string,
  valueLabel: string,
) {
  if (optionKey === "duration") {
    return valueLabel.toLowerCase() === "select"
      ? "Duration"
      : `Duration ${valueLabel}`;
  }
  return valueLabel;
}

export function buildChoiceList(
  optionKey: string,
  schema: Record<string, unknown>,
  currentValue: unknown,
): StudioChoice[] {
  return studioOptionChoices(schema, currentValue).map((choice) => ({
    value: serializeOptionChoice(choice),
    label: displayChoiceLabel(optionKey, schema, choice),
  }));
}

function durationChoiceLabel(value: unknown) {
  const duration = toWholeNumber(value);
  if (duration === -1) return "Auto";
  return duration != null ? `${duration}s` : String(value);
}

function removeComposerGuidanceUrls(modelKey: string | undefined, options: Record<string, unknown>) {
  if (modelKey === "nano-banana-3") delete options.mask_url;
  if (modelKey === "nano-banana-3-segment") delete options.marked_image_url;
}

function studioOptionDefault(model: MediaModelSummary | null, key: string, schema: Record<string, unknown>) {
  if (key !== "resolution") return schema.default;
  if (!["seedance-2.6", "happywan", "happywan-prime"].includes(model?.key ?? "")) return schema.default;
  return model?.key.startsWith("happywan") ? "720P" : "720p";
}
