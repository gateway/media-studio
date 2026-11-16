from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel, Field, FiniteFloat, TypeAdapter, ValidationError

from . import store
from .schemas import STUDIO_GUIDANCE_REVISION_PATTERN
from .settings import settings
from .store_image_guidance import ImageGuidanceError, ImageGuidanceStore


router = APIRouter(prefix="/media/image-guidance")


class EditorPoint(BaseModel):
    x: FiniteFloat
    y: FiniteFloat


class EditorMark(BaseModel):
    id: str
    tool: Literal["brush", "restore", "pen", "arrow", "rectangle", "ellipse", "text"]
    color: str = Field(pattern=r"^#[A-Fa-f0-9]{6}$")
    width: FiniteFloat = Field(gt=0)
    start: EditorPoint
    end: EditorPoint
    points: list[FiniteFloat]
    text: str


_marks = TypeAdapter(list[EditorMark])


def _source_original(source: str) -> Path:
    kind, _, source_id = source.partition(":")
    if kind == "asset":
        record = store.get_asset(source_id) or {}
        value = record.get("hero_original_path")
    elif kind == "reference":
        record = store.get_reference_media(source_id) or {}
        value = record.get("stored_path")
    else:
        value = None
    if not value:
        raise ImageGuidanceError("The original image for this editor draft is unavailable.")
    path = (settings.data_root / value).resolve()
    if not path.is_relative_to(settings.data_root.resolve()) or not path.is_file():
        raise ImageGuidanceError("The original image for this editor draft is unavailable.")
    return path


def _draft_response(draft):
    fields = ("source", "mode", "marks", "revision", "png_path")
    return {"draft": {field: draft[field] for field in fields} if draft else None}


@router.get("/{source}")
def get_image_guidance(source: str):
    try:
        return _draft_response(ImageGuidanceStore(settings.data_root).get(source))
    except ImageGuidanceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/{source}")
def save_image_guidance(
    source: str, mode: Literal["mask", "markup"] = Form(),
    marks: str = Form(max_length=1_048_576), png: UploadFile = File(),
):
    limit = settings.media_reference_import_max_bytes
    data = png.file.read(limit + 1)
    if not data or len(data) > limit:
        raise HTTPException(status_code=413, detail="Guidance PNG exceeds Studio's upload limit.")
    try:
        draft = ImageGuidanceStore(settings.data_root).apply(
            source, _source_original(source), mode, [mark.model_dump() for mark in _marks.validate_json(marks)], data,
        )
    except ValidationError as exc:
        raise HTTPException(status_code=400, detail="Invalid image editor marks.") from exc
    except ImageGuidanceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _draft_response(draft)


@router.delete("/{source}")
def clear_image_guidance(source: str, revision: str = Query(pattern=STUDIO_GUIDANCE_REVISION_PATTERN)):
    try:
        ImageGuidanceStore(settings.data_root).clear(source, revision)
    except ImageGuidanceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"draft": None}
