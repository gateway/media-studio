#!/usr/bin/env python3
"""In-memory Pillow and isolated fail-closed bootstrap regression checks."""
import importlib
import subprocess
import sys
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

sys.dont_write_bytecode = True
importlib.import_module("pure_check_bootstrap").setup_pure_check("Clone image")
normalization = importlib.import_module("app.image_normalization")
ops = importlib.import_module("app.graph.executors.image_ops")
reference = importlib.import_module("app.service_reference_media")
schemas = importlib.import_module("app.graph.schemas")
Image = importlib.import_module("PIL.Image")


class ImageContracts(unittest.TestCase):
    def test_supported_modes_pixels_alpha_and_closed_sources(self):
        for mode, color in (("RGB", (12, 34, 56)), ("RGBA", (12, 34, 56, 78)), ("L", 127), ("P", 1), ("CMYK", (0, 12, 34, 56))):
            source = Image.new(mode, (3, 2), color)
            expected = source.copy() if mode in {"RGB", "RGBA"} else source.convert("RGB")
            normalized = normalization.normalize_image(source)
            source.close()
            self.assertEqual(normalized.size, (3, 2))
            self.assertEqual(normalized.mode, expected.mode)
            self.assertEqual(normalized.tobytes(), expected.tobytes())
        source = Image.new("RGB", (8, 5), "navy")
        source.putpixel((0, 0), (255, 0, 0))
        source.getexif()[274] = 6
        normalized = normalization.normalize_image(source)
        source.close()
        self.assertEqual(normalized.size, (5, 8))
        self.assertEqual(normalized.getpixel((4, 0)), (255, 0, 0))

    def test_modern_and_legacy_resampling_lookup(self):
        for image, expected in ((SimpleNamespace(Resampling=SimpleNamespace(LANCZOS="modern"), LANCZOS="legacy"), "modern"), (SimpleNamespace(LANCZOS="legacy"), "legacy")):
            with patch.object(normalization, "Image", image):
                self.assertEqual(normalization.lanczos_resampling(), expected)

    def test_graph_fit_dimensions_formats_and_alpha_are_preserved(self):
        open_image = Image.open
        source = Image.new("RGBA", (8, 4), (20, 40, 60, 80))
        buffer = BytesIO()
        source.save(buffer, "PNG")
        ref = schemas.GraphOutputRef(kind="reference_media", media_type="image", reference_id="source")
        context = SimpleNamespace(inputs_for=lambda *_: [ref], record_node_metric=lambda *_: None)
        for fit, size in (("stretch", (4, 4)), ("cover", (4, 4)), ("contain", (4, 2))):
            for encoding, actual_format in (("png", "PNG"), ("webp", "WEBP"), ("jpeg", "JPEG")):
                node = schemas.GraphWorkflowNode(id="n", type="image.resize", fields={"fit": fit, "width": 4, "height": 4, "format": encoding})
                payloads = []
                def import_bytes(payloads=payloads, **payload):
                    payloads.append(payload)
                    return {"reference_id": "result", "stored_path": "memory"}
                with patch.object(ops, "graph_ref_path", return_value="/memory/source.png"), patch.object(ops.Image, "open", side_effect=lambda _: open_image(BytesIO(buffer.getvalue()))), patch.object(ops.service, "import_reference_media_bytes", side_effect=import_bytes):
                    outputs = ops.ImageResizeExecutor().execute(node, context)
                self.assertEqual(outputs["image"][0].reference_id, "result")
                with open_image(BytesIO(payloads[0]["source_bytes"])) as result:
                    self.assertEqual(result.size, size)
                    self.assertEqual(result.format, actual_format)
                    if encoding == "png":
                        self.assertEqual(result.getpixel((0, 0))[3], 80)
                    if encoding == "jpeg":
                        self.assertEqual(result.mode, "RGB")

    def test_reference_thumbnail_aspect_encoding_and_cache(self):
        for cached in (False, True):
            source = Image.new("RGBA", (1200, 600), (12, 34, 56, 78))
            saved = []
            def save(image, path, encoding, saved=saved, **kwargs):
                saved.append((image.copy(), path, encoding, kwargs))
            with patch.object(Path, "mkdir"), patch.object(Path, "exists", return_value=cached), patch.object(reference.Image, "open", return_value=source) as opening, patch.object(Image.Image, "save", new=save), patch.object(reference, "_relative_data_path", side_effect=lambda p: p.name):
                path = reference._write_reference_thumb(Path("/memory/input.png"), "digest")
            self.assertEqual(path, "digest.webp")
            self.assertEqual(opening.call_count, 0 if cached else 1)
            if not cached:
                self.assertEqual(saved[0][0].size, (512, 256))
                self.assertEqual(saved[0][0].getpixel((0, 0)), (13, 32, 55, 78))
                self.assertEqual(saved[0][2:], ("WEBP", {"quality": 82, "method": 6}))


class ReferenceImportContracts(unittest.TestCase):
    def invoke(self, from_file, **kwargs):
        if from_file:
            return reference.import_reference_media_file(source_path=Path("/memory/upload"), source_digest="digest", source_size_bytes=4, **kwargs)
        return reference.import_reference_media_bytes(source_bytes=b"test", **kwargs)

    def test_file_and_bytes_share_finalization_with_distinct_content_storage(self):
        for from_file in (False, True):
            with patch.object(reference.store, "get_reference_media_by_hash", return_value=None), patch.object(Path, "exists", return_value=False), patch.object(Path, "mkdir"), patch.object(Path, "write_bytes") as write, patch.object(reference.shutil, "move") as move, patch.object(reference, "_reference_root_for_kind", return_value=Path("/memory/images")), patch.object(reference, "_finalize_reference_media_import", return_value={"reference_id": "new"}) as finalize:
                result = self.invoke(from_file, source="uploaded", source_name="input.png", source_mime_type="image/png")
            self.assertEqual(result, {"reference_id": "new"})
            self.assertEqual(write.call_count, int(not from_file))
            self.assertEqual(move.call_count, int(from_file))
            args = finalize.call_args.kwargs
            self.assertEqual((args["kind"], args["file_size_bytes"], args["source"], args["source_name"], args["source_mime_type"], args["existing"]), ("image", 4, "uploaded", "input.png", "image/png", None))
            self.assertEqual(args["stored_path"], Path("/memory/images") / (args["digest"] + ".png"))

    def test_duplicate_cache_returns_existing_and_never_stores_or_finalizes(self):
        cached = {"reference_id": "cached", "stored_path": "memory.png"}
        for from_file in (False, True):
            with patch.object(reference.store, "get_reference_media_by_hash", return_value=cached), patch.object(reference.store, "mark_reference_media_used", return_value=cached) as used, patch.object(Path, "exists", return_value=True), patch.object(Path, "write_bytes") as write, patch.object(reference.shutil, "move") as move, patch.object(reference, "_ensure_video_reference_previews", side_effect=lambda value: value), patch.object(reference, "_finalize_reference_media_import") as finalize:
                self.assertEqual(self.invoke(from_file, source_name="input.png"), cached)
            used.assert_called_once_with("cached")
            write.assert_not_called()
            move.assert_not_called()
            finalize.assert_not_called()

    def test_audio_and_empty_input_errors_precede_persistence(self):
        for from_file in (False, True):
            with patch.object(reference.store, "get_reference_media_by_hash") as lookup, self.assertRaisesRegex(reference.ServiceError, "wav, mp3, m4a, or aac"):
                self.invoke(from_file, source_name="bad.ogg", source_mime_type="audio/ogg")
            lookup.assert_not_called()
        with self.assertRaisesRegex(reference.ServiceError, "Choose a reference file"):
            reference.import_reference_media_bytes(source_bytes=b"")
        with self.assertRaisesRegex(reference.ServiceError, "Choose a reference file"):
            reference.import_reference_media_file(source_path=Path("/memory"), source_digest="digest", source_size_bytes=0)
        with self.assertRaisesRegex(reference.ServiceError, "100 MB"):
            reference.import_reference_media_file(source_path=Path("/memory"), source_digest="digest", source_size_bytes=reference.AUDIO_MAX_FILE_BYTES + 1, source_name="sound.wav")


class BootstrapContracts(unittest.TestCase):
    def test_isolated_setup_labels_guards_path_and_bytecode_before_app_imports(self):
        script = Path(__file__).with_name("pure_check_bootstrap.py")
        for label in ("NB3 catalog", "NB3 upscale"):
            code = '''import importlib.util, sys, socket, sqlite3
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("pure_check_bootstrap", sys.argv[1])
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.setup_pure_check(sys.argv[2])
module.setup_pure_check(sys.argv[2])
assert sys.dont_write_bytecode
assert not any(key == "app" or key.startswith("app.") for key in sys.modules)
assert sys.path.count(str(__import__("pathlib").Path(sys.argv[1]).resolve().parents[1] / "apps/api")) == 1
for operation in (sqlite3.connect, socket.create_connection, socket.socket.connect):
    try: operation(None)
    except AssertionError as exc: assert str(exc) == sys.argv[2] + " checks prohibit database and network access"
    else: raise AssertionError("guard absent")
'''
            result = subprocess.run([sys.executable, "-B", "-c", code, str(script), label], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
