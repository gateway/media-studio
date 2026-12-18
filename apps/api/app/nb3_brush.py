# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Studio Brush uses two ordinary NB3 references, never a provider markup field."""
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageOps

MAX_BRUSH_BYTES = 50 * 1024**2
BRUSH_INSTRUCTIONS = (
    "Edit image 1. Image 2 is a guide only. The strokes identify the surface, "
    "not the final color or shape. Remove all guide strokes. Keep everything else exactly as in image 1, "
    "including all unmarked objects, positions, proportions, background and lighting."
)


def brush_input_error(image_count: int, has_video: bool, options: dict) -> str | None:
    if image_count != 1:
        return "Brush guidance needs exactly one still image. Remove extra references first."
    if has_video or options.get("reference_video_url"):
        return "Remove the video to use Brush guidance."
    if options.get("mask_url"):
        return "Use Brush or Mask separately. Clear the mask option to use Brush guidance."
    return None


def marked_copy(source: bytes, overlay: bytes, options: dict | None = None) -> tuple[bytes, str]:
    if max(len(source), len(overlay)) > MAX_BRUSH_BYTES:
        raise ValueError("Brush images must be 50 MB or smaller.")
    try:
        with Image.open(BytesIO(source)) as original, Image.open(BytesIO(overlay)) as guide:
            clean, ink, suffix = _brush_images(original, guide)
            _require_brush_format(suffix, options or {})
            marked = Image.alpha_composite(clean, ink)
            buffer = BytesIO()
            marked.save(buffer, format="PNG")
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Could not read the Brush images. Reopen image 1 and try again.") from exc
    value = buffer.getvalue()
    if len(value) > MAX_BRUSH_BYTES:
        raise ValueError("The marked copy must be 50 MB or smaller.")
    return value, suffix


def _require_brush_format(suffix: str, options: dict) -> None:
    if suffix == "webp" and options.get("background") not in (None, "", "auto"):
        raise ValueError("WebP references need Background set to Auto.")


def _brush_images(original: Image.Image, guide: Image.Image) -> tuple[Image.Image, Image.Image, str]:
    suffix = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp"}.get(original.format)
    if not suffix or getattr(original, "n_frames", 1) != 1:
        raise ValueError("Brush needs one still PNG, JPEG or WebP image.")
    clean = ImageOps.exif_transpose(original).convert("RGBA")
    if guide.format != "PNG" or guide.size != clean.size:
        raise ValueError("Brush guidance must be a PNG matching image 1's displayed dimensions.")
    ink = guide.convert("RGBA")
    low, high = ink.getchannel("A").getextrema()
    if low != 0 or high == 0:
        raise ValueError("Add visible Brush marks or clear guidance before applying.")
    return clean, ink, suffix


def is_brush_pair(images: list[dict], directory: Path) -> bool:
    if len(images) != 2:
        return False
    path = Path(images[1].get("path") or "").resolve()
    return path.parent == directory.resolve() and path.name.startswith("brush-") and path.suffix == ".png"
