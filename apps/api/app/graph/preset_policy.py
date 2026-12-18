"""Model selection and visible option policy shared by preset graph callers."""
from __future__ import annotations

from typing import Any, Dict, List

from .. import kie_adapter
from .preset_catalog import MODEL_OPTION_FIELD_PREFIX


def compatible_preset_models(preset: Dict[str, Any]) -> List[str]:
    compatible = [str(item).strip() for item in (preset.get("applies_to_models_json") or []) if str(item).strip()]
    default_model = str(preset.get("model_key") or "").strip()
    if default_model and default_model not in compatible:
        compatible.insert(0, default_model)
    return compatible


def preset_model_for_validation(fields: Dict[str, Any], preset: Dict[str, Any]) -> tuple[str, List[str]]:
    compatible = compatible_preset_models(preset)
    selected = str(fields.get("preset_model_key") or "").strip()
    return selected or (compatible[0] if compatible else ""), compatible


def preset_model_for_execution(fields: Dict[str, Any], preset: Dict[str, Any]) -> str:
    selected, compatible = preset_model_for_validation(fields, preset)
    if selected and (not compatible or selected in compatible):
        return selected
    return compatible[0] if compatible else ""


def model_option_keys(model_key: str) -> set[str]:
    model = next((item for item in kie_adapter.list_models() if str(item.get("key") or "") == model_key), {})
    raw = model.get("raw") if isinstance(model, dict) else {}
    options = raw.get("options") if isinstance(raw, dict) else {}
    return {str(key) for key in options.keys()} if isinstance(options, dict) else set()


def preset_model_options(fields: Dict[str, Any], preset: Dict[str, Any], model_key: str) -> Dict[str, Any]:
    options = dict(preset.get("default_options_json") if isinstance(preset.get("default_options_json"), dict) else {})
    supported_options = model_option_keys(model_key)
    for field_id, value in fields.items():
        option_key = _visible_option_key(field_id, value, supported_options)
        if option_key:
            options[option_key] = value
    return options


def _visible_option_key(field_id: Any, value: Any, supported: set[str]) -> str:
    if not str(field_id).startswith(MODEL_OPTION_FIELD_PREFIX) or value is None or value == "":
        return ""
    option_key = str(field_id)[len(MODEL_OPTION_FIELD_PREFIX):]
    return option_key if not supported or option_key in supported else ""
