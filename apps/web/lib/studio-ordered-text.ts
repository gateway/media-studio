export type OrderedTextRules = {
  label: string;
  min: number;
  max: number;
  maxChars?: number;
  itemLabels: string[];
};

export function orderedTextRules(schema: Record<string, unknown>): OrderedTextRules {
  return { label: String(schema.label ?? "Descriptions"),
    min: typeof schema.min === "number" ? schema.min : 1,
    max: typeof schema.max === "number" ? schema.max : 6,
    maxChars: typeof schema.max_chars === "number" ? schema.max_chars : undefined,
    itemLabels: Array.isArray(schema.ui_item_labels) ? schema.ui_item_labels.map(String) : [],
  };
}

export function orderedTextError(value: unknown, rules: OrderedTextRules): string | null {
  if (value == null) return null;
  if (!Array.isArray(value)) return `${rules.label} must be an ordered list.`;
  if (value.length < rules.min || value.length > rules.max) return `Use ${rules.min}–${rules.max} descriptions, or remove the list.`;
  if (value.some((item) => typeof item !== "string" || !item.trim())) return "Complete every description or remove the list.";
  if (rules.maxChars && value.some((item) => item.length > rules.maxChars!)) return `Keep each description to ${rules.maxChars} characters or fewer.`;
  return null;
}
