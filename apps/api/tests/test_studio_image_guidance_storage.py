"""Test real files without collecting the database-backed pytest harness."""
from io import BytesIO
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

from PIL import Image

from app.store_image_guidance import ImageGuidanceError, ImageGuidanceStore


def png_with_mark(color):
    image = Image.new("RGBA", (4, 4))
    image.putpixel((1, 1), color)
    data = BytesIO()
    image.save(data, format="PNG")
    return data.getvalue()


class StudioImageGuidanceStorageTest(TestCase):
    def setUp(self):
        temporary = TemporaryDirectory(dir=os.getenv("STUDIO_GUIDANCE_TEST_ROOT"))
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.original = self.root / "original.png"
        self.original_bytes = png_with_mark((255, 255, 255, 255))
        self.original.write_bytes(self.original_bytes)
        self.store = ImageGuidanceStore(self.root)

    def apply(self, source, color, marks):
        return self.store.apply(
            source, self.original, "markup", marks, png_with_mark(color),
        )

    def test_applied_draft_reopens_and_clear_removes_only_owned_files(self):
        marks = [{"id": "A", "tool": "text", "color": "#abcdef", "width": 2,
                  "start": {"x": 1, "y": 1}, "end": {"x": 1, "y": 1}, "points": [], "text": "A"}]
        draft = self.apply("asset:37", (255, 0, 0, 255), marks)
        unrelated = self.apply("reference:ref1", (0, 255, 0, 255), marks)
        reopened = ImageGuidanceStore(self.root)
        self.assertEqual(reopened.get("asset:37"), draft)
        self.assertEqual(draft["marks"], marks)
        self.assertEqual((self.root / draft["png_path"]).read_bytes(), png_with_mark((255, 0, 0, 255)))
        reopened.clear("asset:37", draft["revision"])
        self.assertIsNone(reopened.get("asset:37"))
        self.assertFalse((self.root / draft["png_path"]).exists())
        self.assertEqual(reopened.get("reference:ref1"), unrelated)
        self.assertEqual(self.original.read_bytes(), self.original_bytes)

    def test_retained_job_guide_survives_reapply_and_clear(self):
        draft = self.apply("asset:37", (255, 0, 0, 255), [])
        snapshot = self.store.retain("asset:37", draft["revision"])
        next_draft = self.apply("asset:37", (0, 255, 0, 255), [])
        self.assertNotEqual(draft["revision"], next_draft["revision"])
        self.assertFalse((self.root / draft["png_path"]).exists())
        self.store.clear("asset:37", next_draft["revision"])
        self.assertEqual(snapshot.read_bytes(), png_with_mark((255, 0, 0, 255)))
        self.assertEqual(self.original.read_bytes(), self.original_bytes)

    def test_stale_clear_does_not_remove_a_newer_draft(self):
        old = self.apply("asset:37", (255, 0, 0, 255), [])
        current = self.apply("asset:37", (0, 255, 0, 255), [])
        with self.assertRaisesRegex(ImageGuidanceError, "changed"):
            self.store.clear("asset:37", old["revision"])
        self.assertEqual(self.store.get("asset:37"), current)
        self.assertTrue((self.root / current["png_path"]).is_file())

    def test_queued_inputs_map_to_provider_roles_and_retry_from_retained_files(self):
        from app import kie_adapter, service, store
        from app.schemas import JobSubmitRequest
        from app.settings import settings

        sources = [self.original, self.root / "product.png", self.root / "artwork.png"]
        sources[1].write_bytes(png_with_mark((0, 0, 255, 255)))
        sources[2].write_bytes(png_with_mark((0, 255, 0, 255)))
        with (
            patch.object(settings, "data_root", self.root),
            patch.object(store, "get_model_queue_policy", return_value=None),
            patch.object(store, "get_asset", return_value={"hero_original_path": self.original.name}) as lookup,
            patch.object(store, "create_batch_and_jobs", side_effect=lambda batch, jobs: (batch, jobs)),
        ):
            for role, provider_field in (("mask", "mask_url"), ("markup", "markup")):
                with self.subTest(role=role):
                    draft = self.store.apply("asset:37", self.original, role, [], png_with_mark((255, 0, 0, 255)))
                    request = JobSubmitRequest(
                        model_key="gpt-image-2-6-sunburst-image-to-image",
                        prompt="Use image 2 in area A and image 3 in area B.",
                        source_asset_id="37",
                        images=[{"path": str(path)} for path in sources[1:]],
                        image_guidance={"source": "asset:37", "revision": draft["revision"]},
                    )
                    batch, jobs = service.submit_jobs(request)
                    stored = jobs[0]["normalized_request_json"]
                    actual = stored["images"]
                    self.assertEqual([item["path"] for item in actual[:3]], list(map(str, sources)))
                    self.assertEqual(actual[3]["role"], role)
                    self.assertEqual(Path(actual[3]["path"]).read_bytes(), png_with_mark((255, 0, 0, 255)))
                    self.assertProviderInputs(kie_adapter, stored, provider_field)

                    self.store.clear("asset:37", draft["revision"])
                    self.assertFalse((self.root / draft["png_path"]).exists())
                    lookup.reset_mock()
                    retry = service.build_retry_submit_request(jobs[0], batch)
                    _, retried = service.submit_jobs(retry)
                    lookup.assert_not_called()
                    self.assertEqual(retried[0]["source_asset_id"], "37")
                    self.assertEqual(retried[0]["normalized_request_json"]["images"], actual)
                    self.assertTrue(Path(actual[3]["path"]).is_file())

    def assertProviderInputs(self, adapter, stored, provider_field):
        sdk = adapter.get_kie_module()
        base = "https://tempfile.redpandaai.co/kieai/"
        urls = [base + name for name in ("target.png", "product.png", "artwork.png", "guide.png")]
        raw = {**stored, "images": [
            {**item, "path": None, "url": url}
            for item, url in zip(stored["images"], urls, strict=True)
        ]}
        payload = sdk.build_submission_payload(sdk.RawUserRequest(**raw), adapter.get_registry())["input"]
        relevant = {key: value for key, value in payload.items() if key in {"input_urls", "mask_url", "markup"}}
        self.assertEqual(relevant, {"input_urls": urls[:3], provider_field: urls[3]})


if __name__ == "__main__":
    main()
