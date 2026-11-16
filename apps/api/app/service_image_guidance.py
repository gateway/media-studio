from pathlib import Path
from typing import Any

from .schemas import ValidateRequest
from .service_errors import ServiceError
from .settings import settings
from .store_image_guidance import GUIDANCE_ROLES, JOB_INPUT_DIRECTORY, ImageGuidanceError, ImageGuidanceStore


def guidance_input(request: ValidateRequest, images: list[dict[str, Any]]) -> dict[str, str] | None:
    guidance = request.image_guidance
    if not guidance:
        return None
    source_asset_id = request.source_asset_id
    reference_id = request.images[0].reference_id if request.images else None
    target = f"asset:{source_asset_id}" if source_asset_id else f"reference:{reference_id}"
    if guidance.source != target or not images or not images[0].get("path"):
        raise ServiceError("Image guidance must match the original image in position 1.")
    try:
        return ImageGuidanceStore(settings.data_root).submission_input(
            target, guidance.revision, Path(images[0]["path"]),
        )
    except ImageGuidanceError as exc:
        raise ServiceError(str(exc)) from exc


def retain_job_guidance(request: ValidateRequest, normalized_request: dict[str, Any]) -> None:
    draft = request.image_guidance
    if not draft:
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
    return any(
        item.get("role") in GUIDANCE_ROLES and Path(item.get("path") or "").resolve().parent == retained
        for item in images
    )
