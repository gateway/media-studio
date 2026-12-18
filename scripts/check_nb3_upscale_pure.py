#!/usr/bin/env python3
"""NB3-04 checks: memory-only, no pytest collection, databases, network or uploads."""
from __future__ import annotations

import copy
import importlib
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
setup_pure_check = importlib.import_module("pure_check_bootstrap").setup_pure_check

prohibit_io = setup_pure_check("NB3 upscale")

adapter = importlib.import_module("app.kie_adapter")
graph = importlib.import_module("app.graph.registry")
schemas = importlib.import_module("app.graph.schemas")
executor = importlib.import_module("app.graph.executors.kie_model")
GraphExecutionContext = importlib.import_module("app.graph.executors.base").GraphExecutionContext
pricing = importlib.import_module("app.graph.pricing")
KEY = "nano-banana-3-upscale"
SOURCE = "https://tempfile.redpandaai.co/source.png"
READY = {"ready", "ready_with_defaults", "ready_with_warning"}


def request(**kwargs):
    return {"model_key": KEY, "images": [SOURCE], "enhance": False, "prompt_policy": "off", **kwargs}


class UpscaleContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        adapter.get_registry()

    def test_known_promptless_card_is_exposed_and_unknown_empty_card_is_still_hidden(self):
        model = adapter.get_model(KEY)
        self.assertEqual(model["raw"]["prompt"]["default_profile_keys_by_input_pattern"], {})
        self.assertEqual(model["input_patterns"], ["single_image"])
        self.assertTrue(model["studio_exposed"])
        self.assertFalse(model["supports_output_count"])
        unknown = copy.deepcopy(adapter.get_registry().get_model(KEY))
        unknown.key = "unknown-empty-card"
        self.assertEqual(adapter._input_patterns_for_spec(unknown), [])
        candidate = adapter._enrich_model_item(adapter._base_model_item(unknown), "in-memory")
        self.assertFalse(candidate["studio_exposed"])
        with patch.object(adapter, "list_models", return_value=[candidate]):
            self.assertEqual(graph.GraphNodeRegistry()._graph_supported_models(), [])

    def test_single_source_promptless_validation_and_card_options(self):
        self.assertIn(adapter.validate_request(request())["state"], READY)
        for overrides in ({"images": []}, {"images": [SOURCE, SOURCE]}, {"videos": ["https://example.invalid/a.mp4"]},
                          {"audios": ["https://example.invalid/a.mp3"]}, {"prompt": "invented prompt"},
                          {"images": ["https://example.invalid/source.webp"]}, {"options": {"resolution": "1K"}},
                          {"options": {"aspect_ratio": "1:1"}}, {"options": {"output_format": "gif"}}):
            with self.subTest(overrides=overrides):
                self.assertNotIn(adapter.validate_request(request(**overrides))["state"], READY)
        options = {row["key"]: row for row in adapter.get_model(KEY)["studio_dynamic_options"]}
        self.assertEqual(set(options), {"resolution", "output_format"})
        self.assertEqual(options["resolution"]["default"], "2K")
        self.assertEqual(options["resolution"]["allowed"], ["2K", "4K", "8K"])
        self.assertEqual(options["output_format"]["allowed"], ["auto", "jpeg", "png", "webp"])
        for resolution in options["resolution"]["allowed"]:
            for output_format in options["output_format"]["allowed"]:
                self.assertIn(adapter.validate_request(request(options={"resolution": resolution, "output_format": output_format}))["state"], READY)

    def test_actual_pixels_size_and_format_are_validated_without_files(self):
        from PIL import Image
        # Mock only file inspection. The SDK executes its actual pixel/format rules.
        cases = [(16, 16, True), (128, 16, True), (16, 128, True), (16384, 4096, True), (8192, 8192, True),
                 (15, 16, False), (16385, 4096, False), (8193, 8192, False), (129, 16, False), (16, 129, False)]
        for width, height, valid in cases:
            image = Image.new("RGB", (16, 16))
            image.format = "PNG"
            image._size = (width, height)
            with self.subTest(size=(width, height)), \
                 patch("pathlib.Path.is_file", return_value=True), patch("pathlib.Path.stat", return_value=SimpleNamespace(st_size=50 * 1024**2)), \
                 patch("PIL.Image.open", return_value=image):
                result = adapter.validate_request(request(images=[{"path": "/nb3-memory/source.png"}]))
                self.assertEqual(result["state"] in READY, valid, result)
        for image_format, size, valid in (("PNG", 50 * 1024**2 + 1, False), ("WEBP", 1024, False), ("JPEG", 1024, True)):
            image = Image.new("RGB", (32, 32))
            image.format = image_format
            with patch("pathlib.Path.is_file", return_value=True), patch("pathlib.Path.stat", return_value=SimpleNamespace(st_size=size)), patch("PIL.Image.open", return_value=image):
                self.assertEqual(adapter.validate_request(request(images=[{"path": "/nb3-memory/source.png"}]))["state"] in READY, valid)

    def test_prepared_payload_has_no_prompt_or_ratio_and_preserves_single_source(self):
        api = adapter.get_kie_module()
        upload = importlib.import_module("kie_api.clients.upload").UploadClient
        with patch.object(upload, "upload_from_url", side_effect=prohibit_io), patch.object(upload, "upload_file_stream", side_effect=prohibit_io):
            prepared = adapter.prepare_request_for_submission(request())
            payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())
        self.assertEqual(payload["input"], {"image_url": SOURCE, "resolution": "2K", "output_format": "auto"})
        self.assertEqual(prepared["upload_results"], [])
        self.assertFalse(prepared.get("prompt"))

    def test_graph_definition_preparation_and_output_are_promptless_single_image(self):
        definition = graph.GraphNodeRegistry()._kie_model_definition(adapter.get_model(KEY))
        self.assertEqual(definition.category, "Models/Image")
        self.assertEqual(definition.source["output_media_type"], "image")
        self.assertEqual([field.id for field in definition.fields], ["resolution", "output_format"])
        source, = definition.ports["inputs"]
        self.assertEqual((source.id, source.label, source.type, source.required, source.min, source.max, source.array),
                         ("image_refs", "Source image", "image", True, 1, 1, False))
        self.assertEqual([port.type for port in definition.ports["outputs"]], ["image", "job"])
        self.assertEqual(definition.limits["output_count"], {"default": 1, "max": 1})
        fields = {field.id: field for field in definition.fields}
        self.assertEqual(fields["output_format"].label, "File format")
        self.assertEqual(fields["output_format"].options[0], {"value": "auto", "label": "Auto"})
        node = schemas.GraphWorkflowNode(id="upscale", type=definition.type, fields={"resolution": "4K", "output_format": "png"})
        workflow = schemas.GraphWorkflow(name="Memory proof", nodes=[node], edges=[schemas.GraphWorkflowEdge(
            id="image-edge", source="source", target=node.id, source_port="image", target_port="image_refs")])
        restored = schemas.GraphWorkflow.model_validate_json(workflow.model_dump_json())
        context = GraphExecutionContext(run_id="memory", workflow=restored, edge_outputs={"image-edge": [
            schemas.GraphOutputRef(kind="reference_media", media_type="image", reference_id="source-ref")]})
        with patch.object(executor.registry, "get_definition", return_value=definition):
            prepared = executor.KieModelExecutor().prepare_request(restored.nodes[0], context)
            output = executor.completed_kie_job_outputs(node=node, job={"job_id": "memory-job"},
                assets=[{"asset_id": "enlarged", "generation_kind": "image"}], batch_id="memory-batch")
        self.assertEqual(prepared.prompt, "")
        self.assertEqual(prepared.task_mode, "image_edit")
        self.assertEqual(prepared.output_count, 1)
        self.assertEqual(prepared.images[0].reference_id, "source-ref")
        self.assertNotIn("aspect_ratio", prepared.options)
        self.assertEqual(len(output["image"]), 1)
        self.assertEqual(output["image"][0].asset_id, "enlarged")
        self.assertEqual(output["image"][0].media_type, "image")

    def test_composer_and_graph_estimate_6_9_18_credits_for_one_output(self):
        definition = graph.GraphNodeRegistry()._kie_model_definition(adapter.get_model(KEY))
        for resolution, credits in (("2K", 6), ("4K", 9), ("8K", 18)):
            with self.subTest(resolution=resolution):
                self.assertEqual(adapter.estimate_request_cost(request(options={"resolution": resolution}))["estimated_credits"], credits)
                node = schemas.GraphWorkflowNode(id="upscale", type=definition.type, fields={"resolution": resolution, "output_count": 6})
                workflow = schemas.GraphWorkflow(name="Memory estimate", nodes=[node])
                with patch.object(pricing, "_pricing_request_media", return_value={"images": [SOURCE], "videos": [], "audios": []}), \
                     patch.object(adapter, "estimate_request_cost", wraps=adapter.estimate_request_cost) as estimate:
                    result = pricing._estimate_model_node(workflow, node, definition, {definition.type: definition}, adapter.pricing_snapshot())
                self.assertFalse(estimate.call_args.args[0]["prompt"])
                self.assertEqual(result.output_count, 1)
                self.assertEqual(result.pricing_summary["total"]["estimated_credits"], credits)

    def test_existing_text_generation_still_requires_a_graph_prompt(self):
        definition = graph.GraphNodeRegistry()._kie_model_definition(adapter.get_model("nano-banana-pro"))
        node = schemas.GraphWorkflowNode(id="text", type=definition.type)
        context = GraphExecutionContext(run_id="memory", workflow=schemas.GraphWorkflow(name="Memory", nodes=[node]))
        with patch.object(executor.registry, "get_definition", return_value=definition):
            with self.assertRaisesRegex(ValueError, "prompt is required"):
                executor.KieModelExecutor().prepare_request(node, context)


if __name__ == "__main__":
    unittest.main(verbosity=2)
