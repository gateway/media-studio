import { afterEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { listReferenceMedia, listProjectReferences, mapPresetRecord, mapPresetSummaryRecord, mapValidationResponseRecord, mapEnhancePreviewResponseRecord, mapPromptRecipeDraftingConfigRecord } from "@/lib/control-api";

afterEach(() => vi.unstubAllGlobals());

it("keeps preset full/summary metadata, alias precedence and lean counts aligned", () => {
  const raw = { preset_id: "p", key: "k", label: "L", applies_to_models_json: [], applies_to_models: ["ignored"], applies_to_task_modes_json: ["image"], requires_image: 1, priority: "7", input_schema_json: [{ key: "text" }], input_slots_json: [{ key: "image", max_files: 1 }], prompt_template: "Prompt", notes: "Notes" };
  const full = mapPresetRecord(raw);
  const summary = mapPresetSummaryRecord(raw);
  expect(full.applies_to_models).toEqual([]);
  expect(full.applies_to_task_modes).toEqual(["image"]);
  expect(full.requires_image).toBe(true);
  expect(full.priority).toBe(7);
  for (const key of ["preset_id", "key", "label", "category", "status", "model_key", "source_kind", "requires_image", "requires_audio", "thumbnail_path", "version", "priority", "created_at"] as const) expect(summary[key]).toEqual(full[key]);
  expect(summary.input_schema_count).toBe(1);
  expect(summary.input_slots_count).toBe(1);
  expect(summary).not.toHaveProperty("prompt_template");
  expect(full.notes).toBe("Notes");
});

it("retains different validation and enhancement fallbacks and unusual raw objects", () => {
  const context = { raw_prompt: "Raw", resolution_source: "preset", selected_system_prompts: ["s"] };
  const payload = { prompt_context: context, validation: { state: "ready", normalized_request: { model_key: "m" } }, preflight: { warnings: ["preflight"], pricing_summary: { cost: 1 } }, resolved_options: { quality: "high" }, enhancement_config: { provider_kind: "openrouter" } };
  const validation = mapValidationResponseRecord(payload);
  const enhancement = mapEnhancePreviewResponseRecord(payload);
  expect(validation.warnings).toEqual(["preflight"]);
  expect(enhancement.warnings).toEqual([]);
  expect(validation.pricing_summary).toEqual({ cost: 1 });
  expect(enhancement.raw_prompt).toBe("Raw");
  expect(enhancement.provider_kind).toBe("openrouter");
  expect(enhancement.prompt_context).toBe(context);
  expect(enhancement.resolved_system_prompt).toBe(context);
  const inherited = { prompt_context: Object.create({ raw_prompt: "Inherited" }), validation: Object.create({ state: "ready" }), preflight: Object.create({ warnings: ["inherited"], pricing_summary: { cost: 2 } }) };
  expect(mapEnhancePreviewResponseRecord(inherited).raw_prompt).toBe("Inherited");
  expect(mapValidationResponseRecord(inherited)).toMatchObject({ state: "ready", warnings: ["inherited"], pricing_summary: { cost: 2 }, prompt_context: null, validation: null });
});

it("keeps provider draft defaults and public capabilities intact", () => {
  const config = mapPromptRecipeDraftingConfigRecord({ provider_kind: "openrouter", provider_capabilities_json: { supports_images: true }, provider_supports_images: 1 });
  expect(config).toMatchObject({ provider_kind: "openrouter", provider_supports_images: true, provider_base_url_configured: false, provider_label: null, temperature: 0.2, max_tokens: 1800 });
  expect(config.provider_capabilities_json).toEqual({ supports_images: true });
});

it("keeps caller-specific reference pagination defaults through mocked fetching", async () => {
  const fetch = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ items: [] }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const library = await listReferenceMedia({ limit: 12, offset: 3 });
  const project = await listProjectReferences("project", "image");
  expect(library.ok).toBe(true);
  expect(project.ok).toBe(true);
  expect(library.data).toEqual({ items: [], limit: 12, offset: 3 });
  expect(project.data).toEqual({ items: [], limit: 0, offset: 0 });
  expect(String(fetch.mock.calls[0][0])).toContain("limit=12&offset=3");
  expect(String(fetch.mock.calls[1][0])).toContain("/media/projects/project/references?kind=image");
});
