"""Own editable Studio drafts separately from retained queue guidance inputs."""

from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from threading import Lock
from typing import Any
from uuid import uuid4

from PIL import Image

from .schemas import STUDIO_GUIDANCE_REVISION_PATTERN, STUDIO_GUIDANCE_SOURCE_PATTERN


GUIDANCE_ROLES = {"mask", "markup"}
DRAFT_DIRECTORY = "studio-image-drafts"
JOB_INPUT_DIRECTORY = "studio-image-job-inputs"
_LOCK = Lock()


class ImageGuidanceError(ValueError):
    pass


def _write_atomic(path: Path, value: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        staged = Path(temporary.name)
        try:
            temporary.write(value)
            temporary.close()
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)


def _require_matching_png(source_path: Path, mode: str, png: bytes) -> None:
    try:
        with Image.open(source_path) as original, Image.open(BytesIO(png)) as guide:
            display_size = original.size[::-1] if original.getexif().get(274) in {5, 6, 7, 8} else original.size
            if guide.format != "PNG" or guide.size != display_size:
                raise ImageGuidanceError("Guidance must be a PNG matching the original image dimensions.")
            low, high = guide.convert("RGBA").getchannel("A").getextrema()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ImageGuidanceError("Could not read the original image or guidance PNG.") from exc
    if low or (mode == "markup" and not high):
        raise ImageGuidanceError("Guidance PNG must contain transparent pixels and visible annotations for markup.")


def _brush_source_digest(draft: dict[str, Any], original: bytes) -> str:
    digest = sha256(original).hexdigest()
    if not draft.get("original_sha256"):
        raise ImageGuidanceError("Reopen image 1 and apply Brush again to verify this saved draft.")
    if digest != draft["original_sha256"]:
        raise ImageGuidanceError("Image 1 changed. Reopen it and apply Brush again.")
    return digest


class ImageGuidanceStore:
    def __init__(self, data_root: Path) -> None:
        self.data_root = data_root

    def _draft_path(self, source: str) -> Path:
        if not re.fullmatch(STUDIO_GUIDANCE_SOURCE_PATTERN, source):
            raise ImageGuidanceError("Invalid image guidance source.")
        key = sha256(source.encode()).hexdigest()
        return self.data_root / DRAFT_DIRECTORY / key / "draft.json"

    @staticmethod
    def _read(path: Path) -> dict[str, Any] | None:
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            return None

    def get(self, source: str) -> dict[str, Any] | None:
        with _LOCK:
            return self._read(self._draft_path(source))

    def apply(
        self, source: str, original: Path, mode: str,
        marks: list[dict[str, Any]], png: bytes,
    ) -> dict[str, Any]:
        manifest = self._draft_path(source)
        if mode not in GUIDANCE_ROLES:
            raise ImageGuidanceError("Choose mask or markup guidance.")
        _require_matching_png(original, mode, png)
        revision = uuid4().hex
        path = manifest.with_name(f"{revision}.png")
        draft = {
            "source": source, "mode": mode, "marks": marks, "revision": revision,
            "png_path": path.relative_to(self.data_root).as_posix(),
            "original_path": str(original.resolve()),
            "original_sha256": sha256(original.read_bytes()).hexdigest(),
        }
        with _LOCK:
            previous = self._read(manifest)
            _write_atomic(path, png)
            try:
                _write_atomic(manifest, json.dumps(draft).encode())
            except OSError:
                path.unlink(missing_ok=True)
                raise
            if previous:
                self._remove_png(manifest, previous)
        return draft

    @staticmethod
    def _remove_png(manifest: Path, draft: dict[str, Any]) -> None:
        revision = draft["revision"]
        if re.fullmatch(STUDIO_GUIDANCE_REVISION_PATTERN, revision):
            manifest.with_name(f"{revision}.png").unlink(missing_ok=True)

    def clear(self, source: str, revision: str) -> None:
        manifest = self._draft_path(source)
        with _LOCK:
            _, path = self._require_version(source, revision)
            manifest.unlink()
            path.unlink(missing_ok=True)

    def _require_version(self, source: str, revision: str) -> tuple[dict[str, Any], Path]:
        manifest = self._draft_path(source)
        draft = self._read(manifest)
        if not draft or draft["revision"] != revision:
            raise ImageGuidanceError("Image guidance changed. Reopen the current draft and try again.")
        return draft, manifest.with_name(f"{revision}.png")

    def submission_input(self, source: str, revision: str, target: Path) -> dict[str, str]:
        with _LOCK:
            draft, path = self._require_version(source, revision)
            if str(target.resolve()) != draft["original_path"]:
                raise ImageGuidanceError("Image guidance must match the original image in position 1.")
            return {"path": str(path), "role": draft["mode"], "mime_type": "image/png"}

    def brush_inputs(self, source: str, revision: str, target: Path, options: dict | None = None) -> list[dict[str, str]]:
        from .nb3_brush import marked_copy
        with _LOCK:
            draft, overlay = self._require_version(source, revision)
            if draft["mode"] != "markup" or str(target.resolve()) != draft["original_path"]:
                raise ImageGuidanceError("Brush guidance must match image 1.")
            try:
                original = target.read_bytes()
                digest = _brush_source_digest(draft, original)
                marked, suffix = marked_copy(original, overlay.read_bytes(), options)
                retained = self.data_root / JOB_INPUT_DIRECTORY
                clean = retained / f"clean-{digest}.{suffix}"
                guide = retained / f"brush-{revision}-{digest}.png"
                for path, value in ((clean, original), (guide, marked)):
                    if not path.exists():
                        _write_atomic(path, value)
            except (OSError, ValueError) as exc:
                raise ImageGuidanceError(str(exc)) from exc
            return [{"path": str(clean)}, {"path": str(guide), "mime_type": "image/png"}]

    def retain(self, source: str, revision: str) -> Path:
        with _LOCK:
            _, original = self._require_version(source, revision)
            retained = self.data_root / JOB_INPUT_DIRECTORY / original.name
            if not retained.exists():
                _write_atomic(retained, original.read_bytes())
            return retained
