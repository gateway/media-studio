#!/usr/bin/env python3
"""NB3-03 isolated mask checks: bytes in memory, no database/network/pytest.

Run with ../kie-ai/kie_codex_bootstrap/.venv/bin/python -B.
Upload clients and temporary-file writes are intercepted, never performed.
"""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
import importlib
import runpy
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from PIL import Image

base = runpy.run_path(str(Path(__file__).with_name("check_nb3_generate_pure.py")), run_name="nb3_base")
adapter = base["adapter"]
request = base["request"]
HOST = base["HOST"]
READY = base["READY"]
masks = importlib.import_module("app.nb3_masks")
guidance = importlib.import_module("app.service_image_guidance")
ValidateRequest = importlib.import_module("app.schemas").ValidateRequest


def png_bytes(image, **kwargs):
    buffer = BytesIO()
    image.save(buffer, format="PNG", **kwargs)
    return buffer.getvalue()


def fixture():
    source = Image.new("RGB", (8, 5), "navy")
    source.putpixel((0, 0), (255, 0, 0))
    source.putpixel((7, 4), (0, 255, 0))
    exif = source.getexif()
    exif[274] = 6
    alpha = Image.new("RGBA", (5, 8), "white")
    alpha.putpixel((1, 1), (255, 255, 255, 0))  # Painted.
    alpha.putpixel((1, 2), (255, 255, 255, 255))  # Restored.
    alpha.putpixel((2, 2), (255, 255, 255, 128))  # Edge coverage.
    return {"/nb3-proof/source.png": png_bytes(source, exif=exif), "/nb3-proof/mask.png": png_bytes(alpha)}


def local_request(**kwargs):
    return request(images=[{"path": "/nb3-proof/source.png"}, {"path": "/nb3-proof/mask.png", "role": "mask"}], **kwargs)


class MemoryFiles:
    def __init__(self):
        self.files = fixture()
        self.open_image = Image.open

    def open(self, value, *args, **kwargs):
        if isinstance(value, (str, Path)):
            if str(value) not in self.files:
                raise AssertionError(f"Unexpected file access: {value}")
            value = BytesIO(self.files[str(value)])
        return self.open_image(value, *args, **kwargs)

    def write(self, path, value):
        self.files[str(path)] = value
        return len(value)

    def patches(self):
        from contextlib import ExitStack
        stack = ExitStack()
        stack.enter_context(patch("PIL.Image.open", side_effect=self.open))
        stack.enter_context(patch.object(Path, "stat", lambda path: SimpleNamespace(st_size=len(self.files[str(path)]), st_mtime_ns=0)))
        stack.enter_context(patch.object(Path, "is_file", lambda path: str(path) in self.files))
        stack.enter_context(patch.object(Path, "write_bytes", lambda path, value: self.write(path, value)))
        return stack


class MaskContracts(unittest.TestCase):
    def test_oriented_alpha_draft_produces_aligned_white_edit_black_preserve_without_modifying_source(self):
        memory = MemoryFiles()
        before = {key: sha256(value).hexdigest() for key, value in memory.files.items()}
        with memory.patches():
            png = masks.local_mask_png(local_request()["images"][1], local_request()["images"][:1])
            with Image.open(BytesIO(png)) as image:
                self.assertEqual(image.format, "PNG")
                self.assertEqual(image.size, (5, 8))
                self.assertEqual(image.getpixel((1, 1)), 255)
                self.assertEqual(image.getpixel((1, 2)), 0)
                self.assertEqual(image.getpixel((2, 2)), 127)
                self.assertEqual(image.getpixel((4, 7)), 0)
        self.assertEqual(before, {key: sha256(value).hexdigest() for key, value in memory.files.items()})

    def test_opaque_graph_mask_preserves_polarity(self):
        image = Image.new("L", (5, 8))
        image.putpixel((1, 1), 255)
        with Image.open(BytesIO(masks.mask_png(image))) as output:
            self.assertEqual(output.tobytes(), image.tobytes())
        with self.assertRaisesRegex(ValueError, "black and white"):
            masks.mask_png(Image.new("RGB", (5, 8), "red"))

    def test_local_dimensions_png_size_and_visible_selection_are_validated(self):
        memory = MemoryFiles()
        for image, message in ((Image.new("RGBA", (8, 5), (255, 255, 255, 0)), "dimensions"),
                               (Image.new("L", (5, 8), 0), "Paint an area")):
            memory.files["/nb3-proof/mask.png"] = png_bytes(image)
            with memory.patches():
                validation = adapter.validate_request(local_request())
                self.assertEqual(validation["state"], "invalid")
                self.assertIn(message, str(validation["impossible_inputs"]))
        with patch.object(Path, "stat", return_value=SimpleNamespace(st_size=masks.MAX_MASK_BYTES + 1)):
            with self.assertRaisesRegex(ValueError, "50 MB"):
                masks.local_mask_png({"path": "oversize.png"}, [])
        memory.files["/nb3-proof/mask.png"] = b"not a PNG"
        with memory.patches():
            self.assertEqual(adapter.validate_request(local_request())["state"], "invalid")

    def test_role_mask_does_not_count_as_an_ordinary_reference_and_revalidates_options(self):
        for count in (0, 1, 13, 14):
            raw = request(images=[HOST + f"{i}.png" for i in range(count)] + [{"url": HOST + "mask.png", "role": "mask"}])
            self.assertEqual(adapter.validate_request(raw)["state"] in READY, 1 <= count <= 13, count)
        for options in ({"aspect_ratio": "16:9"}, {"background": "opaque"}):
            raw = request(images=[HOST + "source.png", {"url": HOST + "mask.png", "role": "mask"}], options=options)
            self.assertNotIn(adapter.validate_request(raw)["state"], READY)
        raw = request(images=[HOST + "source.png", {"url": HOST + "mask.png", "role": "mask"}], videos=["https://youtu.be/abcdefghijk"])
        self.assertNotIn(adapter.validate_request(raw)["state"], READY)

    def test_upload_preparation_uses_actual_mask_bytes_and_separate_provider_option(self):
        memory = MemoryFiles()
        api = adapter.get_kie_module()
        upload_client = importlib.import_module("kie_api.clients.upload").UploadClient
        uploaded = []

        def upload(path, **kwargs):
            with Image.open(BytesIO(memory.files[str(path)])) as image:
                if str(path).endswith("selection.png"):
                    self.assertEqual(image.size, (5, 8))
                    self.assertEqual(image.getpixel((1, 1)), 255)
                    self.assertEqual(image.getpixel((1, 2)), 0)
                uploaded.append(str(path))
            return api.UploadResult(success=True, file_url=HOST + Path(path).name, mime_type="image/png")

        with memory.patches(), patch.object(masks, "TemporaryDirectory") as directory, patch.object(upload_client, "upload_file_stream", side_effect=upload), patch.object(upload_client, "upload_from_url", side_effect=AssertionError("No network uploads")):
            directory.return_value.__enter__.return_value = "/nb3-proof/upload"
            validation = adapter.validate_request(local_request())
            self.assertIn(validation["state"], READY)
            self.assertEqual(len(validation["normalized_request"]["images"]), 2)
            self.assertNotIn("mask_url", validation["normalized_request"]["options"])
            self.assertIn(adapter.run_preflight(validation)["decision"], {"allow", "warn"})
            # Exercise the exact persisted normalized request consumed by runner.
            prepared = adapter.prepare_request_for_submission(validation["normalized_request"])
            payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())
        self.assertEqual(payload["input"]["image_input"], [HOST + "source.png"])
        self.assertEqual(payload["input"]["mask_url"], HOST + "selection.png")
        self.assertEqual(len(prepared["upload_results"]), 2)
        self.assertEqual(len(uploaded), 2)

    def test_invalid_mask_fails_before_any_upload(self):
        upload_client = importlib.import_module("kie_api.clients.upload").UploadClient
        with patch.object(upload_client, "upload_file_stream", side_effect=AssertionError("No upload before validation")):
            raw = request(images=[HOST + "source.png", {"url": HOST + "mask.png", "role": "mask"}], options={"aspect_ratio": "16:9"})
            with self.assertRaises(ValueError):
                adapter.prepare_request_for_submission(raw)

    def test_mask_instructions_preserve_gpt_alpha_and_nb3_white_and_do_not_duplicate_on_retry(self):
        for key, polarity in (("nano-banana-3", "white areas"), ("gpt-image-2-6-flare-image-to-image", "transparent areas")):
            req = ValidateRequest(model_key=key, prompt="Change the mug")
            req._uses_saved_image_inputs = True
            prompt = guidance.apply_mask_edit_instructions(req, req.prompt, [{"role": "mask"}])
            self.assertIn(polarity, prompt)
            self.assertEqual(guidance.apply_mask_edit_instructions(req, prompt, [{"role": "mask"}]), prompt)
            self.assertEqual(guidance.apply_mask_edit_instructions(req, req.prompt, [{"role": "markup"}]), req.prompt)

    def test_graph_rejects_incompatible_masks_before_execution_and_single_input_cardinality(self):
        from collections import defaultdict
        validator = importlib.import_module("app.graph.validator")
        definition = base["GraphNodeRegistry"]()._kie_model_definition(adapter.get_model("nano-banana-3"))
        node = base["GraphWorkflowNode"](id="nb3", type=definition.type, fields={"prompt": "Edit"})
        source = base["GraphWorkflowNode"](id="source", type=definition.type)
        edge = base["GraphWorkflowEdge"](id="selection", source="source", target="nb3", source_port="image", target_port="mask")
        errors = validator.connection_errors(edge, source, node, definition, definition, 2)
        self.assertIn("input_cardinality_exceeded", [error.code for error in errors])
        for count, video, fields, valid in ((1, 0, {}, True), (13, 0, {}, True), (0, 0, {}, False), (14, 0, {}, False),
                                           (1, 1, {}, False), (1, 0, {"reference_video_url": "https://youtu.be/abcdefghijk"}, False),
                                           (1, 0, {"aspect_ratio": "16:9"}, False), (1, 0, {"background": "opaque"}, False)):
            node.fields = {"prompt": "Edit", **fields}
            incoming = defaultdict(int, {("nb3", "image_refs"): count, ("nb3", "mask"): 1, ("nb3", "video_refs"): video})
            errors = []
            validator._validate_nb3_mask_input_mode(node, definition, incoming, errors)
            self.assertEqual(not errors, valid, (count, video, fields))

    def test_graph_mask_port_round_trip_and_preparation(self):
        definition = base["GraphNodeRegistry"]()._kie_model_definition(adapter.get_model("nano-banana-3"))
        ports = {port.id: port for port in definition.ports["inputs"]}
        self.assertEqual(ports["mask"].max, 1)
        self.assertFalse(ports["mask"].array)
        self.assertIn("White edits", ports["mask"].description)
        self.assertEqual(definition.limits["max_input_images"], 14)
        node = base["GraphWorkflowNode"](id="nb3", type=definition.type, fields={"prompt": "Change the mug"})
        workflow = base["GraphWorkflow"](name="Mask proof", nodes=[node], edges=[
            base["GraphWorkflowEdge"](id="source", source="source", target="nb3", source_port="image", target_port="image_refs"),
            base["GraphWorkflowEdge"](id="selection", source="selection", target="nb3", source_port="image", target_port="mask"),
        ])
        workflow = base["GraphWorkflow"].model_validate_json(workflow.model_dump_json())
        context = base["GraphExecutionContext"](run_id="in-memory", workflow=workflow, edge_outputs={
            key: [base["GraphOutputRef"](kind="reference_media", media_type="image", reference_id=key)] for key in ("source", "selection")
        })
        with patch.object(base["model_executor"].registry, "get_definition", return_value=definition):
            prepared = base["KieModelExecutor"]().prepare_request(workflow.nodes[0], context)
        self.assertEqual([(item.reference_id, item.role) for item in prepared.images], [("source", None), ("selection", "mask")])
        self.assertEqual(prepared.task_mode, "image_edit")


if __name__ == "__main__":
    unittest.main(verbosity=2)
