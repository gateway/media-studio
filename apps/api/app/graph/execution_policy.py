"""Execution mode parsing without runtime or persistence dependencies."""
from __future__ import annotations

from typing import Any


def node_execution_mode(node: Any) -> str:
    execution = node.metadata.get("execution") if isinstance(node.metadata.get("execution"), dict) else {}
    mode = str(execution.get("mode") or "enabled")
    return mode if mode in {"enabled", "frozen", "bypassed", "muted"} else "enabled"
