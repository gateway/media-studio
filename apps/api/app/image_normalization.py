"""In-memory Pillow normalization shared by image processing boundaries."""
from PIL import Image, ImageOps


def normalize_image(image: Image.Image) -> Image.Image:
    normalized = ImageOps.exif_transpose(image)
    return normalized if normalized.mode in {"RGB", "RGBA"} else normalized.convert("RGB")


def lanczos_resampling():
    return getattr(getattr(Image, "Resampling", Image), "LANCZOS", Image.LANCZOS)
