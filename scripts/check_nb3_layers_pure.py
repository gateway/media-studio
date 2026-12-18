#!/usr/bin/env python3
"""NB3-05 input/pricing checks; read-only fixtures and in-memory boundaries only."""
from __future__ import annotations

import importlib
import json
import runpy
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[1]
# Reuse the reviewed no-write/no-network/no-database audit guards.
memory = runpy.run_path(str(ROOT / "scripts/check_nb3_results_pure.py"))
adapter = memory["layers"].kie_adapter
graph = importlib.import_module("app.graph.registry")
schemas = memory["schemas"]
executor = memory["kie_model"]
GraphExecutionContext = importlib.import_module("app.graph.executors.base").GraphExecutionContext
pricing = importlib.import_module("app.graph.pricing")
policy = importlib.import_module("app.service_preset_validation")
requests = importlib.import_module("app.schemas")
KEY = "nano-banana-3-layer-decomposition"
SOURCE = "https://tempfile.redpandaai.co/source.png"
READY = {"ready", "ready_with_defaults", "ready_with_warning"}


def request(**values):
    return {"model_key": KEY, "images": [SOURCE], "enhance": False, "prompt_policy": "off", **values}


class LayerInputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = adapter.get_model(KEY)
        cls.definition = graph.GraphNodeRegistry()._kie_model_definition(cls.model)

    def test_card_drives_ordered_list_labels_limits_and_choices(self):
        self.assertTrue(self.model["studio_exposed"])
        self.assertFalse(self.model["supports_output_count"])
        options = {row["key"]: row for row in self.model["studio_dynamic_options"]}
        self.assertEqual(options["num_layers"]["label"], "Layers")
        self.assertEqual(options["num_layers"]["allowed"], ["auto", 3, 4, 5, 6])
        self.assertEqual(options["layer_prompts"]["type"], "string_list")
        self.assertEqual(options["layer_prompts"]["ui_item_labels"], ["Background"])
        self.assertEqual([options["layer_prompts"][key] for key in ("min", "max", "max_chars")], [3, 6, 500])

    def test_new_character_limit_metadata_does_not_change_other_model_cards(self):
        for model in adapter.list_models():
            if model["key"] in {KEY, "nano-banana-3-segment"}:
                continue
            with self.subTest(model=model["key"]):
                self.assertTrue(all("max_chars" not in option for option in model["studio_dynamic_options"]))
        fields = graph.GraphNodeRegistry()._kie_model_definition(adapter.get_model("nano-banana-pro")).model_dump(mode="json")["fields"]
        self.assertTrue(all("max_chars" not in field and "item_labels" not in field for field in fields))

    def test_optional_prompt_and_auto_count_validate_without_descriptions(self):
        for prompt in ("", "Separate the scene.", "x" * 2000):
            self.assertIn(adapter.validate_request(request(prompt=prompt))["state"], READY)
        self.assertNotIn(adapter.validate_request(request(prompt="x" * 2001))["state"], READY)

    def test_invalid_lists_and_mismatched_counts_are_rejected_before_prepare(self):
        cases = [[], ["background", "cup"], ["object"] * 7,
                 ["background", "", "ball"], ["background", " " * 2, "ball"],
                 ["background", "x" * 501, "ball"], "background,cup,ball"]
        for descriptions in cases:
            with self.subTest(descriptions=descriptions):
                self.assertNotIn(adapter.validate_request(request(options={"layer_prompts": descriptions}))["state"], READY)
        self.assertNotIn(adapter.validate_request(request(options={"num_layers": 5, "layer_prompts": ["room", "cup", "ball"]}))["state"], READY)

    def test_source_formats_count_and_media_types_use_sdk_rules(self):
        for values in ({"images": []}, {"images": [SOURCE, SOURCE]}, {"images": ["https://example.invalid/source.webp"]},
                       {"videos": ["https://example.invalid/clip.mp4"]}, {"audios": ["https://example.invalid/song.mp3"]}):
            with self.subTest(values=values):
                self.assertNotIn(adapter.validate_request(request(**values))["state"], READY)

    def test_prepared_provider_payload_keeps_order_and_omits_absent_descriptions(self):
        api = adapter.get_kie_module()
        upload = importlib.import_module("kie_api.clients.upload").UploadClient
        for descriptions in (None, ["room", "mug", "ball"]):
            options = {"num_layers": "auto", "resolution": "1K"}
            if descriptions is not None:
                options["layer_prompts"] = descriptions
            with patch.object(upload, "upload_from_url", side_effect=memory["prohibit_io"]), patch.object(upload, "upload_file_stream", side_effect=memory["prohibit_io"]):
                prepared = adapter.prepare_request_for_submission(request(options=options))
                payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())
            self.assertEqual(prepared["upload_results"], [])
            if descriptions is None:
                self.assertNotIn("layer_prompts", payload["input"])
            else:
                self.assertEqual(payload["input"]["layer_prompts"], descriptions)
            self.assertFalse(payload["input"].get("prompt"))

    def test_graph_field_contract_and_workflow_json_roundtrip(self):
        fields = {field.id: field for field in self.definition.fields}
        self.assertEqual(fields["prompt"].label, "Prompt (optional)")
        self.assertEqual(fields["prompt"].max_chars, 2000)
        self.assertFalse(fields["prompt"].required)
        self.assertEqual(fields["layer_prompts"].type, "string_list")
        self.assertEqual(fields["layer_prompts"].max_chars, 500)
        self.assertEqual(fields["layer_prompts"].item_labels, ["Background"])
        image = next(port for port in self.definition.ports["inputs"] if port.id == "image_refs")
        self.assertEqual((image.label, image.min, image.max, image.array), ("Source image", 1, 1, False))
        node = schemas.GraphWorkflowNode(id="layers", type=self.definition.type, fields={"num_layers": 3, "layer_prompts": ["room", "mug", "ball"]})
        workflow = schemas.GraphWorkflow(name="Memory layers", nodes=[node], edges=[schemas.GraphWorkflowEdge(
            id="source", source="input", target=node.id, source_port="image", target_port="image_refs")])
        restored = schemas.GraphWorkflow.model_validate_json(workflow.model_dump_json())
        context = GraphExecutionContext(run_id="memory", workflow=restored, edge_outputs={"source": [
            schemas.GraphOutputRef(kind="reference_media", media_type="image", reference_id="source-ref")]})
        with patch.object(executor.registry, "get_definition", return_value=self.definition):
            prepared = executor.KieModelExecutor().prepare_request(restored.nodes[0], context)
        self.assertEqual(prepared.prompt, "")
        self.assertEqual(prepared.output_count, 1)
        self.assertEqual(prepared.options["layer_prompts"], ["room", "mug", "ball"])
        self.assertEqual(prepared.images[0].reference_id, "source-ref")

    def test_studio_and_graph_totals_are_per_set_without_double_multiplication(self):
        snapshot = adapter.pricing_snapshot()
        cases = [({"resolution": "1K", "num_layers": "auto"}, 24),
                 ({"resolution": "1K", "num_layers": 3}, 12),
                 ({"resolution": "2K", "num_layers": 5}, 30),
                 ({"resolution": "2K", "layer_prompts": ["room", "cup", "ball", "chair", "table"]}, 30)]
        for options, credits in cases:
            with self.subTest(options=options):
                self.assertEqual(adapter.estimate_request_cost(request(options=options), snapshot=snapshot)["estimated_credits"], credits)
                node = schemas.GraphWorkflowNode(id="layers", type=self.definition.type, fields={**options, "output_count": 6})
                workflow = schemas.GraphWorkflow(name="Memory estimate", nodes=[node])
                with patch.object(pricing, "_pricing_request_media", return_value={"images": [{"url": SOURCE}], "videos": [], "audios": []}):
                    result = pricing._estimate_model_node(workflow, node, self.definition, {}, snapshot)
                self.assertEqual(result.output_count, 1)
                self.assertEqual(result.pricing_summary["total"]["estimated_credits"], credits)

    def test_service_rejects_multiple_operations_before_queue_database_access(self):
        request_model = requests.ValidateRequest(model_key=KEY, output_count=2)
        with patch.object(policy.store, "get_model_queue_policy", side_effect=memory["prohibit_io"]):
            with self.assertRaisesRegex(policy.ServiceError, "one layer set"):
                policy._enforce_output_count_policy(request_model)

    def test_auto_estimate_reconciles_returned_count_and_reported_cost_after_reload(self):
        replay = memory["Replay"]()
        replay.job["preflight_json"] = {"pricing_summary": {"total": {"estimated_credits": 24}}}
        replay.status["raw_response"] = {"data": {"creditsConsumed": 12}}
        replay.run()
        group = json.loads(json.dumps(replay.group))
        self.assertEqual(group["usage"], {"estimated_images": 6, "returned_images": 3, "estimated_credits": 24, "reported_credits": 12})
        for asset in replay.assets.values():
            self.assertEqual(asset["payload_json"]["graph"]["output_metadata"]["result_group"]["usage"], group["usage"])

    def test_workflow_rejects_layer_errors_before_any_executor_can_run(self):
        validator = importlib.import_module("app.graph.validator")
        normalization = importlib.import_module("app.graph.normalization")
        source = schemas.GraphNodeDefinition(type="memory.source", title="Source", category="Memory", ports={"inputs": [], "outputs": [schemas.GraphNodePort(id="image", label="Image", type="image")]})
        sink = schemas.GraphNodeDefinition(type="memory.sink", title="Sink", category="Memory", ports={"inputs": [schemas.GraphNodePort(id="image", label="Image", type="image")], "outputs": []})
        definitions = {source.type: source, sink.type: sink, self.definition.type: self.definition}
        cases = [({"num_layers": "auto"}, True), ({"num_layers": 3, "layer_prompts": ["room", "cup", "ball"]}, True),
                 ({"num_layers": 4, "layer_prompts": ["room", "cup", "ball"]}, False),
                 ({"layer_prompts": ["room", "", "ball"]}, False), ({"layer_prompts": ["room", "cup"]}, False),
                 ({"layer_prompts": ["room"] * 7}, False), ({"layer_prompts": ["room", "x" * 501, "ball"]}, False)]
        for fields, valid in cases:
            node = schemas.GraphWorkflowNode(id="layers", type=self.definition.type, fields=fields)
            workflow = schemas.GraphWorkflow(name="Memory pre-execution", nodes=[schemas.GraphWorkflowNode(id="source", type=source.type), node, schemas.GraphWorkflowNode(id="sink", type=sink.type)], edges=[
                schemas.GraphWorkflowEdge(id="input", source="source", target="layers", source_port="image", target_port="image_refs"),
                schemas.GraphWorkflowEdge(id="output", source="layers", target="sink", source_port="image", target_port="image")])
            with self.subTest(fields=fields), patch.object(validator.registry, "definitions_by_type", return_value=definitions), \
                 patch.object(normalization, "prompt_recipe_catalog", return_value=[]), patch.object(normalization, "media_preset_catalog", return_value=[]):
                result = validator.validate_workflow(workflow)
            self.assertEqual(result.valid, valid, result.errors)
            if not valid:
                issues = [error for error in result.errors if error.code == "invalid_layer_settings"]
                self.assertTrue(issues)
                self.assertTrue(all("layer_prompts" not in error.message and "num_layers" not in error.message for error in issues))

    def test_asset_response_keeps_the_compact_layer_label_and_original_empty_prompt(self):
        record = requests.AssetRecord(asset_id="ball", job_id="set", generation_kind="image", model_key=KEY,
            status="completed", created_at="2026-12-13", display_label="Ball", prompt_summary="")
        response = requests.AssetListResponse(items=[record]).model_dump(mode="json")
        self.assertEqual(response["items"][0]["display_label"], "Ball")
        self.assertEqual(response["items"][0]["prompt_summary"], "")

    def test_unknown_reported_cost_is_not_invented_from_image_count(self):
        replay = memory["Replay"]()
        replay.run()
        self.assertIsNone(replay.group["usage"]["reported_credits"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
