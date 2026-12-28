"""Tests for the app-owned Chromium Bridge runtime module."""

from __future__ import annotations

import importlib.util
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


def test_bridge_approves_capability_browser_session() -> None:
    request = {
        "capability": "browser_bridge",
        "version": "1.0",
        "token": "tracking-session",
        "callback_path": "/api/joulina_tracking/google_auth_handoff",
        "flow": {
            "id": "google_auth",
            "start_url": "https://accounts.google.com/EmbeddedSetup",
        },
    }

    result = MODULE.handle(
        "start_browser_session", {"request": request}
    )

    assert result["browser_request"] == request
    assert result["expires_in"] > 0
    assert MODULE.handle("status", {})["active_sessions"] == 1
