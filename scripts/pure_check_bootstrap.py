"""Fail-closed setup for direct, non-pytest application checks."""
from __future__ import annotations

import socket
import sqlite3
import sys
from pathlib import Path


def setup_pure_check(label: str):
    sys.dont_write_bytecode = True
    api_path = str(Path(__file__).resolve().parents[1] / "apps/api")
    if api_path not in sys.path:
        sys.path.insert(0, api_path)

    def prohibit_io(*args, **kwargs):
        raise AssertionError(f"{label} checks prohibit database and network access")

    sqlite3.connect = prohibit_io
    socket.socket.connect = prohibit_io
    socket.create_connection = prohibit_io
    return prohibit_io
