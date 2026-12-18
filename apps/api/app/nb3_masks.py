# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Adapt Studio's separate mask role to NB3's URL-only provider option.

Editable drafts keep GPT alpha semantics. Only the upload copy becomes luminance:
transparent selection becomes white; opaque preserved pixels become black.
"""
from contextlib import contextmanager
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageChops, ImageOps

MASK_VALIDATION_URL = "https://tempfile.redpandaai.co/studio-mask.png"
MAX_MASK_BYTES = 50 * 1024**2


def split_mask_request(raw: dict) -> tuple[dict, dict | None]:
    if raw.get("model_key") != "nano-banana-3":
        return raw, None
    images = raw.get("images", [])
    masks = list(filter(_is_mask, images))
    if not masks:
        return raw, None
    _require_single_mask(masks, raw)
    mask = masks[0]
    references = [item for item in images if item is not mask]
    options = {**(raw.get("options") or {}), "mask_url": mask.get("url") or MASK_VALIDATION_URL}
    return {**raw, "images": references, "options": options}, mask


def _is_mask(item) -> bool:
    return isinstance(item, dict) and item.get("role") == "mask"


def _require_single_mask(masks: list, raw: dict) -> None:
    if len(masks) != 1 or (raw.get("options") or {}).get("mask_url"):
        raise ValueError("Use one selection for image 1.")


def mask_input_error(image_count: int, has_video: bool, options: dict) -> str | None:
    if not 1 <= image_count <= 13:
        return "Use 1–13 images with a selection on image 1."
    if has_video:
        return "Remove the video to use the selected area."
    if options.get("aspect_ratio") not in (None, "", "auto"):
        return "Set Aspect ratio to Auto to use the selected area."
    if options.get("background") not in (None, "", "auto"):
        return "Set Background to Auto to use the selected area."
    return None


def mask_png(image: Image.Image) -> bytes:
    rgba = image.convert("RGBA")
    alpha = rgba.getchannel("A")
    if alpha.getextrema()[0] < 255:
        grayscale = ImageOps.invert(alpha)
    else:
        red, green, blue = rgba.convert("RGB").split()
        if ImageChops.difference(red, green).getbbox() or ImageChops.difference(red, blue).getbbox():
            raise ValueError("Use a black and white PNG selection.")
        grayscale = red
    if not grayscale.getextrema()[1]:
        raise ValueError("Paint an area to change, or clear the selection.")
    buffer = BytesIO()
    grayscale.save(buffer, format="PNG")
    value = buffer.getvalue()
    if len(value) > MAX_MASK_BYTES:
        raise ValueError("The selection must be 50 MB or smaller.")
    return value


def local_mask_png(mask: dict, references: list) -> bytes | None:
    path = mask.get("path")
    if not path:
        if not mask.get("url"):
            raise ValueError("The selection image is unavailable.")
        return None
    try:
        if Path(path).stat().st_size > MAX_MASK_BYTES:
            raise ValueError("The selection must be 50 MB or smaller.")
        with Image.open(path) as image:
            if image.format != "PNG":
                raise ValueError("Use a PNG selection.")
            _require_target_size(image.size, references)
            return mask_png(image)
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Could not read the selection image. Reopen image 1 and try again.") from exc


def _require_target_size(size: tuple, references: list) -> None:
    first = references[0] if references else None
    if not isinstance(first, dict) or not first.get("path"):
        return
    with Image.open(first["path"]) as source:
        display_size = source.size[::-1] if source.getexif().get(274) in {5, 6, 7, 8} else source.size
        if size != display_size:
            raise ValueError("The selection must match the displayed dimensions of image 1.")


@contextmanager
def prepared_mask_request(raw: dict, kie_api):
    mapped, mask = split_mask_request(raw)
    if mask is None:
        yield raw, []
        return
    png = local_mask_png(mask, mapped["images"])
    if png is None:
        yield mapped, []
        return
    # The provider SDK accepts URLs for this option, so upload the local PNG
    # explicitly before handing the remaining reference uploads to the SDK.
    with TemporaryDirectory(prefix="studio-nb3-mask-") as directory:
        path = Path(directory) / "selection.png"
        path.write_bytes(png)
        from kie_api.clients.upload import UploadClient
        with UploadClient(kie_api.KieSettings()) as client:
            upload = client.upload_file_stream(str(path), file_name="selection.png")
        url = upload.download_url or upload.file_url
        if not url:
            raise ValueError("Could not upload the selection image.")
        mapped["options"]["mask_url"] = url
        yield mapped, [upload.model_dump(mode="json")]
