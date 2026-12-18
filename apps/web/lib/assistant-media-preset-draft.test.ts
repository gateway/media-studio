import { expectTypeOf, it } from "vitest";
import type { AssistantMediaPresetDraftPayload } from "@/lib/assistant-media-preset-draft";
import type { AssistantMediaPresetReviewDraft } from "@/lib/assistant-review-drafts";
import type { AssistantMediaPresetDraftResponse } from "@/components/graph-studio/types";

it("shares the required draft identity with nullable and optional preset fields", () => {
  expectTypeOf<{ key: string; label: string }>().toExtend<AssistantMediaPresetDraftPayload>();
  expectTypeOf<{ key: string }>().not.toExtend<AssistantMediaPresetDraftPayload>();
  expectTypeOf<{ label: string }>().not.toExtend<AssistantMediaPresetDraftPayload>();
  expectTypeOf<AssistantMediaPresetReviewDraft["draft"]>().toEqualTypeOf<AssistantMediaPresetDraftResponse["draft"]>();
  const draft: AssistantMediaPresetDraftPayload = { key: "draft", label: "Draft", prompt_template: null, model_key: null, input_schema_json: [], input_slots_json: [], priority: 5 };
  expectTypeOf(draft.priority).toEqualTypeOf<number | undefined>();
});
