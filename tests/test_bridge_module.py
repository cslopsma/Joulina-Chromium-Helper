"""Tests for the app-owned Chromium Bridge runtime module."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

MODULE_PATH = (
    Path(__file__).parents[1]
    / "custom_components"
    / "joulina_chromium_bridge"
    / "joulina_modules"
    / "bridge"
    / "main.py"
)
SPEC = importlib.util.spec_from_file_location("joulina_bridge_runtime", MODULE_PATH)
assert SPEC and SPEC.loader
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def test_pairing_token_is_one_time() -> None:
    pairing = MODULE.handle("create_pairing", {})
    assert pairing["expires_in"] > 0
    assert MODULE.handle("consume_pairing", {"token": pairing["token"]}) == {"paired": True}
    try:
        MODULE.handle("consume_pairing", {"token": pairing["token"]})
    except ValueError:
        pass
    else:
        raise AssertionError("pairing token was reusable")
