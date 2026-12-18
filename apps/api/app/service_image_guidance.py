from pathlib import Path
from typing import Any

from .nb3_brush import BRUSH_INSTRUCTIONS, brush_input_error, is_brush_pair
from .schemas import ValidateRequest
from .service_errors import ServiceError
from .settings import settings
from .store_image_guidance import GUIDANCE_ROLES, JOB_INPUT_DIRECTORY, ImageGuidanceError, ImageGuidanceStore


MASK_EDIT_INSTRUCTIONS = (
    "Apply the requested changes only within the transparent areas of the attached mask. "
    "Keep any replacement within the selected area. "
    "Preserve everything outside the mask, including the scene composition, subjects, lighting and camera position."
)


def apply_mask_edit_instructions(
    request: ValidateRequest, prompt: str | None, images: list[dict[str, Any]],
) -> str | None:
    if not (request.image_guidance or request._uses_saved_image_inputs):
        return prompt
    instructions = _guidance_instructions(request, images)
    if not instructions or not prompt or not prompt.strip() or instructions in prompt:
        return prompt
    return f"{prompt.rstrip()}\n\n{instructions}"


def _guidance_instructions(request: ValidateRequest, images: list[dict[str, Any]]) -> str | None:
    if request.model_key == "nano-banana-3" and is_brush_pair(images, settings.data_root / JOB_INPUT_DIRECTORY):
        error = brush_input_error(len(images) - 1, bool(request.videos), request.options)
        if error:
            raise ServiceError(error)
        return BRUSH_INSTRUCTIONS
    if any(item.get("role") == "mask" for item in images):
        return _mask_instructions(request.model_key)
    return None


def _mask_instructions(model_key: str) -> str:
    return MASK_EDIT_INSTRUCTIONS.replace("transparent areas", "white areas") if model_key == "nano-banana-3" else MASK_EDIT_INSTRUCTIONS


def guidance_input(request: ValidateRequest, images: list[dict[str, Any]]) -> dict[str, str] | None:
    guidance = request.image_guidance
    if not guidance:
        return None
    target = _guidance_target(request)
    if guidance.source != target or not _has_original(images):
        raise ServiceError("Image guidance must match the original image in position 1.")
    try:
        drafts = ImageGuidanceStore(settings.data_root)
        original = Path(images[0]["path"])
        guide = drafts.submission_input(target, guidance.revision, original)
        if request.model_key == "nano-banana-3" and guide["role"] == "markup":
            return _brush_input(request, images, drafts, target, original)
        return guide
    except ImageGuidanceError as exc:
        raise ServiceError(str(exc)) from exc


def _guidance_target(request: ValidateRequest) -> str:
    if request.source_asset_id:
        return f"asset:{request.source_asset_id}"
    reference_id = request.images[0].reference_id if request.images else None
    return f"reference:{reference_id}"


def _has_original(images: list[dict[str, Any]]) -> bool:
    return bool(images and images[0].get("path"))


def _brush_input(request: ValidateRequest, images: list[dict[str, Any]], drafts: ImageGuidanceStore, target: str, original: Path) -> dict[str, str]:
    error = brush_input_error(len(images), bool(request.videos), request.options)
    if error:
        raise ImageGuidanceError(error)
    clean, marked = drafts.brush_inputs(target, request.image_guidance.revision, original, request.options)
    images[0] = clean
    return marked


def retain_job_guidance(request: ValidateRequest, normalized_request: dict[str, Any]) -> None:
    draft = request.image_guidance
    if not draft or is_brush_pair(normalized_request.get("images") or [], settings.data_root / JOB_INPUT_DIRECTORY):
        return
    try:
        path = ImageGuidanceStore(settings.data_root).retain(draft.source, draft.revision)
    except (ImageGuidanceError, OSError) as exc:
        raise ServiceError(str(exc)) from exc
    for item in normalized_request.get("images") or []:
        if item.get("role") in GUIDANCE_ROLES:
            item["path"] = str(path)


def uses_retained_guidance(images: list[dict[str, Any]]) -> bool:
    retained = (settings.data_root / JOB_INPUT_DIRECTORY).resolve()
    return is_brush_pair(images, retained) or any(
        item.get("role") in GUIDANCE_ROLES and Path(item.get("path") or "").resolve().parent == retained
        for item in images
    )
