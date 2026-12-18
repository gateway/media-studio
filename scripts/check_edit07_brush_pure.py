#!/usr/bin/env python3
"""EDIT-07: in-memory files, blocked DB/network, intercepted queue and uploads."""
from io import BytesIO
from pathlib import Path
import importlib
import json
import runpy
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from PIL import Image, ImageOps

base = runpy.run_path(str(Path(__file__).with_name("check_nb3_masks_pure.py")), run_name="brush_base")
adapter = base["adapter"]
brush = importlib.import_module("app.nb3_brush")
drafts = importlib.import_module("app.store_image_guidance")
guidance = importlib.import_module("app.service_image_guidance")
service = importlib.import_module("app.service")
settings = importlib.import_module("app.settings").settings
schemas = importlib.import_module("app.schemas")
store = importlib.import_module("app.store")
png_bytes = base["png_bytes"]


class Memory(base["MemoryFiles"]):
    def patches(self):
        stack = super().patches()
        stack.enter_context(patch.object(Path, "stat", lambda path: SimpleNamespace(st_size=len(self.files.get(str(path), b"")), st_mtime_ns=0)))
        stack.enter_context(patch.object(Path, "read_bytes", lambda path: self.files[str(path)]))
        stack.enter_context(patch.object(Path, "exists", lambda path: str(path) in self.files))
        stack.enter_context(patch.object(Path, "unlink", lambda path, **kwargs: self.files.pop(str(path), None)))
        stack.enter_context(patch.object(drafts, "_write_atomic", lambda path, data: self.write(path, data)))
        stack.enter_context(patch.object(drafts.ImageGuidanceStore, "_read", lambda owner, path: json.loads(self.files[str(path)]) if str(path) in self.files else None))
        stack.enter_context(patch.object(settings, "data_root", Path("/nb3-proof")))
        stack.enter_context(patch.object(adapter, "pricing_snapshot", return_value=BrushContracts.pricing))
        stack.enter_context(patch.object(store, "get_model_queue_policy", return_value=None))
        stack.enter_context(patch.object(store, "get_asset", return_value={"hero_original_path": "source.png"}))
        stack.enter_context(patch.object(store, "create_batch_and_jobs", side_effect=lambda batch, jobs: (batch, jobs)))
        return stack


class BrushContracts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        adapter.get_registry()
        cls.pricing = adapter.pricing_snapshot()

    def setUp(self):
        self.memory = Memory()
        self.original = Path("/nb3-proof/source.png")
        self.source = "asset:37"
        self.ink = Image.new("RGBA", (5, 8))
        self.ink.putpixel((1, 1), (255, 118, 103, 255))
        self.ink.putpixel((2, 2), (255, 118, 103, 128))
        self.overlay = png_bytes(self.ink)
        self.drafts = drafts.ImageGuidanceStore(Path("/nb3-proof"))

    def apply(self):
        return self.drafts.apply(self.source, self.original, "markup", [], self.overlay)

    def request(self, draft, **kwargs):
        return schemas.JobSubmitRequest(model_key="nano-banana-3", prompt="Make the touched surface green.",
            source_asset_id="37", image_guidance={"source": self.source, "revision": draft["revision"]}, **kwargs)

    def test_actual_pair_is_oriented_full_image_preserves_clean_bytes_and_keeps_overlay_editable(self):
        with self.memory.patches():
            before = self.original.read_bytes()
            draft = self.apply()
            pair = self.drafts.brush_inputs(self.source, draft["revision"], self.original)
            self.assertEqual(Path(pair[0]["path"]).read_bytes(), before)
            self.assertTrue(all(not item.get("role") for item in pair))
            with Image.open(BytesIO(Path(pair[1]["path"]).read_bytes())) as marked, Image.open(BytesIO(before)) as original:
                clean = ImageOps.exif_transpose(original).convert("RGBA")
                self.assertEqual(marked.size, (5, 8))
                self.assertEqual(marked.getpixel((1, 1)), (255, 118, 103, 255))
                self.assertEqual(marked.getpixel((4, 7)), clean.getpixel((4, 7)))
                self.assertEqual(marked.getchannel("A").getextrema(), (255, 255))
            self.assertEqual(Path("/nb3-proof", draft["png_path"]).read_bytes(), self.overlay)
            self.assertEqual(self.original.read_bytes(), before)

    def test_jobs_preflight_estimates_payload_and_retry_keep_two_ordinary_inputs_after_reapply_clear_and_source_change(self):
        with self.memory.patches():
            draft = self.apply()
            request = self.request(draft, output_count=3, options={"resolution": "1K"})
            bundle = service.build_validation_bundle(request)
            self.assertIn(bundle["validation"]["state"], base["READY"])
            self.assertEqual(bundle["pricing_summary"]["total"]["estimated_credits"], 12)
            batch, jobs = service.submit_jobs(request)
            self.assertEqual(len(jobs), 3)
            normalized = jobs[0]["normalized_request_json"]
            pair = normalized["images"]
            self.assertEqual(len(pair), 2)
            self.assertTrue(all(not item.get("role") for item in pair))
            self.assertEqual(jobs[0]["raw_prompt"], request.prompt)
            self.assertEqual(jobs[0]["final_prompt_used"].count(brush.BRUSH_INSTRUCTIONS), 1)
            self.assertEqual(normalized["options"].get("output_count", 1), 1)
            snapshots = [Path(item["path"]).read_bytes() for item in pair]
            replacement = self.apply()
            self.drafts.clear(self.source, replacement["revision"])
            self.memory.files[str(self.original)] = b"source changed"
            retry = service.build_retry_submit_request(jobs[0], batch)
            self.assertTrue(retry._uses_saved_image_inputs)
            retried = service.build_validation_bundle(retry)
            self.assertEqual(retried["validation"]["normalized_request"]["images"], pair)
            self.assertEqual(retried["final_prompt"].count(brush.BRUSH_INSTRUCTIONS), 1)
            self.assertEqual([Path(item["path"]).read_bytes() for item in pair], snapshots)
            api = adapter.get_kie_module()
            upload_client = importlib.import_module("kie_api.clients.upload").UploadClient
            def upload(path, **kwargs):
                return api.UploadResult(success=True, file_url=base["HOST"] + Path(path).name, mime_type="image/png")
            with patch.object(upload_client, "upload_file_stream", side_effect=upload) as uploads:
                prepared = adapter.prepare_request_for_submission(normalized)
                payload = api.build_submission_payload(api.PreparedRequest(**prepared), adapter.get_registry())["input"]
            self.assertEqual(uploads.call_count, 2)
            self.assertEqual(payload["image_input"], [base["HOST"] + Path(item["path"]).name for item in pair])
            self.assertNotIn("markup", payload)
            self.assertNotIn("mask_url", payload)

    def test_stale_revision_same_path_change_and_legacy_source_fail_without_discard(self):
        with self.memory.patches():
            draft = self.apply()
            current = self.apply()
            with self.assertRaisesRegex(drafts.ImageGuidanceError, "changed"):
                self.drafts.brush_inputs(self.source, draft["revision"], self.original)
            self.memory.files[str(self.original)] = base["png_bytes"](Image.new("RGB", (8, 5), "red"))
            with self.assertRaisesRegex(drafts.ImageGuidanceError, "Image 1 changed"):
                self.drafts.brush_inputs(self.source, current["revision"], self.original)
            self.assertEqual(self.drafts.get(self.source)["revision"], current["revision"])

    def test_incompatible_references_and_video_options_are_rejected_before_snapshot_writes(self):
        cases = ({"images": [{"path": str(self.original)}]}, {"videos": [{"url": "https://youtu.be/abcdefghijk"}]},
                 {"options": {"reference_video_url": "https://youtu.be/abcdefghijk"}}, {"options": {"mask_url": "https://example.invalid/mask.png"}})
        with self.memory.patches():
            draft = self.apply()
            before = set(self.memory.files)
            for values in cases:
                with self.subTest(values=values), self.assertRaises(service.ServiceError):
                    service.build_validation_bundle(self.request(draft, **values))
                self.assertEqual(set(self.memory.files), before)

    def test_aspect_and_background_follow_ordinary_reference_rules_and_legacy_reapply_adds_fingerprint(self):
        with self.memory.patches():
            draft = self.apply()
            manifest = self.drafts._draft_path(self.source)
            legacy = {key: value for key, value in draft.items() if key != "original_sha256"}
            self.memory.write(manifest, json.dumps(legacy).encode())
            self.assertEqual(self.drafts.get(self.source)["marks"], draft["marks"])
            with self.assertRaisesRegex(drafts.ImageGuidanceError, "verify this saved draft"):
                self.drafts.brush_inputs(self.source, draft["revision"], self.original)
            current = self.apply()
            for options in ({"aspect_ratio": "16:9"}, {"background": "opaque"}, {"background": "transparent", "output_format": "png"}):
                bundle = service.build_validation_bundle(self.request(current, options=options))
                self.assertIn(bundle["validation"]["state"], base["READY"])
            webp = BytesIO()
            Image.new("RGB", (5, 8), "navy").save(webp, format="WEBP")
            self.memory.files[str(self.original)] = webp.getvalue()
            current = self.apply()
            with self.assertRaisesRegex(drafts.ImageGuidanceError, "WebP references"):
                self.drafts.brush_inputs(self.source, current["revision"], self.original, {"background": "opaque"})

    def test_bad_dimensions_formats_empty_and_opaque_ink_and_size_limits(self):
        source = self.memory.files[str(self.original)]
        for overlay in (png_bytes(Image.new("RGBA", (8, 5))), png_bytes(Image.new("RGBA", (5, 8))), png_bytes(Image.new("RGB", (5, 8)))):
            with self.assertRaises(ValueError):
                brush.marked_copy(source, overlay)
        with patch.object(brush, "MAX_BRUSH_BYTES", 1), self.assertRaisesRegex(ValueError, "50 MB"):
            brush.marked_copy(source, self.overlay)
        invalid = BytesIO()
        Image.new("RGB", (5, 8)).save(invalid, format="GIF")
        with self.assertRaisesRegex(ValueError, "still PNG"):
            brush.marked_copy(invalid.getvalue(), self.overlay)
        with self.assertRaisesRegex(ValueError, "Could not read"):
            brush.marked_copy(b"bad", self.overlay)

    def test_gpt_overlay_and_mask_prompt_contracts_stay_independent(self):
        with self.memory.patches():
            draft = self.apply()
            request = self.request(draft)
            request.model_key = "gpt-image-2-6-flare-image-to-image"
            images = [{"path": str(self.original)}]
            guide = guidance.guidance_input(request, images)
            self.assertEqual(guide["role"], "markup")
            self.assertEqual(Path(guide["path"]).read_bytes(), self.overlay)
            self.assertEqual(guidance.apply_mask_edit_instructions(request, request.prompt, images + [guide]), request.prompt)
            request.model_key = "nano-banana-3"
            guide["role"] = "mask"
            self.assertIn("white areas", guidance.apply_mask_edit_instructions(request, request.prompt, images + [guide]))


if __name__ == "__main__":
    unittest.main(verbosity=2)
