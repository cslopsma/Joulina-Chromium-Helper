"""Tests for the app-owned Chromium Bridge runtime module."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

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
    consumed = MODULE.handle(
        "consume_pairing",
        {
            "token": pairing["token"],
            "origin": "http://homeassistant.local",
            "extension_version": "1.2.0",
        },
    )
    assert consumed["paired"] is True
    assert consumed["pairing_id"]
    assert MODULE.handle(
        "heartbeat_pairing",
        {
            "pairing_id": consumed["pairing_id"],
            "origin": "http://homeassistant.local",
            "extension_version": "1.2.0",
        },
    ) == {"paired": True, "online": True}
    status = MODULE.handle("status", {})
    assert status["paired"] is True
    assert status["online"] is True
    assert status["paired_clients"][0]["extension_version"] == "1.2.0"
    assert status["diagnostics"]
    assert all("token" not in event and "pairing_id" not in event for event in status["diagnostics"])
    assert any(event["event"] == "pairing_accepted" for event in status["diagnostics"])
    try:
        MODULE.handle("consume_pairing", {"token": pairing["token"]})
    except ValueError:
        pass
    else:
        raise AssertionError("pairing token was reusable")


def test_pairing_retry_with_same_correlation_is_idempotent() -> None:
    pairing = MODULE.handle("create_pairing", {})
    payload = {
        "token": pairing["token"],
        "correlation_id": "transport-retry",
        "origin": "http://homeassistant.local",
        "extension_version": "1.2.12",
    }

    first = MODULE.handle("consume_pairing", payload)
    replay = MODULE.handle("consume_pairing", payload)

    assert replay == {
        "paired": True,
        "pairing_id": first["pairing_id"],
        "replayed": True,
    }


def test_runtime_state_persists_diagnostics_without_one_time_codes(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(MODULE, "RUNTIME_DIR", tmp_path)
    monkeypatch.setattr(MODULE, "STATE_PATH", tmp_path / "bridge-state.json")
    MODULE.pairings["temporary-secret"] = MODULE.time.time() + 60
    pairing = MODULE.handle("create_pairing", {})
    MODULE.persist_state()

    persisted = (tmp_path / "bridge-state.json").read_text(encoding="utf-8")

    assert "temporary-secret" not in persisted
    assert pairing["token"] not in persisted
    assert "paired_clients" in persisted
    assert "consumed_correlations" in persisted
    assert "diagnostics" in persisted
    assert any(len(key) == 64 for key in json.loads(persisted)["pairings"])


def test_pending_pairing_survives_runtime_restart(tmp_path, monkeypatch) -> None:
    monkeypatch.setattr(MODULE, "RUNTIME_DIR", tmp_path)
    monkeypatch.setattr(MODULE, "STATE_PATH", tmp_path / "bridge-state.json")
    pairing = MODULE.handle("create_pairing", {"correlation_id": "restart-test"})
    MODULE.persist_state()
    MODULE.pairings.clear()
    MODULE.restore_state()

    result = MODULE.handle("consume_pairing", {"token": pairing["token"], "origin": "http://ha"})

    assert result["paired"] is True


def test_plugin_diagnostics_require_pairing_and_redact_secrets() -> None:
    pairing = MODULE.handle("consume_pairing", {
        "token": MODULE.handle("create_pairing", {})["token"],
        "origin": "http://ha",
    })

    result = MODULE.handle("plugin_diagnostics", {
        "pairing_id": pairing["pairing_id"],
        "origin": "http://ha",
        "extension_version": "1.2.27",
        "events": [{
            "event": "browser_flow_poll",
            "correlationId": "test-event",
            "detail": "token=abcdefghijklmnopqrstuvwxyz123456",
            "error": "cookie=abcdefghijklmnopqrstuvwxyz123456",
        }],
    })
    event = MODULE.handle("status", {})["diagnostics"][0]

    assert result["accepted"] == 1
    assert event["source"] == "joulina_chromium_bridge.plugin"
    assert "[redacted]" in event["detail"]
    assert "[redacted]" in event["error"]

    result = MODULE.handle("plugin_sync", {
        "pairing_id": pairing["pairing_id"],
        "origin": "http://ha",
        "extension_version": "1.0.0",
        "events": [{"event": "google_auth_legacy"}, {"event": "apple_auth_custom"}],
    })
    assert result["accepted"] == 0
    with pytest.raises(ValueError, match="pairing is no longer registered"):
        MODULE.handle("plugin_diagnostics", {"pairing_id": "invalid", "events": []})


def test_plugin_sync_returns_matching_package_and_binds_origin(tmp_path, monkeypatch) -> None:
    pairing = MODULE.handle("consume_pairing", {
        "token": MODULE.handle("create_pairing", {})["token"],
        "origin": "http://ha",
    })
    plugin_dir = tmp_path / "plugin"
    plugin_dir.mkdir()
    import zipfile
    plugin_zip = plugin_dir / "JoulinaChromiumPlugin.zip"
    with zipfile.ZipFile(plugin_zip, "w") as archive:
        archive.writestr("manifest.json", json.dumps({"version": "9.9.9"}))
    module_file = tmp_path / "joulina_modules" / "bridge" / "main.py"
    module_file.parent.mkdir(parents=True)
    module_file.write_text("", encoding="utf-8")
    monkeypatch.setattr(MODULE, "__file__", str(module_file))

    result = MODULE.handle("plugin_sync", {
        "pairing_id": pairing["pairing_id"],
        "origin": "http://ha",
        "extension_version": "1.0.0",
        "events": [],
        "download": True,
    })

    assert result["latest_version"] == "9.9.9"
    assert result["update_available"] is True
    assert result["data"]
    assert len(result["sha256"]) == 64
    with pytest.raises(ValueError, match="pairing is no longer registered"):
        MODULE.handle("plugin_sync", {
            "pairing_id": pairing["pairing_id"],
            "origin": "http://wrong",
            "extension_version": "1.0.0",
        })


def test_bridge_approves_capability_browser_session() -> None:
    request = {
        "capability": "browser_bridge",
        "version": "1.3",
        "token": "product-session",
        "callback_path": "/api/product/auth_handoff",
        "flow": {
            "schema": "joulina.browser-flow/v1",
            "id": "custom_auth",
            "start_url": "https://auth.example.com/start",
            "steps": [{
                "kind": "cookie",
                "name": "auth_session",
                "domains": ["example.com"],
                "urls": ["https://auth.example.com/"],
                "ignore_existing": True,
                "clear_existing": True,
                "operation_timeout_ms": 3000,
                "capture_as": "auth_cookie",
            }, {
                "kind": "navigate",
                "url": "https://auth.example.com/complete",
                "allowed_url_prefixes": ["https://auth.example.com/complete"],
            }],
            "completion": {"callback_action": "complete", "return_path": "/product"},
        },
    }

    result = MODULE.handle(
        "start_browser_session", {"request": request}
    )

    assert result["browser_request"] == request
    assert result["expires_in"] == 30 * 60
    assert MODULE.handle("status", {})["active_sessions"] == 1
