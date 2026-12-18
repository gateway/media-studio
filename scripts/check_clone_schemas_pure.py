#!/usr/bin/env python3
"""Direct schema regressions: no pytest collection, DB or network access."""
import importlib
import sys
import unittest

sys.dont_write_bytecode = True
setup = importlib.import_module("pure_check_bootstrap").setup_pure_check
setup("Clone schema")
s = importlib.import_module("app.schemas")
ValidationError = importlib.import_module("pydantic").ValidationError


class PresetSchemaContracts(unittest.TestCase):
    def test_scope_aliases_preserve_three_distinct_policies(self):
        payload = {"key": "k", "label": "Label", "prompt_template": "Prompt", "preset_id": "p"}
        for canonical in ("applies_to_models", "applies_to_task_modes", "applies_to_input_patterns"):
            json_key = canonical + "_json"
            for values in ({}, {canonical: ["a"]}, {json_key: ["b"]}, {canonical: [], json_key: ["b"]}, {canonical: ["a"], json_key: ["b"]}):
                request = s.PresetUpsertRequest(**payload, **values).model_dump()
                record = s.PresetRecord(**payload, **values).model_dump()
                summary = s.PresetSummaryRecord(**payload, **values).model_dump()
                expected = values.get(canonical) or values.get(json_key) or []
                self.assertEqual(request[canonical], expected)
                self.assertEqual(request[json_key], values.get(json_key, []))
                self.assertEqual(record[canonical], expected)
                self.assertEqual(record[json_key], expected)
                self.assertEqual(summary[canonical], values.get(json_key, []))

    def test_versions_identity_and_fixed_prompt_validation(self):
        payload = {"key": "k", "label": "L"}
        with self.assertRaisesRegex(ValidationError, "fixed-prompt"):
            s.PresetUpsertRequest(**payload)
        request = s.PresetUpsertRequest(**payload, input_schema_json=[{"key": "text"}])
        self.assertEqual(request.version, "v1")
        for model in (s.PresetRecord, s.PresetSummaryRecord):
            with self.assertRaises(ValidationError):
                model(**payload)
            self.assertIsNone(model(**payload, preset_id="p").version)
        self.assertIn("system_prompt_ids", request.model_dump())
        record = s.PresetRecord(**payload, preset_id="p")
        self.assertIn("system_prompt_ids_json", record.model_dump())
        summary = s.PresetSummaryRecord(**payload, preset_id="p").model_dump()
        self.assertFalse({"prompt_template", "input_schema_json", "system_prompt_ids_json"} & summary.keys())

    def test_mutable_preset_defaults_are_independent(self):
        a = s.PresetUpsertRequest(key="a", label="A", prompt_template="P")
        b = s.PresetUpsertRequest(key="b", label="B", prompt_template="P")
        a.applies_to_models.append("model")
        a.default_options_json["resolution"] = "4K"
        self.assertEqual(b.applies_to_models, [])
        self.assertEqual(b.default_options_json, {})


class RecipeSchemaContracts(unittest.TestCase):
    payload = {"key": "k", "label": "L", "category": "general", "system_prompt_template": "P", "recipe_id": "r"}

    def test_every_alias_handles_missing_conflict_none_and_empty(self):
        cases = {
            "output_contract": ({"x": 1}, {"x": 2}, {}),
            "input_variables": ([{"key": "a", "label": "A"}], [{"key": "b", "label": "B"}], []),
            "custom_fields": ([{"key": "a", "label": "A"}], [{"key": "b", "label": "B"}], []),
            "image_input": ({"enabled": True}, {"enabled": False}, {}),
            "validation_warnings": (["a"], ["b"], []),
            "default_options": ({"x": 1}, {"x": 2}, {}),
            "rules": ({"x": 1}, {"x": 2}, {}),
        }
        for alias, (a, b, empty) in cases.items():
            json_name = alias + "_json"
            for data in ({}, {alias: a}, {json_name: b}, {alias: a, json_name: a}, {alias: a, json_name: b}, {alias: empty, json_name: b}, {alias: None, json_name: b}, {json_name: None}):
                record = s.PromptRecipeRecord(**self.payload, **data).model_dump()
                expected = data.get(alias) if alias in data else data.get(json_name)
                expected = empty if expected is None else expected
                self.assertEqual(record[alias], expected)
                self.assertEqual(record[json_name], expected)
                normalized = s.PromptRecipeUpsertRequest.normalize_alias_fields(data)
                self.assertEqual(normalized.get(alias), data.get(alias, data.get(json_name)))
                self.assertEqual(normalized.get(json_name), data.get(json_name, data.get(alias)))
                if None not in data.values():
                    request = s.PromptRecipeUpsertRequest(**self.payload, **data)
                    self.assertEqual(request.version, "1")
            self.assertIsNone(s.PromptRecipeRecord(**self.payload).version)

    def test_typed_requests_and_raw_records_are_distinct(self):
        for field in ("input_variables", "custom_fields"):
            with self.assertRaises(ValidationError):
                s.PromptRecipeUpsertRequest(**self.payload, **{field: [{"unknown": True}]})
            record = s.PromptRecipeRecord(**self.payload, **{field: [{"unknown": True}]})
            self.assertEqual(getattr(record, field), [{"unknown": True}])
        with self.assertRaises(ValidationError):
            s.PromptRecipeUpsertRequest(**self.payload, image_input={"max_files": "invalid"})
        a = s.PromptRecipeUpsertRequest(**self.payload)
        b = s.PromptRecipeUpsertRequest(**self.payload)
        a.rules_json["x"] = 1
        a.image_input_json.reference_roles.append("source")
        self.assertEqual(b.rules_json, {})
        self.assertEqual(b.image_input_json.reference_roles, [])


class OtherSchemaContracts(unittest.TestCase):
    def test_system_prompt_requiredness_and_list_defaults(self):
        payload = {"key": "k", "label": "L", "content": "P"}
        for model, extra in ((s.SystemPromptUpsertRequest, {}), (s.SystemPromptRecord, {"prompt_id": "p"})):
            self.assertEqual(set(model.model_json_schema()["required"]), set(payload) | set(extra))
            a, b = model(**payload, **extra), model(**payload, **extra)
            self.assertEqual(a.status, "active")
            self.assertIsNone(a.role_tag)
            a.applies_to_models_json.append("x")
            self.assertEqual(b.applies_to_models_json, [])

    def test_provider_families_do_not_leak_credentials(self):
        families = ((s.EnhancementConfigUpsertRequest, s.EnhancementConfigRecord, {"model_key": "m", "label": "L", "config_id": "c"}, False),
                    (s.PromptRecipeDraftingConfigUpsertRequest, s.PromptRecipeDraftingConfigRecord, {"config_key": "c"}, True))
        for request, record, payload, supports_images in families:
            a, b = request(**payload), request(**payload)
            self.assertIs(a.provider_supports_images, supports_images)
            self.assertIs(record(**payload).provider_supports_images, supports_images)
            for flag in (True, False):
                self.assertIs(record(**payload, provider_supports_images=flag).provider_supports_images, flag)
            a.provider_capabilities_json["x"] = True
            self.assertEqual(b.provider_capabilities_json, {})
            response = record(**payload, provider_api_key="secret", provider_base_url="private").model_dump()
            self.assertNotIn("provider_api_key", response)
            self.assertNotIn("provider_base_url", response)
            self.assertIsNone(response["provider_status"])
            self.assertIsNone(response["provider_last_tested_at"])
        drafting = s.PromptRecipeDraftingConfigUpsertRequest()
        self.assertEqual((drafting.temperature, drafting.max_tokens), (0.2, 1800))
        enhancement = s.EnhancementConfigUpsertRequest(model_key="m", label="L")
        self.assertTrue(enhancement.supports_text_enhancement)
        self.assertFalse(enhancement.supports_image_analysis)

    def test_media_fields_and_local_extensions_remain_separate(self):
        for model in (s.PromptContextRequest, s.ValidateRequest):
            self.assertEqual(set(model.model_json_schema()["required"]), {"model_key"})
            a, b = model(model_key="m"), model(model_key="m")
            self.assertIsNone(a.prompt)
            for field in ("images", "videos", "audios"):
                setattr(a, field, [s.MediaRefInput(url="https://example.invalid/media")])
                self.assertEqual(getattr(b, field), [])
                with self.assertRaises(ValidationError) as caught:
                    model(model_key="m", **{field: [{"width": "bad"}]})
                self.assertEqual(caught.exception.errors()[0]["loc"], (field, 0, "width"))
            populated = model(model_key="m", prompt_profile_key="profile", system_prompt_override="system")
            self.assertEqual(populated.system_prompt_override, "system")
        self.assertNotIn("preset_id", s.PromptContextRequest.model_fields)
        self.assertIn("callback_url", s.ValidateRequest.model_fields)


if __name__ == "__main__":
    unittest.main()
