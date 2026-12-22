from __future__ import annotations

from typing import Any


def is_seedance_model(model_key: Any) -> bool:
    normalized = str(model_key or "").strip().lower().replace("_", "-")
    return normalized in {"seedance-2.5", "seedance-2.6"} or normalized == "seedance-2.0" or normalized.startswith("seedance-2.0-")


def is_happywan_model(model_key: Any) -> bool:
    return str(model_key or "").strip().lower().replace("_", "-") in {"happywan", "happywan-prime"}


def is_frame_reference_video_model(model_key: Any) -> bool:
    return is_seedance_model(model_key) or is_happywan_model(model_key)


def end_frame_needs_start(model_key: Any, start_count: int, end_count: int) -> bool:
    return end_count > 0 and start_count == 0 and not is_happywan_model(model_key)
