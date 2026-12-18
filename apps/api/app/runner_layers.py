# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
"""Publish an ordered layer set through existing job/asset associations."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from PIL import Image

from . import kie_adapter, service, store
from .settings import settings
from .layer_usage import layer_usage

LAYERS_MODEL = "nano-banana-3-layer-decomposition"


def inspect_layer(path: Path) -> dict[str, Any]:
    # Read the original PNG without flattening, resizing or rewriting its alpha.
    with Image.open(path) as image:
        if image.format != "PNG":
            raise ValueError("Layer file is not a PNG.")
        image.load()
        has_alpha = "A" in image.getbands() or "transparency" in image.info
        alpha = image.convert("RGBA").getchannel("A").getextrema() if has_alpha else None
        return {"width": image.width, "height": image.height, "alpha": list(alpha) if alpha else None}


def _layer_label(descriptions: list[str], ordinal: int) -> str:
    if ordinal < len(descriptions):
        return descriptions[ordinal]
    return "Background" if ordinal == 0 else f"Layer {ordinal}"


def _download_layers(job: dict[str, Any], urls: list[Any], descriptions: list[str]):
    slots: list[dict[str, Any]] = []
    downloaded: list[tuple[dict[str, Any], Path, str]] = []
    seen: set[str] = set()
    # Assign ordinals BEFORE rejecting missing/duplicate URLs or failed files.
    for ordinal, value in enumerate(urls):
        slot: dict[str, Any] = {
            "ordinal": ordinal,
            "label": _layer_label(descriptions, ordinal),
        }
        slots.append(slot)
        url = value.strip() if isinstance(value, str) else ""
        if not url or url in seen:
            slot["status"] = "duplicate" if url else "missing"
            continue
        seen.add(url)
        destination = settings.downloads_dir / f"{job['job_id']}-output-{ordinal + 1}.png"
        try:
            kie_adapter.download_job_output(url, str(destination), "png")
        except Exception:
            slot["status"] = "download_failed"
            continue
        try:
            slot.update(inspect_layer(destination))
        except Exception:
            slot["status"] = "invalid_image"
            continue
        slot["status"] = "available"
        downloaded.append((slot, destination, url))
    return slots, downloaded


def _check_layer_alignment(slots, downloaded) -> None:
    background = slots[0] if slots else {}
    dimensions = (background.get("width"), background.get("height"))
    for slot, _, _ in downloaded:
        if dimensions != (slot["width"], slot["height"]):
            slot["status"] = "size_mismatch"
        elif slot["ordinal"] > 0 and slot["alpha"] is None:
            slot["status"] = "missing_alpha"


def _expected_layer_count(count: Any, descriptions: list[str], returned_count: int) -> int:
    if isinstance(count, int) and not isinstance(count, bool):
        return count
    return len(descriptions) or returned_count


def _layer_issues(slots, returned_count: int, expected_count: int) -> list[str]:
    issues = []
    if not 3 <= returned_count <= 6 or returned_count != expected_count:
        issues.append("The number of returned layers does not match the requested set.")
    if any(slot["status"] != "available" for slot in slots):
        issues.append("Some layers are missing or cannot be aligned. Available files can still be downloaded.")
    return issues


def _publish_layer_assets(job, group, downloaded):
    assets = []
    for slot, destination, url in downloaded:
        try:
            asset = service.publish_job_artifact(
                job, destination, url, output_index=slot["ordinal"] + 1,
                output_metadata={"result_group": group, "provider_ordinal": slot["ordinal"]},
            )
            slot["asset_id"] = asset["asset_id"]
            slot["original_path"] = asset.get("hero_original_path")
            assets.append(asset)
        except Exception:
            slot["status"] = "publish_failed"
            issue = f"Some {group['kind']} could not be saved. Available files can still be downloaded."
            if issue not in group["issues"]:
                group["issues"].append(issue)
    group["complete"] = not group["issues"] and all(slot.get("asset_id") for slot in group["slots"])
    return assets


def _persist_asset_groups(assets, group) -> None:
    # Include failures after this member, so a paginated gallery can reopen the
    # final set from any surviving asset after reload.
    for asset in assets:
        payload = dict(asset.get("payload_json") or {})
        graph = dict(payload.get("graph") or {})
        metadata = dict(graph.get("output_metadata") or {})
        metadata["result_group"] = group
        graph["output_metadata"] = metadata
        payload["graph"] = graph
        store.create_or_update_asset({**asset, "payload_json": payload})


def _complete_layer_job(job, status, group, assets) -> dict[str, Any]:
    latest = store.get_job(job["job_id"]) or job
    artifact = {**(latest.get("artifact_json") or {}), "result_group": group}
    updated = store.update_job(job["job_id"], {
        "status": "completed" if assets else "failed", "artifact_json": artifact,
        "final_status_json": {**status, "result_group": group},
        "finished_at": store.utcnow_iso(),
        "error": None if assets else "No usable files could be saved.",
    })
    store.append_job_event(job["job_id"], "completed" if assets else "failed", {
        "asset_ids": [asset["asset_id"] for asset in assets], "result_group": group,
    })
    return updated


def finalize_layer_job(job: dict[str, Any], status: dict[str, Any]) -> dict[str, Any]:
    urls = status.get("output_urls") or []
    options = job.get("resolved_options_json") or {}
    descriptions = options.get("layer_prompts") or []
    expected = _expected_layer_count(options.get("num_layers"), descriptions, len(urls))
    slots, downloaded = _download_layers(job, urls, descriptions)
    _check_layer_alignment(slots, downloaded)
    group: dict[str, Any] = {
        "kind": "layers", "group_id": job["job_id"], "expected_count": expected,
        "returned_count": len(urls), "complete": False,
        "issues": _layer_issues(slots, len(urls), expected), "slots": slots,
        "usage": layer_usage(job, status, len(urls)),
    }
    assets = _publish_layer_assets(job, group, downloaded)
    _persist_asset_groups(assets, group)
    return _complete_layer_job(job, status, group, assets)
