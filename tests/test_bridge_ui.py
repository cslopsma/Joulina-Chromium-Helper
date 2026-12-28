"""Regression checks for Bridge pairing token persistence."""

from pathlib import Path


BRIDGE_UI = (
    Path(__file__).parents[1]
    / "custom_components"
    / "joulina_chromium_bridge"
    / "www"
    / "bridge.js"
).read_text(encoding="utf-8")


def test_pairing_token_survives_component_recreation() -> None:
    assert 'sessionStorage.setItem(' in BRIDGE_UI
    assert 'sessionStorage.getItem(JoulinaChromiumBridge.pairingStorageKey' in BRIDGE_UI
    assert 'this.restorePairing();' in BRIDGE_UI
    assert 'expiresAt) > Date.now()' in BRIDGE_UI


def test_pairing_token_has_copy_action() -> None:
    assert 'data-copy-pairing' in BRIDGE_UI
    assert 'navigator.clipboard.writeText(input.value)' in BRIDGE_UI
