import type { MediaPreset } from "@/lib/types";

export type AssistantMediaPresetDraftPayload = Partial<MediaPreset> & {
  key: string;
  label: string;
  prompt_template?: string | null;
  applies_to_models?: string[];
  input_schema_json?: Array<Record<string, unknown>>;
  input_slots_json?: Array<Record<string, unknown>>;
};
