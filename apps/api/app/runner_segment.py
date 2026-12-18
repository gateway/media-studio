# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Retain ordered standalone cutouts, without creating an editable layer stack."""
from .runner_layers import _download_layers, _publish_layer_assets, _persist_asset_groups, _complete_layer_job


def finalize_segment_job(job, status):
    options = job.get("resolved_options_json") or {}
    descriptions = options.get("objects") or []
    expected = len(descriptions) or 1
    urls = status.get("output_urls") or []
    labels = _cutout_labels(descriptions, options.get("placement", "original"), len(urls))
    slots, downloaded = _download_layers(job, urls, labels)
    for slot, _, _ in downloaded:
        if slot["alpha"] is None:
            slot["status"] = "missing_alpha"
    issues = _cutout_issues(slots, len(urls), expected)
    group = {"kind": "cutouts", "group_id": job["job_id"], "placement": options.get("placement", "original"),
             "expected_count": expected, "returned_count": len(urls), "complete": False,
             "slots": slots, "issues": issues}
    assets = _publish_layer_assets(job, group, downloaded)
    _persist_asset_groups(assets, group)
    return _complete_layer_job(job, status, group, assets)


def _cutout_issues(slots, returned, expected):
    issues = []
    if returned != expected:
        issues.append("The number of returned cutouts does not match the requested objects.")
    if any(slot["status"] != "available" for slot in slots):
        issues.append("Some cutouts are unavailable. The remaining files can still be used.")
    return issues


def _cutout_labels(descriptions, placement, returned):
    location = "Centered cutout" if placement == "centered" else "Original position"
    names = list(descriptions or ["Marked object"])
    names.extend(f"Cutout {index + 1}" for index in range(len(names), returned))
    return [f"{name} · {location}" for name in names]
