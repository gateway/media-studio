from .schemas import GraphOutputRef


def segment_job_outputs(job, assets):
    group = (job.get("artifact_json") or {}).get("result_group") or {}
    available = {asset["asset_id"] for asset in assets}
    refs = []
    for slot in sorted(group.get("slots") or [], key=lambda item: item["ordinal"]):
        if slot.get("asset_id") not in available:
            continue
        refs.append(GraphOutputRef(kind="asset", media_type="image", asset_id=slot["asset_id"], job_id=job["job_id"],
                                   metadata={"result_group_id": job["job_id"], "provider_ordinal": slot["ordinal"], "cutout_label": slot["label"],
                                             "placement": group.get("placement", "original"), "result_kind": "cutout"}))
    return refs
