# Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
from __future__ import annotations

import importlib
import math
import sys
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Iterable, Optional

from urllib.parse import urlparse

from .model_support import derive_studio_model_support, spec_fingerprint
from .pricing import normalize_pricing_snapshot
from .settings import settings


_pricing_snapshot_cache: Optional[Dict[str, Any]] = None
_pricing_snapshot_cache_expires_at: Optional[datetime] = None
_KLING_MOTION_CONTROL_MODEL_KEYS = {"kling-2.6-motion", "kling-3.0-motion"}


def _maybe_add_kie_repo_to_path() -> None:
    if not settings.kie_api_repo_path:
        return
    for candidate in (settings.kie_api_repo_path / "src", settings.kie_api_repo_path):
        if candidate.exists():
            value = str(candidate)
            if value not in sys.path:
                sys.path.insert(0, value)


def _configured_repo_prefixes() -> tuple[str, ...]:
    if not settings.kie_api_repo_path:
        return ()
    prefixes = []
    for candidate in (settings.kie_api_repo_path / "src", settings.kie_api_repo_path):
        if candidate.exists():
            prefixes.append(str(candidate.resolve()))
    return tuple(prefixes)


def _module_uses_configured_repo(module: Any) -> bool:
    module_file = getattr(module, "__file__", None)
    if not module_file:
        return False
    try:
        resolved = str(Path(module_file).resolve())
    except Exception:
        resolved = str(module_file)
    return any(resolved.startswith(prefix) for prefix in _configured_repo_prefixes())


def _drop_stale_kie_modules() -> None:
    for name in sorted([key for key in sys.modules if key == "kie_api" or key.startswith("kie_api.")], reverse=True):
        sys.modules.pop(name, None)
    importlib.invalidate_caches()


@lru_cache(maxsize=1)
def get_kie_module():
    _maybe_add_kie_repo_to_path()
    try:
        import kie_api
    except ImportError:
        _maybe_add_kie_repo_to_path()
        import kie_api
        return kie_api

    if settings.kie_api_repo_path and not _module_uses_configured_repo(kie_api):
        _drop_stale_kie_modules()
        _maybe_add_kie_repo_to_path()
        import kie_api

    return kie_api


@lru_cache(maxsize=1)
def get_registry():
    return get_kie_module().load_registry()


def _dump(value: Any) -> Dict[str, Any]:
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json")
    return dict(value)


def _media_types_for_spec(spec: Any) -> list[str]:
    return [
        media_type
        for media_type, input_spec in spec.inputs.items()
        if (input_spec.required_max or 0) > 0 or input_spec.required_min > 0
    ]


def _input_patterns_for_spec(spec: Any) -> list[str]:
    by_pattern = getattr(spec.prompt, "default_profile_keys_by_input_pattern", {}) or {}
    dynamic_patterns = [str(key.value if hasattr(key, "value") else key) for key in by_pattern.keys()]
    if dynamic_patterns:
        return dynamic_patterns
    if spec.key == "kling-2.6-i2v":
        return ["single_image"]
    if spec.key == "kling-2.6-t2v":
        return ["prompt_only"]
    if spec.key == "kling-2.6-motion":
        return ["motion_control"]
    if spec.key == "kling-3.0-i2v":
        return ["single_image", "first_last_frames"]
    if spec.key == "kling-3.0-motion":
        return ["motion_control"]
    if spec.key == "kling-3.0-t2v":
        return ["prompt_only"]
    if spec.key in {"nano-banana-2", "nano-banana-pro"}:
        return ["prompt_only", "single_image", "image_edit"]
    # This verified utility has no prompt profiles; other empty-pattern cards stay gated.
    return {"nano-banana-3-upscale": ["single_image"]}.get(spec.key, [])


def _registry_spec_version() -> str:
    registry = get_registry()
    return spec_fingerprint([spec.model_dump(mode="json") for spec in registry.iter_models()])


def _enrich_model_item(item: Dict[str, Any], spec_version: str) -> Dict[str, Any]:
    enriched = dict(item)
    enriched.update(derive_studio_model_support(enriched))
    if enriched["studio_exposed"] and enriched["studio_unsupported_option_keys"]:
        # Optional controls may be omitted only when the SDK accepts the remaining
        # contract. This also catches conditional requirements absent from the card.
        if not _minimal_model_request_validates(enriched):
            reason = "This tool needs controls that Studio cannot safely provide yet."
            enriched.update(
                studio_exposed=False,
                studio_support_status="unsupported",
                studio_hidden_reason=reason,
                studio_support_summary=reason,
            )
    enriched["kie_spec_version"] = spec_version
    return enriched


def _minimal_model_request_validates(model: Dict[str, Any]) -> bool:
    raw = model["raw"]
    request: Dict[str, Any] = {
        "model_key": model["key"],
        "task_mode": raw["task_modes"][0],
        "prompt": "Describe this scene." if raw.get("prompt", {}).get("required") else None,
        "enhance": False,
        "prompt_policy": "off",
        "options": {
            option["key"]: option["default"]
            for option in model["studio_dynamic_options"]
            if option.get("default") is not None
        },
    }
    if model["key"] == "nano-banana-3-segment":
        # A supported target control can satisfy the conditional selector rule.
        request["options"]["objects"] = ["Object to cut out"]
    # Validation uses metadata-only remote references: no upload, file or network IO.
    for media_type, request_key, extension in (
        ("image", "images", "png"), ("video", "videos", "mp4"), ("audio", "audios", "mp3"),
    ):
        minimum = raw["inputs"].get(media_type, {}).get("required_min", 0)
        request[request_key] = [
            {"url": f"https://example.invalid/catalog-{index}.{extension}", "duration_seconds": 5}
            for index in range(minimum)
        ]
    request_errors = importlib.import_module("kie_api.exceptions")
    try:
        validation = validate_request(request)
    except (ValueError, request_errors.RequestNormalizationError, request_errors.SpecValidationError):
        # A malformed candidate must not take the other catalog cards offline.
        return False
    return validation["state"] in {"ready", "ready_with_defaults", "ready_with_warning"}


def model_diagnostics() -> Dict[str, Any]:
    registry = get_registry()
    raw_specs = [spec.model_dump(mode="json") for spec in registry.iter_models()]
    spec_version = spec_fingerprint(raw_specs)
    model_items = [_enrich_model_item(_base_model_item(spec), spec_version) for spec in registry.iter_models()]
    exposed_count = sum(1 for item in model_items if item.get("studio_exposed") is not False)
    module_file = getattr(get_kie_module(), "__file__", None)
    pricing = pricing_snapshot(force_refresh=False)
    return {
        "kie_api_module_path": str(Path(module_file).resolve()) if module_file else None,
        "kie_spec_version": spec_version,
        "kie_models_total": len(model_items),
        "kie_models_studio_exposed": exposed_count,
        "kie_models_studio_hidden": len(model_items) - exposed_count,
        "pricing_version": pricing.get("version"),
        "pricing_source": pricing.get("source"),
    }


def _studio_image_guidance(spec: Any) -> Dict[str, list[str]]:
    if spec.key == "nano-banana-3-segment":
        return {"markup": []}
    if spec.key == "nano-banana-3":
        return {"mask": [], "markup": []}
    # The SDK exposes these role declarations from its local edit validator.
    contract = getattr(get_kie_module(), "_gpt_image_2_6", None)
    if spec.key not in getattr(contract, "MODEL_KEYS", ()):
        return {}
    if "image_edit" not in [mode.value for mode in spec.task_modes]:
        return {}
    excluded_outputs = {"mask": ["gif", "svg"], "markup": []}
    return {
        role.value: excluded_outputs[role.value]
        for role in getattr(contract, "EDIT_ROLE_FIELDS", {})
        if role.value in excluded_outputs
    }


def _base_model_item(spec: Any) -> Dict[str, Any]:
    return {
        "key": spec.key,
        "label": spec.label,
        "provider_model": spec.provider_model,
        "task_modes": [mode.value for mode in spec.task_modes],
        "media_types": _media_types_for_spec(spec),
        "input_patterns": _input_patterns_for_spec(spec),
        "supports_output_count": spec.key not in {"nano-banana-3-upscale", "nano-banana-3-layer-decomposition", "nano-banana-3-segment"},
        "raw": spec.model_dump(mode="json"),
        "studio_image_guidance": _studio_image_guidance(spec),
    }


def list_models() -> list:
    registry = get_registry()
    spec_version = _registry_spec_version()
    items = []
    for spec in registry.iter_models():
        items.append(_enrich_model_item(_base_model_item(spec), spec_version))
    items.sort(key=lambda item: item["label"].lower())
    return items


def get_model(model_key: str) -> Dict[str, Any]:
    spec = get_registry().get_model(model_key)
    return _enrich_model_item(_base_model_item(spec), _registry_spec_version())


def pricing_snapshot(*, force_refresh: bool = False) -> Dict[str, Any]:
    global _pricing_snapshot_cache
    global _pricing_snapshot_cache_expires_at

    if (
        not force_refresh
        and _pricing_snapshot_cache is not None
        and _pricing_snapshot_cache_expires_at is not None
        and datetime.now(timezone.utc) < _pricing_snapshot_cache_expires_at
    ):
        cached = dict(_pricing_snapshot_cache)
        cached["is_stale"] = _pricing_snapshot_is_stale(cached)
        return cached

    try:
        payload = _dump(get_kie_module().registry.loader.load_latest_pricing_snapshot())
        normalized = normalize_pricing_snapshot(payload, cache_status="resource_snapshot")
        normalized["is_stale"] = _pricing_snapshot_is_stale(normalized)
        _pricing_snapshot_cache = normalized
        _pricing_snapshot_cache_expires_at = _next_pricing_cache_expiry()
        return dict(normalized)
    except Exception:
        normalized = normalize_pricing_snapshot(
            {"refreshed_at": None, "source_kind": "unavailable", "rules": []},
            cache_status="unavailable",
        )
        normalized["is_stale"] = True
        return normalized


def refresh_pricing_snapshot() -> Dict[str, Any]:
    global _pricing_snapshot_cache
    global _pricing_snapshot_cache_expires_at

    try:
        pricing_refresh = importlib.import_module("kie_api.services.pricing_refresh")
        capture = pricing_refresh.fetch_site_pricing_catalog()
        snapshot = pricing_refresh.build_supported_model_snapshot(capture)
        normalized = normalize_pricing_snapshot(
            _dump(snapshot),
            cache_status="refreshed_live",
        )
        normalized["is_stale"] = False
        _pricing_snapshot_cache = normalized
        _pricing_snapshot_cache_expires_at = _next_pricing_cache_expiry()
        return dict(normalized)
    except Exception as exc:
        fallback = pricing_snapshot(force_refresh=False)
        fallback["refresh_error"] = str(exc)
        fallback["cache_status"] = fallback.get("cache_status") or "resource_snapshot"
        fallback["is_stale"] = _pricing_snapshot_is_stale(fallback)
        notes = [str(note) for note in fallback.get("notes") or []]
        notes.append(f"Pricing refresh failed: {exc}")
        fallback["notes"] = notes
        return fallback


def refresh_pricing_snapshot_if_stale() -> Dict[str, Any]:
    snapshot = pricing_snapshot(force_refresh=False)
    if _pricing_snapshot_is_stale(snapshot):
        return refresh_pricing_snapshot()
    snapshot["is_stale"] = False
    return snapshot


def get_credit_balance() -> Dict[str, Any]:
    if not settings.kie_api_key:
        return {"available_credits": None, "reason": "KIE_API_KEY not configured"}
    return _dump(get_kie_module().get_credit_balance())


def estimate_request_cost(raw_request: Dict[str, Any], *, snapshot: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    kie_api = get_kie_module()
    snapshot = snapshot if snapshot is not None else pricing_snapshot(force_refresh=False)
    estimate_request = _request_with_derived_pricing_options(raw_request)
    estimated = _dump(
        kie_api.estimate_request_cost(
            kie_api.RawUserRequest(**estimate_request),
            get_registry(),
            pricing_registry=_active_pricing_registry(snapshot),
        )
    )
    return _with_second_billing_duration_fallback(estimated, estimate_request, snapshot)


def _active_pricing_registry(snapshot: Dict[str, Any]):
    # Reuse the admin snapshot, excluding Studio-only cache/display metadata.
    get_kie_module()
    pricing_models = importlib.import_module("kie_api.registry.models")
    pricing_service = importlib.import_module("kie_api.services.pricing")
    payload = {
        name: snapshot[name]
        for name in pricing_models.PricingSnapshot.model_fields
        if snapshot.get(name) is not None
    }
    payload.setdefault("version", "unavailable")
    payload.setdefault("label", "Unavailable pricing")
    return pricing_service.PricingRegistry(pricing_models.PricingSnapshot(**payload))


def needs_duration_aware_estimate(raw_request: Dict[str, Any]) -> bool:
    return _motion_control_video_duration_seconds(raw_request) is not None


def _request_with_derived_pricing_options(raw_request: Dict[str, Any]) -> Dict[str, Any]:
    duration_seconds = _motion_control_video_duration_seconds(raw_request)
    if duration_seconds is None:
        return raw_request
    request = dict(raw_request)
    options = dict(request.get("options") if isinstance(request.get("options"), dict) else {})
    options["duration"] = int(math.ceil(duration_seconds))
    request["options"] = options
    return request


def _motion_control_video_duration_seconds(raw_request: Dict[str, Any]) -> Optional[float]:
    model_key = str(raw_request.get("model_key") or "").strip()
    task_mode = str(raw_request.get("task_mode") or "").strip()
    if model_key not in _KLING_MOTION_CONTROL_MODEL_KEYS or task_mode != "motion_control":
        return None
    return _first_video_duration_seconds(raw_request.get("videos"))


def _first_video_duration_seconds(videos: Any) -> Optional[float]:
    if not isinstance(videos, list):
        return None
    for item in videos:
        if not isinstance(item, dict):
            continue
        duration = _number_or_none(item.get("duration_seconds"))
        if duration is not None and duration > 0:
            return duration
    return None


def _number_or_none(value: Any) -> Optional[float]:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)) and math.isfinite(float(value)):
        return float(value)
    if isinstance(value, str) and value.strip():
        try:
            parsed = float(value.strip())
        except ValueError:
            return None
        return parsed if math.isfinite(parsed) else None
    return None


def _with_second_billing_duration_fallback(estimated: Dict[str, Any], raw_request: Dict[str, Any], snapshot: Dict[str, Any]) -> Dict[str, Any]:
    model_key = str(raw_request.get("model_key") or "").strip()
    duration = _number_or_none((raw_request.get("options") or {}).get("duration") if isinstance(raw_request.get("options"), dict) else None)
    if not model_key or duration is None or duration <= 0:
        return estimated
    rule = _pricing_rule_for_model(model_key, snapshot)
    if not rule or str(rule.get("billing_unit") or "").strip().lower() != "second":
        return estimated
    duration_multiplier = _pricing_multiplier(rule, "duration", raw_request, fallback=math.ceil(duration))
    if duration_multiplier is None:
        return estimated
    estimated_credits = _number_or_none(rule.get("base_credits"))
    estimated_cost_usd = _number_or_none(rule.get("base_cost_usd"))
    if estimated_credits is None and estimated_cost_usd is None:
        return estimated
    estimated_credits = estimated_credits * duration_multiplier if estimated_credits is not None else None
    estimated_cost_usd = estimated_cost_usd * duration_multiplier if estimated_cost_usd is not None else None
    multipliers = rule.get("multipliers") if isinstance(rule.get("multipliers"), dict) else {}
    for option_key in multipliers.keys():
        if option_key == "duration":
            continue
        multiplier = _pricing_multiplier(rule, str(option_key), raw_request)
        if multiplier is None:
            applied_multipliers = estimated.get("applied_multipliers") if isinstance(estimated.get("applied_multipliers"), dict) else {}
            multiplier = _number_or_none(applied_multipliers.get(str(option_key)))
        if multiplier is None:
            continue
        estimated_credits = estimated_credits * multiplier if estimated_credits is not None else None
        estimated_cost_usd = estimated_cost_usd * multiplier if estimated_cost_usd is not None else None
    resolved = dict(estimated)
    if estimated_credits is not None:
        resolved["estimated_credits"] = round(estimated_credits, 4)
    if estimated_cost_usd is not None:
        resolved["estimated_cost_usd"] = round(estimated_cost_usd, 4)
    resolved["billing_unit"] = "second"
    assumptions = [str(item) for item in (resolved.get("assumptions") or [])]
    assumptions.append("Duration pricing used videos[].duration_seconds rounded up to the next whole second.")
    resolved["assumptions"] = assumptions
    return resolved


def _pricing_rule_for_model(model_key: str, snapshot: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    rules = snapshot.get("rules") or []
    for rule in rules:
        if isinstance(rule, dict) and str(rule.get("model_key") or "") == model_key:
            return rule
    return None


def _pricing_multiplier(
    rule: Dict[str, Any],
    option_key: str,
    raw_request: Dict[str, Any],
    *,
    fallback: Optional[float] = None,
) -> Optional[float]:
    multipliers = rule.get("multipliers") if isinstance(rule.get("multipliers"), dict) else {}
    value_map = multipliers.get(option_key) if isinstance(multipliers.get(option_key), dict) else None
    if value_map is None:
        return fallback
    options = raw_request.get("options") if isinstance(raw_request.get("options"), dict) else {}
    option_value = _pricing_option_value(options.get(option_key))
    return _number_or_none(value_map.get(option_value)) if option_value in value_map else fallback


def _pricing_option_value(value: Any) -> str:
    if value is None:
        return "__missing__"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)) and float(value).is_integer():
        return str(int(value))
    return str(value).strip().lower()


def resolve_prompt_context(raw_request: Dict[str, Any]) -> Dict[str, Any]:
    return _dump(get_kie_module().resolve_prompt_context(get_kie_module().RawUserRequest(**raw_request), get_registry()))


def validate_request(raw_request: Dict[str, Any]) -> Dict[str, Any]:
    from .still_image_references import apply_still_reference_readiness
    from .nb3_masks import local_mask_png, split_mask_request
    from .nb3_segment import marked_png, split_segment_request
    segment_request, mark = split_segment_request(raw_request)
    mapped, mask = split_mask_request(segment_request)
    result = _dump(get_kie_module().validate_request(get_kie_module().RawUserRequest(**mapped), get_registry()))
    if mask:
        try:
            local_mask_png(mask, mapped["images"])
        except ValueError as exc:
            result["state"] = "invalid"
            result["impossible_inputs"].append({"field": "images", "code": "invalid_mask", "message": str(exc)})
        normalized = result.get("normalized_request")
        if normalized:
            normalized["images"].append({"media_type": "image", **mask})
            normalized["options"].pop("mask_url", None)
    if mark:
        try:
            marked_png(mark, mapped["images"])
        except ValueError as exc:
            result["state"] = "invalid"
            result["impossible_inputs"].append({"field": "images", "code": "invalid_marked_copy", "message": str(exc)})
        normalized = result.get("normalized_request")
        if normalized:
            normalized["images"].append({"media_type": "image", **mark})
            normalized["options"].pop("marked_image_url", None)
    return apply_still_reference_readiness(result)


def run_preflight(validation_or_request: Any, *, snapshot: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    kie_api = get_kie_module()
    if isinstance(validation_or_request, dict):
        if "state" in validation_or_request:
            validation_or_request = kie_api.ValidationResult(**validation_or_request)
        else:
            validation_or_request = kie_api.RawUserRequest(**validation_or_request)
    snapshot = snapshot if snapshot is not None else pricing_snapshot(force_refresh=False)
    return _dump(kie_api.run_preflight(
        validation_or_request,
        get_registry(),
        pricing_registry=_active_pricing_registry(snapshot),
    ))


def dry_run_prompt_enhancement(raw_request: Dict[str, Any]) -> Dict[str, Any]:
    return _dump(get_kie_module().dry_run_prompt_enhancement(get_kie_module().RawUserRequest(**raw_request), get_registry()))


def prepare_request_for_submission(raw_request: Dict[str, Any]) -> Dict[str, Any]:
    if raw_request.get("model_key") in {"nano-banana-3", "nano-banana-3-segment"}:
        validation = validate_request(raw_request)
        if validation["state"] not in {"ready", "ready_with_defaults", "ready_with_warning"}:
            issues = validation.get("impossible_inputs") or validation.get("missing_inputs") or []
            raise ValueError(issues[0]["message"] if issues else "Check the image references before generating.")
    from .nb3_masks import prepared_mask_request
    from .nb3_segment import prepared_segment_request
    with prepared_segment_request(raw_request, get_kie_module()) as (segment_request, marked_uploads), prepared_mask_request(segment_request, get_kie_module()) as (mapped, mask_uploads):
        prepared = get_kie_module().prepare_request_for_submission(
            get_kie_module().RawUserRequest(**mapped), get_registry(),
        )
        result = _dump(prepared)
        result["upload_results"] = [*marked_uploads, *mask_uploads, *result.get("upload_results", [])]
        return result


def submit_request(prepared_payload: Dict[str, Any]) -> Dict[str, Any]:
    if not settings.media_enable_live_submit or not settings.kie_api_key:
        raise RuntimeError("Live submit disabled or KIE_API_KEY not configured.")
    kie_api = get_kie_module()
    prepared = kie_api.PreparedRequest(**prepared_payload)
    return _dump(kie_api.submit_prepared_request(prepared, get_registry()))


def poll_task(task_id: str, model_key: Optional[str] = None) -> Dict[str, Any]:
    kie_api = get_kie_module()
    client = kie_api.clients.status.StatusClient(kie_api.KieSettings(), registry=get_registry())
    return _dump(client.get_status(task_id, model_key=model_key))


def download_output_file(source_url: str, destination_path: str) -> Dict[str, Any]:
    return _dump(get_kie_module().download_output_file(source_url, destination_path))


def download_job_output(source_url: str, destination_path: str, output_format: Optional[str]) -> Dict[str, Any]:
    if output_format != "svg" or urlparse(source_url).hostname != "getapib.org":
        return download_output_file(source_url, destination_path)
    # KIE returns this exact host for SVG generation in its authenticated task status.
    kie_api = get_kie_module()
    svg_settings = kie_api.KieSettings(api_key=None, trusted_download_hosts=["getapib.org"])
    with kie_api.clients.DownloadClient(svg_settings) as client:
        return _dump(client.download_to_path(source_url, destination_path, anonymous=True))


def identify_image_mime_type(path: Path) -> Optional[str]:
    return get_kie_module().artifacts.image_metadata(path, include_sha256=False, include_animation=False)["mime_type"]


def create_run_artifact(request_payload: Dict[str, Any]) -> Dict[str, Any]:
    kie_api = get_kie_module()
    request = kie_api.RunArtifactCreateRequest(**request_payload)
    artifact = kie_api.create_run_artifact(request, output_root=settings.outputs_dir)
    return _dump(artifact)


def verify_callback_request(payload: Dict[str, Any], headers: Dict[str, Any]) -> Dict[str, Any]:
    _maybe_add_kie_repo_to_path()
    callbacks = importlib.import_module("kie_api.clients.callbacks")
    config = importlib.import_module("kie_api.config")
    kie_settings = config.KieSettings()
    secret = str(getattr(kie_settings, "webhook_secret", "") or "").strip()
    if not secret:
        raise RuntimeError("KIE callback verification is not configured.")
    verify_request = getattr(callbacks, "verify_callback_request", None)
    if callable(verify_request):
        event = verify_request(
            payload,
            headers,
            secret=secret,
            settings=kie_settings,
        )
        return _dump(event)

    verify_signature = getattr(callbacks, "verify_callback_signature", None)
    parse_event = getattr(callbacks, "parse_callback_event", None)
    if not callable(verify_signature) or not callable(parse_event):
        raise RuntimeError("KIE callback verification helpers are unavailable.")

    max_age_seconds = int(
        getattr(kie_settings, "callback_max_age_seconds", None)
        or getattr(settings, "kie_callback_max_age_seconds", 300)
        or 300
    )
    signature_ok = verify_signature(
        payload,
        headers,
        secret=secret,
        max_age_seconds=max_age_seconds,
    )
    if not signature_ok:
        raise RuntimeError("Callback signature validation failed.")

    event = parse_event(payload)
    event_payload = _dump(event)
    task_id = str(event_payload.get("task_id") or "").strip()
    if not task_id:
        raise RuntimeError("Callback payload does not contain a usable task id.")

    for url in _trusted_callback_output_urls(event_payload.get("output_urls")):
        if not _is_trusted_callback_output_url(kie_settings, url):
            raise RuntimeError(f"Callback output URL host is not trusted: {url!r}")
    return event_payload


def _next_pricing_cache_expiry() -> datetime:
    return datetime.now(timezone.utc) + timedelta(
        hours=max(1, settings.media_pricing_cache_hours)
    )


def _pricing_snapshot_is_stale(snapshot: Dict[str, Any]) -> bool:
    observed_at = _pricing_snapshot_observed_at(snapshot)
    if observed_at is None:
        return True
    if observed_at.hour == 0 and observed_at.minute == 0 and observed_at.second == 0 and observed_at.microsecond == 0:
        return observed_at.date() < datetime.now(timezone.utc).date()
    max_age = timedelta(hours=max(1, settings.media_pricing_cache_hours))
    return datetime.now(timezone.utc) - observed_at > max_age


def _pricing_snapshot_observed_at(snapshot: Dict[str, Any]) -> Optional[datetime]:
    raw_value = snapshot.get("refreshed_at") or snapshot.get("released_on")
    if not raw_value:
        return None
    text = str(raw_value).strip()
    if not text:
        return None
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _trusted_callback_output_urls(value: Any) -> Iterable[str]:
    if isinstance(value, str):
        return [value]
    if not isinstance(value, (list, tuple)):
        return []
    return [item for item in value if isinstance(item, str) and item.strip()]


def _is_trusted_callback_output_url(kie_settings: Any, value: str) -> bool:
    explicit = getattr(kie_settings, "is_trusted_callback_output_url", None)
    if callable(explicit):
        return bool(explicit(value))

    uploaded = getattr(kie_settings, "is_trusted_uploaded_url", None)
    if callable(uploaded) and uploaded(value):
        return True

    host = urlparse(value).hostname
    if not host:
        return False
    trusted_hosts = getattr(kie_settings, "callback_trusted_output_hosts", None)
    if not trusted_hosts:
        trusted_hosts = (
            "tempfile.redpandaai.co",
            "kieai.redpandaai.co",
            "tempfile.aiquickdraw.com",
            "ark-acg-cn-beijing.tos-cn-beijing.volces.com",
        )
    return any(
        host == str(trusted_host) or host.endswith(f".{trusted_host}")
        for trusted_host in trusted_hosts
        if str(trusted_host).strip()
    )
