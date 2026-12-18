"""Image capability decisions shared by Graph validation adapters."""
from __future__ import annotations

from typing import Any, Callable, Mapping


def prompt_provider_supports_images(
    fields: Mapping[str, Any], capabilities: Any, *, default_config: Callable[[], Mapping[str, Any]],
) -> bool | None:
    if str(fields.get("provider") or "studio_default").strip() == "studio_default":
        return _default_supports_images(default_config())
    return _explicit_supports_images(fields, capabilities)


def _default_supports_images(config: Mapping[str, Any]) -> bool | None:
    if str(config.get("provider_kind") or "builtin").strip() == "builtin":
        return None
    value = config.get("provider_supports_images")
    return None if value is None else bool(value)


def _explicit_supports_images(fields: Mapping[str, Any], capabilities: Any) -> bool | None:
    if isinstance(capabilities, dict):
        for key in ("supports_image_input", "supports_images"):
            value = capabilities.get(key)
            if isinstance(value, bool):
                return value
    explicit = fields.get("provider_supports_images")
    return explicit if isinstance(explicit, bool) else None
