#!/usr/bin/env python3
"""NB3-06: intercepted in-memory images/uploads/results; no DB/network/pytest."""
from contextlib import contextmanager
from collections import defaultdict
from io import BytesIO
from pathlib import Path
import importlib
import runpy
import unittest
from unittest.mock import patch

from PIL import Image

memory_base = runpy.run_path(str(Path(__file__).with_name("check_nb3_masks_pure.py")), run_name="segment_base")
base = memory_base["base"]
adapter = base["adapter"]
segment = importlib.import_module("app.nb3_segment")
KEY = segment.SEGMENT_MODEL
HOST = base["HOST"]
READY = base["READY"]
OVERLAY_PATH = str(segment.settings.data_root / segment.DRAFT_DIRECTORY / "memory" / "marks.png")


def request(**kwargs):
    return {"model_key": KEY, "images": [HOST + "source.png"], "enhance": False, "prompt_policy": "off", **kwargs}


def files():
    memory = memory_base["MemoryFiles"]()
    # Path.resolve checks the root's metadata; intercept it with the image store.
    memory.files[str(segment.settings.data_root.resolve())] = b""
    overlay = Image.new("RGBA", (5, 8))
    overlay.putpixel((1, 1), (30, 50, 255, 255))
    memory.files["/nb3-proof/marks.png"] = memory_base["png_bytes"](overlay)
    memory.files[OVERLAY_PATH] = memory_base["png_bytes"](overlay)
    return memory


def local_request(**kwargs):
    return request(images=[{"path": "/nb3-proof/source.png"}, {"path": "/nb3-proof/marks.png", "role": "markup"}], **kwargs)


def overlay_request(**kwargs):
    return request(images=[{"path": "/nb3-proof/source.png"}, {"path": OVERLAY_PATH, "role": "markup"}], **kwargs)


@contextmanager
def segment_upload_spy(memory, assert_marked):
    api = adapter.get_kie_module()
    upload_client = importlib.import_module("kie_api.clients.upload").UploadClient
    uploaded = []

    def upload(path, **kwargs):
        uploaded.append(str(path))
        if str(path).endswith("marked.png"):
            with Image.open(BytesIO(memory.files[str(path)])) as image:
                assert_marked(image)
        return api.UploadResult(success=True, file_url=HOST + Path(path).name, mime_type="image/png")

    with memory.patches(), patch.object(segment, "TemporaryDirectory") as directory, patch.object(upload_client, "upload_file_stream", side_effect=upload), patch.object(upload_client, "upload_from_url", side_effect=AssertionError("No network")):
        directory.return_value.__enter__.return_value = "/nb3-proof/upload"
        yield uploaded


class SegmentContracts(unittest.TestCase):
    def test_prompt_alone_empty_seven_blank_long_and_placement_fail(self):
        self.assertNotIn(adapter.validate_request(request(prompt="Cut out the mug"))["state"], READY)
        for objects in ([], ["mug"] * 7, [" "], ["x" * 201], "mug,ball"):
            self.assertNotIn(adapter.validate_request(request(options={"objects": objects}))["state"], READY)
        for placement in ("original", "centered"):
            self.assertIn(adapter.validate_request(request(options={"objects": ["mug"], "placement": placement}))["state"], READY)
        self.assertNotIn(adapter.validate_request(request(options={"objects": ["mug"], "placement": "random"}))["state"], READY)
        self.assertNotIn(adapter.validate_request(request(prompt="x" * 501, options={"objects": ["mug"]}))["state"], READY)

    def test_names_marks_or_both_price_and_prepare_in_order(self):
        api = adapter.get_kie_module()
        for objects in (None, ["ball", "mug"]):
            options = {"resolution": "4K", "placement": "centered", "marked_image_url": HOST + "marked.png"}
            if objects is not None:
                options["objects"] = objects
            raw = request(options=options)
            self.assertIn(adapter.validate_request(raw)["state"], READY)
            self.assertEqual(adapter.estimate_request_cost(raw)["estimated_credits"], 18 if objects else 9)
            prepared = adapter.prepare_request_for_submission(raw)
            payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())["input"]
            self.assertEqual(payload["placement"], "centered")
            self.assertEqual(payload.get("objects"), objects)
            self.assertEqual(payload["marked_image_url"], HOST + "marked.png")
        self.assertIn(adapter.validate_request(request(options={"objects": ["mug"]}))["state"], READY)

    def test_oriented_marked_copy_preserves_clean_pixels_and_rejects_wrong_size(self):
        memory = files()
        before = dict(memory.files)
        with memory.patches():
            mapped, mark = segment.split_segment_request(overlay_request())
            png = segment.marked_png(mark, mapped["images"])
            with Image.open(BytesIO(png)) as marked:
                self.assertEqual(marked.size, (5, 8))
                self.assertEqual(marked.getpixel((1, 1)), (255, 0, 0, 255))
                self.assertEqual(marked.getpixel((2, 3)), (0, 0, 128, 255))
            self.assertIn(adapter.validate_request(overlay_request())["state"], READY)
        self.assertEqual(memory.files, before)
        memory.files[OVERLAY_PATH] = memory_base["png_bytes"](Image.new("RGBA", (8, 5)))
        with memory.patches():
            result = adapter.validate_request(overlay_request())
            self.assertNotIn(result["state"], READY)
            self.assertIn("dimensions", str(result["impossible_inputs"]))

    def test_studio_overlay_provenance_survives_retention_and_retry(self):
        adapter.validate_request(request(options={"objects": ["mug"]}))
        memory = files()
        retained = str(segment.settings.data_root / segment.JOB_INPUT_DIRECTORY / "retained.png")
        memory.files[retained] = memory.files[OVERLAY_PATH]
        MediaRefInput = importlib.import_module("app.schemas").MediaRefInput
        service = importlib.import_module("app.service")
        for path in (OVERLAY_PATH, retained):
            # Retry uses the existing media schema and ref mapper. Provenance
            # remains the owned input path; no new saved/API field is required.
            ref = service._ref_to_kie(MediaRefInput(path=path, role="markup").model_dump())
            raw = request(images=[{"path": "/nb3-proof/source.png"}, ref])
            with memory.patches():
                validation = adapter.validate_request(raw)
                self.assertIn(validation["state"], READY)
                mapped, mark = segment.split_segment_request(validation["normalized_request"])
                png = segment.marked_png(mark, mapped["images"])
                with Image.open(BytesIO(png)) as image:
                    self.assertEqual(image.getpixel((1, 1)), (255, 0, 0, 255))
                    self.assertEqual(image.getpixel((2, 3)), (0, 0, 128, 255))

    def test_transparent_full_marked_png_keeps_scene_pixels_and_alpha_through_upload(self):
        adapter.validate_request(request(options={"objects": ["mug"]}))
        memory = files()
        full = Image.new("RGBA", (5, 8), "navy")
        full.putpixel((1, 1), (255, 0, 0, 255))
        full.putpixel((4, 7), (10, 20, 30, 0))
        full.putpixel((3, 6), (40, 50, 60, 128))
        memory.files["/nb3-proof/marks.png"] = memory_base["png_bytes"](full)
        before = dict(memory.files)
        with memory.patches():
            validation = adapter.validate_request(local_request())
            self.assertIn(validation["state"], READY)
            mapped, mark = segment.split_segment_request(validation["normalized_request"])
            png = segment.marked_png(mark, mapped["images"])
            with Image.open(BytesIO(png)) as marked:
                self.assertEqual(marked.getpixel((2, 3)), (0, 0, 128, 255))
                self.assertEqual(marked.tobytes(), full.tobytes())
        self.assertEqual(memory.files, before)
        api = adapter.get_kie_module()
        def assert_marked(image):
            self.assertEqual(image.tobytes(), full.tobytes())
        with segment_upload_spy(memory, assert_marked) as uploaded:
            prepared = adapter.prepare_request_for_submission(validation["normalized_request"])
        self.assertEqual(len(uploaded), 2)
        payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())["input"]
        self.assertEqual(payload["marked_image_url"], HOST + "marked.png")

    def test_full_jpeg_format_size_and_blank_overlay_are_checked_before_upload(self):
        from types import SimpleNamespace
        memory = files()
        full = Image.new("RGB", (5, 8), "navy")
        full.putpixel((1, 1), (255, 0, 0))
        buffer = BytesIO()
        full.save(buffer, format="JPEG")
        memory.files["/nb3-proof/marks.png"] = buffer.getvalue()
        with memory.patches():
            self.assertIn(adapter.validate_request(local_request())["state"], READY)
        rotated = Image.new("RGB", (8, 5), "navy")
        exif = rotated.getexif()
        exif[274] = 6
        rotated_bytes = BytesIO()
        rotated.save(rotated_bytes, format="JPEG", exif=exif)
        memory.files["/nb3-proof/marks.png"] = rotated_bytes.getvalue()
        with memory.patches():
            self.assertIn(adapter.validate_request(local_request())["state"], READY)
        with patch.object(Path, "stat", return_value=SimpleNamespace(st_size=segment.MAX_MARKED_BYTES + 1)):
            with self.assertRaisesRegex(ValueError, "50 MB"):
                segment.marked_png({"path": "large.png"}, [{"path": "source.png"}])
        memory.files[OVERLAY_PATH] = memory_base["png_bytes"](Image.new("RGBA", (5, 8)))
        with memory.patches():
            self.assertNotIn(adapter.validate_request(overlay_request())["state"], READY)

    def test_full_graph_validation_accepts_either_selector_and_rejects_invalid_placement(self):
        schemas = importlib.import_module("app.graph.schemas")
        validator = importlib.import_module("app.graph.validator")
        normalization = importlib.import_module("app.graph.normalization")
        definition = base["GraphNodeRegistry"]()._kie_model_definition(adapter.get_model(KEY))
        source = schemas.GraphNodeDefinition(type="memory.source", title="Source", category="Memory", ports={"inputs": [], "outputs": [schemas.GraphNodePort(id="image", label="Image", type="image")]})
        sink = schemas.GraphNodeDefinition(type="memory.sink", title="Sink", category="Memory", ports={"inputs": [schemas.GraphNodePort(id="image", label="Image", type="image")], "outputs": []})
        definitions = {source.type: source, sink.type: sink, definition.type: definition}
        for fields, marked, valid in (({}, False, False), ({}, True, True), ({"objects": ["mug"]}, False, True),
                                      ({"objects": ["mug"], "placement": "wrong"}, True, False), ({"objects": []}, True, False)):
            node = schemas.GraphWorkflowNode(id="segment", type=definition.type, fields=fields)
            edges = [schemas.GraphWorkflowEdge(id="source", source="source", target="segment", source_port="image", target_port="image_refs"),
                     schemas.GraphWorkflowEdge(id="result", source="segment", target="sink", source_port="image", target_port="image")]
            if marked:
                edges.append(schemas.GraphWorkflowEdge(id="marks", source="source", target="segment", source_port="image", target_port="marked_image"))
            workflow = schemas.GraphWorkflow(name="Memory", nodes=[schemas.GraphWorkflowNode(id="source", type=source.type), node, schemas.GraphWorkflowNode(id="sink", type=sink.type)], edges=edges)
            with patch.object(validator.registry, "definitions_by_type", return_value=definitions), patch.object(normalization, "prompt_recipe_catalog", return_value=[]), patch.object(normalization, "media_preset_catalog", return_value=[]):
                result = validator.validate_workflow(workflow)
            self.assertEqual(result.valid, valid, result.errors)

    def test_upload_uses_separate_full_marked_copy_and_retained_normalized_request(self):
        memory = files()
        api = adapter.get_kie_module()
        def assert_marked(image):
            self.assertEqual(image.getpixel((1, 1)), (255, 0, 0, 255))
            self.assertEqual(image.getpixel((2, 3)), (0, 0, 128, 255))
        with segment_upload_spy(memory, assert_marked) as uploaded:
            validation = adapter.validate_request(overlay_request(options={"objects": ["mug", "ball"]}))
            self.assertIn(validation["state"], READY)
            normalized = validation["normalized_request"]
            self.assertNotIn("marked_image_url", normalized["options"])
            self.assertEqual(len(normalized["images"]), 2)
            self.assertIn(adapter.run_preflight(validation)["decision"], {"allow", "warn"})
            prepared = adapter.prepare_request_for_submission(normalized)
            payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())["input"]
        self.assertEqual(payload["image_url"], HOST + "source.png")
        self.assertEqual(payload["marked_image_url"], HOST + "marked.png")
        self.assertEqual(payload["objects"], ["mug", "ball"])
        self.assertEqual(len(uploaded), 2)
        self.assertEqual(len(prepared["upload_results"]), 2)

    def test_upload_spy_runs_independent_marked_pixel_and_alpha_assertions(self):
        memory = files()
        memory.files["/nb3-proof/upload/marked.png"] = memory_base["png_bytes"](Image.new("RGBA", (5, 8), (1, 2, 3, 255)))
        upload_client = importlib.import_module("kie_api.clients.upload").UploadClient
        def assert_pixel(image):
            self.assertEqual(image.getpixel((1, 1)), (255, 0, 0, 255))
        def assert_alpha(image):
            self.assertEqual(image.getpixel((4, 7))[3], 0)
        for assertion in (assert_pixel, assert_alpha):
            with segment_upload_spy(memory, assertion), self.assertRaises(AssertionError):
                upload_client.upload_file_stream("/nb3-proof/upload/marked.png")

    def test_graph_definition_selectors_validation_preparation_and_price(self):
        definition = base["GraphNodeRegistry"]()._kie_model_definition(adapter.get_model(KEY))
        ports = {port.id: port for port in definition.ports["inputs"]}
        self.assertEqual(ports["image_refs"].max, 1)
        self.assertFalse(ports["image_refs"].array)
        self.assertFalse(ports["marked_image"].array)
        self.assertEqual(ports["marked_image"].max, 1)
        self.assertNotIn("marked_image_url", [field.id for field in definition.fields])
        self.assertEqual(definition.limits["max_input_images"], 1)
        node = base["GraphWorkflowNode"](id="segment", type=definition.type, fields={"objects": ["ball", "mug"], "resolution": "4K", "placement": "original", "output_count": 6})
        edges = [base["GraphWorkflowEdge"](id=key, source=key, target=node.id, source_port="image", target_port=port) for key, port in (("source", "image_refs"), ("marks", "marked_image"))]
        workflow = base["GraphWorkflow"](name="Segment proof", nodes=[node], edges=edges)
        workflow = base["GraphWorkflow"].model_validate_json(workflow.model_dump_json())
        context = base["GraphExecutionContext"](run_id="memory", workflow=workflow, edge_outputs={key: [base["GraphOutputRef"](kind="reference_media", media_type="image", reference_id=key)] for key in ("source", "marks")})
        with patch.object(base["model_executor"].registry, "get_definition", return_value=definition):
            prepared = base["KieModelExecutor"]().prepare_request(workflow.nodes[0], context)
        self.assertEqual(prepared.prompt, "")
        self.assertEqual(prepared.options["objects"], ["ball", "mug"])
        self.assertEqual([(item.reference_id, item.role) for item in prepared.images], [("source", None), ("marks", "markup")])
        check = importlib.import_module("app.graph.segment_validation").validate_segment_settings
        for objects, marks, valid in ((None, 0, False), (None, 1, True), (["mug"], 0, True), ([], 1, False), (["mug"] * 7, 0, False)):
            node.fields = {} if objects is None else {"objects": objects}
            errors = []
            check(node, definition, defaultdict(int, {(node.id, "marked_image"): marks}), errors)
            self.assertEqual(not errors, valid)
        node.fields = {"objects": ["mug", "ball"], "resolution": "4K", "output_count": 6}
        pricing = importlib.import_module("app.graph.pricing")
        estimate = pricing._estimate_model_node(workflow, node, definition, {node.type: definition}, adapter.pricing_snapshot())
        self.assertEqual(estimate.pricing_summary["total"]["estimated_credits"], 18)

    def test_result_order_missing_middle_and_placement_never_make_a_layer_stack(self):
        replay_base = runpy.run_path(str(Path(__file__).with_name("check_nb3_results_pure.py")), run_name="segment_replay")
        for placement in ("original", "centered"):
            replay = replay_base["Replay"](missing=(1,))
            replay.job.update(model_key=KEY, resolved_options_json={"objects": ["mug", "ball", "chair"], "placement": placement})
            replay.inspect_original = lambda path: {"width": 256, "height": 256, "alpha": [0, 255]}
            replay.run()
            self.assertEqual(replay.group["kind"], "cutouts")
            self.assertFalse(replay.group["complete"])
            refs = importlib.import_module("app.graph.segment_outputs").segment_job_outputs(replay.job, list(reversed(list(replay.assets.values()))))
            self.assertEqual([ref.metadata["provider_ordinal"] for ref in refs], [0, 2])
            self.assertEqual([ref.metadata["cutout_label"].split(" · ")[0] for ref in refs], ["mug", "chair"])
            self.assertTrue(all(ref.metadata["placement"] == placement for ref in refs))
            self.assertTrue(all("layer_label" not in ref.metadata for ref in refs))
            artifacts = importlib.import_module("app.graph.artifacts")
            node = base["GraphWorkflowNode"](id="segment", type="model.kie.segment")
            saved = []
            def save_artifact(record, saved=saved):
                saved.append(record)
                return {"artifact_id": f"artifact-{len(saved)}"}
            with patch.object(artifacts.store, "create_graph_artifact", side_effect=save_artifact):
                artifacts.register_output_artifacts(workflow_id="memory", run_id="memory", node=node, outputs={"image": refs}, input_refs=[])
            self.assertEqual([record["output_index"] for record in saved], [0, 2])
            image_ops = importlib.import_module("app.graph.executors.image_ops")
            _, positions = image_ops._split_image_positions(refs, {"outputs": 3}, 6)
            self.assertEqual(sorted(positions), [0, 2])


if __name__ == "__main__":
    unittest.main(verbosity=2)
