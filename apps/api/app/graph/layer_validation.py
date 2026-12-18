from __future__ import annotations

from .schemas import GraphError


def _description_limits(field):
    return int(field.min or 3), int(field.max or 6), int(field.max_chars or 500)


def _invalid_description(value, max_chars: int) -> bool:
    if not isinstance(value, str):
        return True
    return not value.strip() or len(value) > max_chars


def _description_error(value, field):
    if value is None:
        return None
    if not isinstance(value, list):
        return "Layer descriptions must be an ordered list."
    minimum, maximum, max_chars = _description_limits(field)
    if len(value) < minimum or len(value) > maximum:
        return f"Use {minimum}–{maximum} layer descriptions, or remove the list."
    if any(_invalid_description(item, max_chars) for item in value):
        return f"Complete every layer description using 1–{max_chars} characters."
    return None


def _count_error(value, descriptions):
    count = str(value)
    if count not in {"auto", "3", "4", "5", "6"}:
        return "Choose Auto or 3–6 layers."
    if isinstance(descriptions, list) and count != "auto" and len(descriptions) != int(count):
        return "Match Layers to the number of descriptions, or choose Auto."
    return None


def validate_layer_settings(node, definition, errors) -> None:
    if definition.source.get("model_key") != "nano-banana-3-layer-decomposition":
        return
    fields = {field.id: field for field in definition.fields}
    descriptions = node.fields.get("layer_prompts")
    issues = {
        "layer_prompts": _description_error(descriptions, fields["layer_prompts"]),
        "num_layers": _count_error(node.fields.get("num_layers", "auto"), descriptions),
    }
    for field_id, message in issues.items():
        if message:
            errors.append(GraphError(code="invalid_layer_settings", message=message, node_id=node.id, field_id=field_id))
