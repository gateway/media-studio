"""Strict JSON-object field coercion shared by Graph executors."""
from __future__ import annotations

import json
from typing import Any, Dict


def dict_field(value: Any) -> Dict[str, Any]:
    if isinstance(value, dict):
        return value
    if isinstance(value, str) and value.strip():
        parsed = json.loads(value)
        if isinstance(parsed, dict):
            return parsed
    return {}
