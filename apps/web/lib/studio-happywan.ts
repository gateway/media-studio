// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import { constrainHappywanResolution, happywanChoiceAllowed } from "@/lib/happywan-resolution-constraints";
import { optionChoices } from "@/lib/studio-model-support";
import { isHappyWanModel } from "@/lib/seedance-model";

export function happywanModelChoices<T extends { value: string; label: string }>(choices: T[]) {
  const preferred = choices.find(({ value }) => value === "happywan") ?? choices.find(({ value }) => value === "happywan-prime");
  let added = false;
  return choices.flatMap((choice) => {
    if (!isHappyWanModel(choice.value)) return [choice];
    if (added || !preferred) return [];
    added = true;
    return [{ ...preferred, label: "HappyWan" }];
  });
}

// Encoded values belong only to the picker; provider options retain SDK values.
export function happywanResolutionSelection(value: unknown) {
  const text = String(value);
  return { modelKey: text.startsWith("prime:") || text.toLowerCase() === "4k" ? "happywan-prime" : "happywan",
    resolution: text.replace(/^prime:/, "").toUpperCase() };
}

export function happywanResolutionSchema(schema: Record<string, unknown>) {
  return { ...schema, effective_choices: ["480P", "720P", "1080P", "prime:4K", "prime:480P", "prime:720P", "prime:1080P"],
    ui_choice_labels: { "480P": "480p · Standard", "720P": "720p · Standard", "1080P": "1080p · Standard",
      "prime:4K": "4K · Prime (automatic)", "prime:480P": "480p · Prime", "prime:720P": "720p · Prime", "prime:1080P": "1080p · Prime" } };
}

export function happywanComposerLabel(key: string, fallback: string) { return isHappyWanModel(key) ? "HappyWan" : fallback; }
export function happywanSelectedValue(key: string, choices: Array<{ value: string }>, fallback: string | undefined) {
  return isHappyWanModel(key) ? choices.find((choice) => isHappyWanModel(choice.value))?.value : fallback;
}
export function happywanOptionEntries(key: string, options: Record<string, unknown>, entries: Array<[string, Record<string, unknown>]>) {
  if (!isHappyWanModel(key)) return entries;
  return entries.filter(([name]) => name !== "dynamic_range" || String(options.resolution).toLowerCase() === "4k")
    .map(([name, schema]): [string, Record<string, unknown>] => [name, happywanOptionSchema(name, schema, options)]);
}
export function happywanFieldPresentation(key: string, name: string, schema: Record<string, unknown>, value: unknown) {
  if (!isHappyWanModel(key) || name !== "resolution") return { schema, value };
  return { schema: happywanResolutionSchema(schema), value: key === "happywan-prime" ? `prime:${value}` : value };
}

function validHappywanOption(schema: unknown, value: unknown) {
  if (!schema || typeof schema !== "object") return false;
  const option = schema as Record<string, unknown>;
  if (option.type === "int_range") return validHappywanInteger(option, value);
  const allowed = option.allowed as unknown[] | undefined;
  return !allowed?.length || allowed.includes(value);
}
export function happywanResolutionOptions(target: import("@/lib/types").MediaModelSummary, current: Record<string, unknown>, resolution: string) {
  const options = target.options ?? {};
  const next = Object.fromEntries(Object.entries({ ...current, resolution }).filter(([key, value]) => validHappywanOption(options[key], value)));
  return constrainHappywanResolution(next);
}
export function happywanResolutionUpdate(key: string, option: string, value: unknown, models: import("@/lib/types").MediaModelSummary[]) {
  if (!isHappyWanModel(key) || option !== "resolution") return null;
  const selection = happywanResolutionSelection(value);
  const target = models.find((model) => model.key === selection.modelKey && model.studio_exposed !== false);
  return target ? { ...selection, target } : null;
}

function happywanOptionSchema(name: string, schema: Record<string, unknown>, options: Record<string, unknown>) {
  if (!["aspect_ratio", "output_format"].includes(name)) return schema;
  return { ...schema, effective_choices: optionChoices(schema, options[name]).filter((value) => happywanChoiceAllowed(name, value, options.resolution)) };
}

function validHappywanInteger(schema: Record<string, unknown>, value: unknown) {
  const allowed = schema.allowed as unknown[] | undefined;
  if (allowed?.includes(value)) return true;
  const number = Number(value);
  return Number.isInteger(number) && number >= Number(schema.min) && number <= Number(schema.max);
}
