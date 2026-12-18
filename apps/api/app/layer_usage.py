from __future__ import annotations

import math
from typing import Any


def _reported_layer_credits(status: dict[str, Any]):
    raw = status.get("raw_response") or {}
    value = (raw.get("data") or {}).get("creditsConsumed")
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(value) and value >= 0 else None


def layer_usage(job: dict[str, Any], status: dict[str, Any], returned_count: int) -> dict[str, Any]:
    options = job.get("resolved_options_json") or {}
    descriptions = options.get("layer_prompts") or []
    count = options.get("num_layers")
    estimated_images = len(descriptions) or (count if isinstance(count, int) else 6)
    summary = (job.get("preflight_json") or {}).get("pricing_summary") or {}
    return {"estimated_images": estimated_images, "returned_images": returned_count,
            "estimated_credits": (summary.get("total") or {}).get("estimated_credits"),
            "reported_credits": _reported_layer_credits(status)}
