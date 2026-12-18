#!/usr/bin/env python3
"""NB3-01 regression checks; direct Python only, no pytest fixtures or app startup.

Run with the installed shared Python. Database connections and network access are
rejected before importing application modules. All SDK requests use remote dummy
metadata and local registry/pricing resources; nothing is prepared or submitted.
"""
from __future__ import annotations

import copy
import importlib
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
setup_pure_check = importlib.import_module("pure_check_bootstrap").setup_pure_check

prohibit_io = setup_pure_check("NB3 catalog")

adapter = importlib.import_module("app.kie_adapter")
graph_field_from_model_option = importlib.import_module("app.graph.model_option_fields").graph_field_from_model_option
GraphNodeRegistry = importlib.import_module("app.graph.registry").GraphNodeRegistry


LAYERS = "nano-banana-3-layer-decomposition"
SEGMENT = "nano-banana-3-segment"


class CatalogContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.models = {model["key"]: model for model in adapter.list_models()}
        cls.graph = GraphNodeRegistry()
        cls.graph_models = {model["key"]: model for model in cls.graph._graph_supported_models()}

    def test_segment_requires_a_target_and_is_exposed_with_working_controls(self):
        validation = adapter.validate_request({
            "model_key": SEGMENT, "images": ["https://example.invalid/source.png"],
            "enhance": False, "prompt_policy": "off",
        })
        self.assertEqual(validation["state"], "needs_input")
        self.assertIn("objects", [item["field"] for item in validation["missing_inputs"]])
        self.assertTrue(self.models[SEGMENT]["studio_exposed"])
        self.assertIn(SEGMENT, self.graph_models)
        controls = {item["key"]: item for item in self.models[SEGMENT]["studio_dynamic_options"]}
        self.assertEqual(controls["objects"]["ui_control"], "ordered_list")
        self.assertNotIn("marked_image_url", controls)

    def test_unknown_card_with_required_targets_stays_hidden(self):
        registry = copy.deepcopy(adapter.get_registry())
        candidate = copy.deepcopy(registry.model_specs[SEGMENT])
        candidate.key = "future-object-tool"
        candidate.options["objects"].required = True
        registry.model_specs[candidate.key] = candidate
        with patch.object(adapter, "get_registry", return_value=registry):
            self.assertFalse(adapter.get_model(candidate.key)["studio_exposed"])
            self.assertNotIn(candidate.key, {item["key"] for item in GraphNodeRegistry()._graph_supported_models()})

    def test_optional_unknown_control_does_not_hide_working_segment_selectors(self):
        from kie_api.registry.models import OptionSpec
        registry = copy.deepcopy(adapter.get_registry())
        registry.model_specs[SEGMENT].options["future_targets"] = OptionSpec(type="string_list")
        with patch.object(adapter, "get_registry", return_value=registry):
            self.assertTrue(adapter.get_model(SEGMENT)["studio_exposed"])

    def test_automatic_layers_validate_and_remain_available(self):
        self.assertTrue(adapter._minimal_model_request_validates(self.models[LAYERS]))
        self.assertTrue(self.models[LAYERS]["studio_exposed"])
        definition = self.graph._kie_model_definition(self.graph_models[LAYERS])
        self.assertEqual(definition.source["output_media_type"], "image")
        fields = {field.id: field for field in definition.fields}
        self.assertEqual(fields["num_layers"].default, "auto")
        self.assertEqual(fields["layer_prompts"].type, "string_list")
        self.assertEqual(fields["layer_prompts"].max_chars, 500)
        self.assertEqual(fields["layer_prompts"].item_labels, ["Background"])
        self.assertEqual([port.type for port in definition.ports["outputs"]], ["image", "job"])

    def test_upscale_is_exposed_after_its_promptless_path_is_available(self):
        key = "nano-banana-3-upscale"
        self.assertTrue(self.models[key]["studio_exposed"])
        self.assertIn(key, self.graph_models)

    def test_existing_24_model_exposure_is_preserved(self):
        existing = {key: model for key, model in self.models.items() if not key.startswith("nano-banana-3")}
        self.assertEqual(len(existing), 24)
        self.assertEqual({key for key, model in existing.items() if not model["studio_exposed"]}, {"suno-generate-music"})
        self.assertTrue(set(existing).issubset(self.graph_models))
        self.assertEqual({key for key, model in existing.items() if model["studio_support_status"] == "generic_supported"}, {
            "nano-banana-2", "nano-banana-pro", "kling-3.0-motion",
            "gpt-image-2-image-to-image", "gpt-image-2-5-flare-image-to-image",
            "gpt-image-2-5-sunburst-image-to-image", "gpt-image-2-6-flare-image-to-image",
            "gpt-image-2-6-sunburst-image-to-image",
        })

    def test_future_required_option_is_hidden_but_optional_or_valid_default_is_safe(self):
        from kie_api.registry.models import OptionSpec
        for required, default, exposed in ((True, None, False), (False, None, True), (True, ["subject"], True), (True, [], False)):
            with self.subTest(required=required, default=default):
                registry = copy.deepcopy(adapter.get_registry())
                registry.model_specs[LAYERS].options["future_targets"] = OptionSpec(
                    type="string_list", min=1, max=6, required=required, default=default,
                )
                with patch.object(adapter, "get_registry", return_value=registry):
                    model = adapter.get_model(LAYERS)
                    self.assertEqual(model["studio_exposed"], exposed)
                    graph_keys = {model["key"] for model in GraphNodeRegistry()._graph_supported_models()}
                    self.assertEqual(LAYERS in graph_keys, exposed)

    def test_validation_errors_withhold_one_card_without_breaking_the_catalog(self):
        from kie_api.registry.models import OptionSpec
        registry = copy.deepcopy(adapter.get_registry())
        # Layer descriptions now have a working control. Exercise the fallback
        # guard with a genuinely unsupported optional future control instead.
        registry.model_specs[LAYERS].options["future_targets"] = OptionSpec(type="string_list", required=False)
        errors = importlib.import_module("kie_api.exceptions")
        validate = adapter.validate_request

        for error_type in (ValueError, errors.RequestNormalizationError, errors.SpecValidationError):
            def fail_candidate(request, error_type=error_type):
                if request["model_key"] == LAYERS:
                    raise error_type("private validation failure")
                return validate(request)

            with self.subTest(error_type=error_type), patch.object(adapter, "get_registry", return_value=registry), patch.object(adapter, "validate_request", side_effect=fail_candidate):
                models = {model["key"]: model for model in adapter.list_models()}
                self.assertEqual(len(models), 28)
                self.assertFalse(models[LAYERS]["studio_exposed"])
                self.assertIn("controls", models[LAYERS]["studio_hidden_reason"])
                self.assertNotIn("private validation failure", models[LAYERS]["studio_hidden_reason"])
                expected_unaffected = {**self.models["kling-3.0-motion"], "kie_spec_version": adapter._registry_spec_version()}
                self.assertEqual(models["kling-3.0-motion"], expected_unaffected)
                graph_keys = {model["key"] for model in GraphNodeRegistry()._graph_supported_models()}
                self.assertNotIn(LAYERS, graph_keys)
                self.assertIn("nano-banana-pro", graph_keys)
                self.assertEqual(adapter.model_diagnostics()["kie_models_total"], 28)

    def test_graph_cannot_restore_nano_banana_pro_with_missing_required_controls(self):
        from kie_api.registry.models import OptionSpec
        registry = copy.deepcopy(adapter.get_registry())
        registry.model_specs["nano-banana-pro"].options["future_targets"] = OptionSpec(
            type="string_list", min=1, max=6, required=True,
        )
        with patch.object(adapter, "get_registry", return_value=registry):
            self.assertFalse(adapter.get_model("nano-banana-pro")["studio_exposed"])
            graph_keys = {model["key"] for model in GraphNodeRegistry()._graph_supported_models()}
            self.assertNotIn("nano-banana-pro", graph_keys)
            self.assertIn(LAYERS, graph_keys)

    def test_unknown_graph_types_are_not_misrepresented_as_text(self):
        for option_type in ("string_list", "future_object", "future_media"):
            with self.subTest(option_type=option_type):
                self.assertIsNone(graph_field_from_model_option("future", {"type": option_type}))
        self.assertEqual(graph_field_from_model_option("style", {"type": "string"}).type, "text")

    def test_all_28_models_have_local_pricing_coverage(self):
        snapshot = adapter.pricing_snapshot()
        priced = {rule["model_key"] for rule in snapshot["rules"]}
        self.assertEqual(len(self.models), 28)
        self.assertFalse(set(self.models) - priced)

    def test_required_price_examples_without_fetch_or_submit(self):
        cases = (
            (LAYERS, {"resolution": "1K", "num_layers": "auto"}, 24),
            (LAYERS, {"resolution": "2K", "num_layers": 5}, 30),
            (SEGMENT, {"resolution": "4K", "objects": ["mug", "ball"]}, 18),
            ("nano-banana-3-upscale", {"resolution": "8K"}, 18),
        )
        for key, options, expected in cases:
            with self.subTest(key=key, options=options):
                estimate = adapter.estimate_request_cost({
                    "model_key": key, "options": options,
                    "images": ["https://example.invalid/source.png"],
                    "enhance": False, "prompt_policy": "off",
                })
                self.assertEqual(estimate["estimated_credits"], expected)


if __name__ == "__main__":
    unittest.main(verbosity=2)
