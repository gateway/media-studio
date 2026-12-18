from __future__ import annotations

from typing import Any

from .schemas import GraphOutputRef


def _legacy_layer_group(job, assets) -> dict[str, Any]:
    # Legacy completeness is unknown. Use persisted 1-based positions, never
    # timestamps, when exposing the available files.
    slots = []
    for asset in assets:
        graph = (asset.get("payload_json") or {}).get("graph") or {}
        index = graph.get("output_index")
        if isinstance(index, int) and index > 0:
            slots.append({"ordinal": index - 1, "asset_id": asset["asset_id"]})
    return {"group_id": job["job_id"], "complete": False, "slots": slots}


def _job_layer_group(job, assets) -> dict[str, Any]:
    group = (job.get("artifact_json") or {}).get("result_group") or (job.get("final_status_json") or {}).get("result_group")
    return group if isinstance(group, dict) else _legacy_layer_group(job, assets)


def layer_job_outputs(job: dict[str, Any], assets: list[dict[str, Any]]) -> list[GraphOutputRef]:
    group = _job_layer_group(job, assets)
    available_ids = {asset["asset_id"] for asset in assets}
    refs = []
    for slot in sorted(group.get("slots") or [], key=lambda item: item["ordinal"]):
        if slot.get("asset_id") not in available_ids:
            continue
        refs.append(GraphOutputRef(
            kind="asset", media_type="image", asset_id=slot["asset_id"], job_id=job["job_id"],
            metadata={"result_group_id": group["group_id"], "provider_ordinal": slot["ordinal"],
                      "result_group_complete": group["complete"], "layer_label": slot.get("label")},
        ))
    return refs
