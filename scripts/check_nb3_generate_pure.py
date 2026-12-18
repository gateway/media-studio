#!/usr/bin/env python3
"""NB3-02 in-memory checks. No pytest, app startup, databases, uploads or network.

Run with ../kie-ai/kie_codex_bootstrap/.venv/bin/python -B.
The imported NB3-01 harness prohibits database connections and network access.
"""
import importlib
import runpy
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

base = runpy.run_path(str(Path(__file__).with_name("check_nb3_catalog_pure.py")), run_name="nb3_checks")
adapter = base["adapter"]
GraphNodeRegistry = base["GraphNodeRegistry"]
graph_registry = importlib.import_module("app.graph.registry")
_graph_model_output_media_type = graph_registry._graph_model_output_media_type
graph_schemas = importlib.import_module("app.graph.schemas")
GraphWorkflow = graph_schemas.GraphWorkflow
GraphWorkflowNode = graph_schemas.GraphWorkflowNode
GraphWorkflowEdge = graph_schemas.GraphWorkflowEdge
GraphOutputRef = graph_schemas.GraphOutputRef
GraphExecutionContext = importlib.import_module("app.graph.executors.base").GraphExecutionContext
model_executor = importlib.import_module("app.graph.executors.kie_model")
KieModelExecutor = model_executor.KieModelExecutor
_select_task_mode = model_executor._select_task_mode
_estimate_model_node = importlib.import_module("app.graph.pricing")._estimate_model_node
references = importlib.import_module("app.still_image_references")
require_youtube_url = references.require_youtube_url
video_duration_from_asset = references.video_duration_from_asset

HOST = "https://tempfile.redpandaai.co/"
READY = {"ready", "ready_with_defaults", "ready_with_warning"}


def request(**kwargs):
    return {"model_key": "nano-banana-3", "prompt": "Keep the ordered subjects.",
            "enhance": False, "prompt_policy": "off", **kwargs}


class GenerateContracts(unittest.TestCase):
    def test_base_catalog_and_graph_are_still_image_contracts(self):
        model = adapter.get_model("nano-banana-3")
        self.assertTrue(model["studio_exposed"])
        controls = {row["key"]: row for row in model["studio_dynamic_options"]}
        self.assertNotIn("mask_url", controls)
        self.assertEqual(model["studio_image_guidance"], {"mask": [], "markup": []})
        self.assertEqual(len(controls["aspect_ratio"]["allowed"]), 15)
        self.assertEqual(controls["resolution"]["allowed"], ["1K", "2K", "4K", "8K"])
        self.assertEqual(controls["output_format"]["allowed"], ["auto", "jpeg", "png", "webp"])
        definition = GraphNodeRegistry()._kie_model_definition(model)
        self.assertEqual(definition.source["output_media_type"], "image")
        self.assertEqual(definition.limits["output_count"], {"default": 1, "max": 1})
        self.assertEqual([p.id for p in definition.ports["outputs"]], ["image", "job"])
        inputs = {p.id: p for p in definition.ports["inputs"]}
        self.assertEqual(inputs["image_refs"].max, 14)
        self.assertEqual(inputs["mask"].max, 1)
        self.assertFalse(inputs["mask"].array)
        self.assertEqual(inputs["video_refs"].max, 1)
        self.assertNotIn("mask_url", {field.id for field in definition.fields})
        self.assertIn("reference_video_url", {field.id for field in definition.fields})
        for model in adapter.list_models():
            if model["key"].startswith("seedance"):
                self.assertEqual(_graph_model_output_media_type(model), "video")

    def test_image_counts_and_prompt_limits(self):
        for count in (0, 1, 14, 15):
            result = adapter.validate_request(request(images=[HOST + f"{i}.png" for i in range(count)]))
            self.assertEqual(result["state"] in READY, count <= 14)
            if count <= 14:
                self.assertEqual(result["normalized_request"]["task_mode"], "image_edit" if count else "text_to_image")
        for prompt, valid in (("", False), ("x" * 20000, True), ("x" * 20001, False)):
            self.assertEqual(adapter.validate_request(request(prompt=prompt))["state"] in READY, valid)

    def test_all_ratio_tier_and_format_choices_come_from_the_card(self):
        spec = adapter.get_model("nano-banana-3")["raw"]
        for key in ("aspect_ratio", "resolution", "output_format", "background"):
            for choice in spec["options"][key]["allowed"]:
                with self.subTest(key=key, choice=choice):
                    self.assertIn(adapter.validate_request(request(options={key: choice}))["state"], READY)
        self.assertNotIn(adapter.validate_request(request(options={"resolution": "16K"}))["state"], READY)

    def test_background_and_input_format_compatibility_is_validated(self):
        for image_format in ("png", "jpeg", "webp", "gif"):
            for background in ("auto", "opaque", "transparent"):
                result = adapter.validate_request(request(images=[HOST + "source." + image_format], options={"background": background}))
                expected = image_format in {"png", "jpeg"} or (image_format == "webp" and background == "auto")
                self.assertEqual(result["state"] in READY, expected, (image_format, background))
        for output in ("auto", "png", "webp", "jpeg", "jpg"):
            self.assertEqual(adapter.validate_request(request(options={"background": "transparent", "output_format": output}))["state"] in READY,
                             output not in {"jpeg", "jpg"})

    def test_video_only_and_mixed_references_with_duration(self):
        for images in ([], [HOST + f"{i}.png" for i in range(14)]):
            for url in ("https://youtu.be/abcdefghijk", "https://www.youtube.com/watch?v=abcdefghijk"):
                result = adapter.validate_request(request(images=images, videos=[{"url": url}]))
                self.assertIn(result["state"], READY)
                self.assertEqual(result["normalized_request"]["task_mode"], "image_edit")
        for duration in (None, 0, 600, 601):
            for extension in ("mp4", "mov", "webm", "avi"):
                result = adapter.validate_request(request(videos=[{"url": HOST + "clip." + extension, "duration_seconds": duration}]))
                self.assertEqual(result["state"] in READY, duration == 600 and extension != "avi", (duration, extension))
        self.assertNotIn(adapter.validate_request(request(videos=[{"url": "https://youtu.be/abcdefghijk"}] * 2))["state"], READY)
        with self.assertRaises(ValueError):
            adapter.prepare_request_for_submission(request(videos=[{"url": HOST + "clip.mp4"}]))

    def test_size_limits_with_in_memory_image_and_file_metadata(self):
        from PIL import Image
        image = Image.new("RGB", (32, 32))
        image.format = "PNG"
        # SDK opens an in-memory projection; no file or fixture is created.
        for kind, megabytes in (("images", 50), ("videos", 100)):
            for excess in (0, 1):
                media = {"path": "/nb3-proof/source." + ("png" if kind == "images" else "mp4"), "duration_seconds": 5}
                with patch("pathlib.Path.is_file", return_value=True), patch("pathlib.Path.stat", return_value=SimpleNamespace(st_size=megabytes * 1024**2 + excess)), patch("PIL.Image.open", return_value=image):
                    self.assertEqual(adapter.validate_request(request(**{kind: [media]}))["state"] in READY, not excess)

    def test_preparation_preserves_order_and_one_still_payload_without_uploads(self):
        api = adapter.get_kie_module()
        images = [HOST + f"ordered-{i}.png" for i in (7, 3, 11)]
        upload = importlib.import_module("kie_api.clients.upload").UploadClient
        with patch.object(upload, "upload_from_url", side_effect=AssertionError("No uploads")), patch.object(upload, "upload_file_stream", side_effect=AssertionError("No uploads")):
            prepared = adapter.prepare_request_for_submission(request(images=images, videos=["https://youtu.be/abcdefghijk"], options={"output_format": "jpg"}))
            payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())
        self.assertEqual(payload["input"]["image_input"], images)
        self.assertEqual(payload["input"]["video_url"], "https://youtu.be/abcdefghijk")
        self.assertEqual(payload["input"]["output_format"], "jpg")
        self.assertEqual(prepared["upload_results"], [])
        validation = adapter.validate_request(request(options={"resolution": "1K"}))
        preflight = adapter.run_preflight(validation)
        self.assertEqual(preflight["estimated_cost"]["estimated_credits"], 4)

    def test_graph_round_trip_and_preparation_keep_incoming_edge_order(self):
        definition = GraphNodeRegistry()._kie_model_definition(adapter.get_model("nano-banana-3"))
        node = GraphWorkflowNode(id="nb3", type=definition.type, fields={"prompt": "Ordered references", "reference_video_url": "https://youtu.be/abcdefghijk"})
        workflow = GraphWorkflow(name="NB3 proof", nodes=[node], edges=[
            GraphWorkflowEdge(id=f"edge-{i}", source=f"source-{i}", target="nb3", source_port="image", target_port="image_refs") for i in (7, 3, 11)
        ])
        restored = GraphWorkflow.model_validate_json(workflow.model_dump_json())
        context = GraphExecutionContext(run_id="in-memory", workflow=restored, edge_outputs={
            f"edge-{i}": [GraphOutputRef(kind="reference_media", media_type="image", reference_id=f"ref-{i}")] for i in (7, 3, 11)
        })
        with patch("app.graph.executors.kie_model.registry.get_definition", return_value=definition):
            prepared = KieModelExecutor().prepare_request(restored.nodes[0], context)
        self.assertEqual([image.reference_id for image in prepared.images], ["ref-7", "ref-3", "ref-11"])
        self.assertEqual(prepared.videos[0].url, "https://youtu.be/abcdefghijk")
        self.assertEqual(prepared.task_mode, "image_edit")
        self.assertEqual(prepared.output_count, 1)
        self.assertNotIn("reference_video_url", prepared.options)
        self.assertEqual(_select_task_mode(["text_to_image", "image_edit"], output_media_type="image", has_images=False, has_videos=True, has_audios=False), "image_edit")

    def test_graph_estimate_counts_one_image_and_accepts_youtube_reference(self):
        definition = GraphNodeRegistry()._kie_model_definition(adapter.get_model("nano-banana-3"))
        node = GraphWorkflowNode(id="nb3", type=definition.type, fields={"prompt": "Still", "resolution": "1K", "output_count": 6, "reference_video_url": "https://youtu.be/abcdefghijk"})
        workflow = GraphWorkflow(name="Estimate", nodes=[node])
        estimate = _estimate_model_node(workflow, node, definition, {definition.type: definition}, adapter.pricing_snapshot())
        self.assertEqual(estimate.output_count, 1)
        self.assertEqual(estimate.task_mode, "image_edit")
        self.assertEqual(estimate.pricing_summary["total"]["estimated_credits"], 4)

    def test_invalid_youtube_link_returns_a_graph_warning_instead_of_failing_estimates(self):
        definition = GraphNodeRegistry()._kie_model_definition(adapter.get_model("nano-banana-3"))
        node = GraphWorkflowNode(id="nb3", type=definition.type, fields={"prompt": "Still", "reference_video_url": "bad link"})
        workflow = GraphWorkflow(name="Estimate", nodes=[node])
        estimate = _estimate_model_node(workflow, node, definition, {definition.type: definition}, adapter.pricing_snapshot())
        self.assertIn("invalid_video_reference", [warning.code for warning in estimate.warnings])

    def test_youtube_video_forms_reject_non_video_pages_even_with_duration(self):
        invalid = ("https://youtube.com/playlist?list=abc", "https://youtube.com/@creator", "https://youtube.com/channel/abc", "https://youtube.com/watch", "https://youtube.com/watch?v=", "https://youtu.be/short", "https://youtube.com/watch?v=abcdefghijk&v=12345678901", "https://youtube.com/watch?v=abcdefghijk&v=", "https://youtu.be//abcdefghijk")
        for url in invalid:
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    require_youtube_url(url)
                self.assertNotIn(adapter.validate_request(request(videos=[{"url": url, "duration_seconds": 5}]))["state"], READY)
        for url in ("https://youtu.be/abcdefghijk", "https://youtube.com/watch?v=abcdefghijk", "https://m.youtube.com/shorts/abcdefghijk", "https://youtube.com/embed/abcdefghijk", "https://youtube.com/live/abcdefghijk"):
            self.assertEqual(require_youtube_url(url), url)
            self.assertIn(adapter.validate_request(request(videos=[url]))["state"], READY)

    def test_youtube_links_and_generated_video_metadata(self):
        for url in ("https://youtube.com.evil.invalid/watch?v=x", "https://user@youtube.com/watch?v=x", "file:///clip.mp4", "https://youtube.com/"):
            with self.assertRaises(ValueError):
                require_youtube_url(url)
        self.assertEqual(video_duration_from_asset({"payload_json": {"outputs": [{"duration_seconds": 6}]}}), 6)


if __name__ == "__main__":
    unittest.main(verbosity=2)
