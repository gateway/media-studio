# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Keep Segment's source clean and upload a separate, aligned marked copy."""
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageOps

from .settings import settings
from .store_image_guidance import DRAFT_DIRECTORY, JOB_INPUT_DIRECTORY

SEGMENT_MODEL = "nano-banana-3-segment"
MAX_MARKED_BYTES = 50 * 1024**2
MARKED_VALIDATION_URL = "https://tempfile.redpandaai.co/studio-marked.png"


def split_segment_request(raw: dict) -> tuple[dict, dict | None]:
    if raw.get("model_key") != SEGMENT_MODEL:
        return raw, None
    images = raw.get("images") or []
    marks = _marked_inputs(images)
    if not marks:
        return raw, None
    _require_single_mark(marks, raw)
    mark = marks[0]
    return {**raw, "images": [item for item in images if item is not mark],
            "options": {**(raw.get("options") or {}), "marked_image_url": mark.get("url") or MARKED_VALIDATION_URL}}, mark


def marked_png(mark: dict, references: list) -> bytes | None:
    path = mark.get("path")
    if not path:
        if not mark.get("url"):
            raise ValueError("The marked copy is unavailable.")
        return None
    source = references[0] if references else None
    if not isinstance(source, dict) or not source.get("path"):
        raise ValueError("Choose the clean source image before applying marks.")
    try:
        return _read_marked_png(path, source["path"])
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Could not read the marked copy. Reopen the source image and try again.") from exc


def _marked_inputs(images):
    return [item for item in images if isinstance(item, dict) and item.get("role") == "markup"]


def _require_single_mark(marks, raw):
    if len(marks) != 1 or (raw.get("options") or {}).get("marked_image_url"):
        raise ValueError("Use one marked copy of the source image.")


def _read_marked_png(path, source_path):
    if Path(path).stat().st_size > MAX_MARKED_BYTES:
        raise ValueError("The marked copy must be 50 MB or smaller.")
    with Image.open(path) as guide, Image.open(source_path) as original:
        if guide.format not in {"PNG", "JPEG"}:
            raise ValueError("Use a JPEG or PNG marked copy.")
        clean = ImageOps.exif_transpose(original).convert("RGBA")
        copy = ImageOps.exif_transpose(guide).convert("RGBA")
        if copy.size != clean.size:
            raise ValueError("The marked copy must match the displayed dimensions of the source image.")
        marked = _compose_marks(clean, copy) if _is_studio_overlay(path) else copy
        buffer = BytesIO()
        marked.save(buffer, format="PNG")
        png = buffer.getvalue()
    if len(png) > MAX_MARKED_BYTES:
        raise ValueError("The marked copy must be 50 MB or smaller.")
    return png


def _is_studio_overlay(path):
    # Only the guidance store writes annotation-only drafts and retained copies.
    # Other files, including transparent Graph copies, already contain the scene.
    resolved = Path(path).resolve()
    data_root = settings.data_root.resolve()
    return resolved.is_relative_to(data_root / DRAFT_DIRECTORY) or resolved.parent == data_root / JOB_INPUT_DIRECTORY


def _compose_marks(clean, marked):
    alpha = marked.getchannel("A")
    if not alpha.getbbox():
        raise ValueError("Draw a box or circle around an object.")
    # Drafts contain only annotations. Send a full red-marked copy.
    ink = Image.new("RGBA", clean.size, "red")
    ink.putalpha(alpha)
    return Image.alpha_composite(clean, ink)


@contextmanager
def prepared_segment_request(raw: dict, kie_api):
    mapped, mark = split_segment_request(raw)
    png = marked_png(mark, mapped["images"]) if mark else None
    if png is None:
        yield mapped, []
        return
    with TemporaryDirectory(prefix="studio-nb3-segment-") as directory:
        path = Path(directory) / "marked.png"
        path.write_bytes(png)
        from kie_api.clients.upload import UploadClient
        with UploadClient(kie_api.KieSettings()) as client:
            upload = client.upload_file_stream(str(path), file_name="marked.png")
        url = upload.download_url or upload.file_url
        if not url:
            raise ValueError("Could not upload the marked copy.")
        mapped["options"]["marked_image_url"] = url
        yield mapped, [upload.model_dump(mode="json")]
