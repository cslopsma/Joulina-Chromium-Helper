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


def test_extension_pairs_through_service_worker_with_fallback() -> None:
    background = (Path(__file__).parents[1] / "background.js").read_text(encoding="utf-8")
    popup = (Path(__file__).parents[1] / "popup.js").read_text(encoding="utf-8")

    assert 'type === "pair-home-assistant"' in background
    assert 'chrome.tabs.query({url: `${origin}/*`})' in background
    assert 'files: ["ha-bridge.js"]' in background
    assert 'joulinaExtensionVersion' in background
    assert 'chrome.scripting.executeScript' in background
    assert 'pairing_transport_existing_tab' in background
    assert 'pairing_transport_tab_created' in background
    assert 'pairing_token_fingerprint' in background
    assert 'crypto.subtle.digest("SHA-256"' in background
    assert 'waitForTabOrigin' in background
    assert 'pairing_transport_tab_status' in background
    assert 'fetchError.name' in background
    assert 'chrome.tabs.create({url: `${origin}/`, active: false})' in background
    assert 'handoff_transport_started' in background
    assert 'handoff_transport_accepted' in background
    assert 'handoff_transport_failed' in background
    assert 'handoff_transport_http_error' in background
    assert 'XHR onerror after fetch' in background
    assert 'const endpoint = `${origin}${callbackPath}`' in background
    assert 'world: "MAIN"' in background
    assert 'new XMLHttpRequest()' in background
    assert 'transport: "xhr"' in background
    assert 'chrome.cookies.getAll({name: "oauth_token"})' in background
    assert 'oauthCookieFingerprints' in background
    assert 'oauthCookieBaselines' in background
    assert 'google_oauth_cookie_ignored_stale' in background
    assert 'chrome.tabs.onUpdated.addListener' in background
    assert 'chrome.cookies.onChanged.addListener' in background
    assert 'chrome.alarms.onAlarm.addListener' in background
    assert 'periodInMinutes: 0.5' in background
    assert 'google_oauth_alarm_check' in background
    assert 'google_oauth_cookie_detected' in background
    assert 'google_login_tab_opened' in background
    assert 'google_login_page_observed' in background
    assert 'google_vault_completion_started' in background
    assert 'google_vault_completion_accepted' in background
    assert 'google_vault_completion_failed' in background
    assert 'state.flow?.return_path || "/joulina"' in background
    assert 'homeAssistantTabId' in background
    assert 'chrome.tabs.update(originalTab.id, {url: returnUrl, active: true})' in background
    assert 'google_completion_reused_tab' in background
    assert 'message?.type === "vault-event"' in background
    security_main = (Path(__file__).parents[1] / 'security-main.js').read_text(encoding='utf-8')
    assert 'setInterval(patch, 50)' in security_main
    assert '120000' not in security_main
    assert 'vault_keys_captured' in security_main
    assert 'vault_closed' in security_main
    assert 'EncryptionUnlockAndroid' in security_main
    assert '/v3/signin/challenge/' not in security_main
    assert 'haPairingId: result.pairing_id' in background
    assert 'message?.type === "bridge-status"' in background
    assert 'chrome.runtime.sendMessage' in popup
    assert 'Gekoppeld · add-on online' in popup
    assert 'Browserpluginverbinding' in BRIDGE_UI
    assert 'loadConnectionStatus()' in BRIDGE_UI
    assert 'Bridge-logs' in BRIDGE_UI
    assert 'data-bridge-view="logs"' in BRIDGE_UI
    assert 'data-copy-diagnostics' in BRIDGE_UI
    assert 'document.execCommand("copy")' in BRIDGE_UI
    assert 'Gekopieerd' in BRIDGE_UI
    assert 'popup_opened' in background
    assert 'status_not_paired' in background
    assert 'joulinaDiagnostics' in background
    assert 'clear-diagnostics' in background
    assert 'status_transport_error' in background
    assert 'degraded: !explicitInvalid' in background
    ha_bridge = (Path(__file__).parents[1] / 'ha-bridge.js').read_text(encoding='utf-8')
    assert 'request.type === "bridge-status"' in ha_bridge
    assert 'joulinaBridgeRequest' in ha_bridge
    assert 'joulinaExtensionResponse' in ha_bridge
    assert 'Gekoppeld · tijdelijk offline' in popup
    assert 'Diagnostieklog' in (Path(__file__).parents[1] / 'popup.html').read_text(encoding='utf-8')


def test_paired_plugin_sync_supports_update_search_and_verified_download() -> None:
    root = Path(__file__).parents[1]
    background = (root / "background.js").read_text(encoding="utf-8")
    popup = (root / "popup.js").read_text(encoding="utf-8")
    html = (root / "popup.html").read_text(encoding="utf-8")
    adapter = (root / "custom_components/joulina_chromium_bridge/__init__.py").read_text(encoding="utf-8")

    assert '"/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair"' in background
    assert 'action: "plugin_sync"' in background
    assert 'plugin_action: action' in background
    assert 'const {data: _data, ...metadata} = update' in background
    assert 'update_check_completed' in background
    assert 'updateAvailable' in background
    assert 'id="check-update"' in html
    assert 'id="download-update"' in html
    assert 'verifyChecksum' in popup
    assert 'crypto.subtle.digest("SHA-256"' in popup
    assert 'link.download' in popup
    assert 'Legacy compatibility stub' in adapter
    assert 'PluginSyncView' in adapter
    assert 'sha256' in (root / 'custom_components/joulina_chromium_bridge/joulina_modules/bridge/main.py').read_text(encoding='utf-8')


def test_unlock_scripts_match_google_challenge_redirects() -> None:
    manifest = (Path(__file__).parents[1] / "manifest.json").read_text(encoding="utf-8")

    assert manifest.count('"matches": ["https://accounts.google.com/*"]') == 3
    assert 'security-main.js' in manifest
    assert 'security-isolated.js' in manifest


def test_popup_and_pairing_page_show_the_runtime_plugin_version() -> None:
    root = Path(__file__).parents[1]
    popup_html = (root / "popup.html").read_text(encoding="utf-8")
    popup_js = (root / "popup.js").read_text(encoding="utf-8")
    connect_html = (root / "connect.html").read_text(encoding="utf-8")
    connect_js = (root / "connect.js").read_text(encoding="utf-8")

    assert 'id="plugin-version"' in popup_html
    assert 'id="plugin-version"' in connect_html
    assert 'chrome.runtime.getManifest().version' in popup_js
    assert 'chrome.runtime.getManifest().version' in connect_js
    assert 'bridge-status' in connect_js
    assert 'live.updateAvailable' in connect_js


def test_extension_google_cookie_scope_is_explicit() -> None:
    manifest = (Path(__file__).parents[1] / "manifest.json").read_text(encoding="utf-8")

    assert '"https://*.google.com/*"' in manifest
    assert '"cookies"' in manifest


def test_uuid_generation_supports_contexts_without_random_uuid() -> None:
    root = Path(__file__).parents[1]
    uuid_js = (root / "uuid.js").read_text(encoding="utf-8")

    assert 'typeof globalThis.crypto?.randomUUID === "function"' in uuid_js
    assert "getRandomValues" in uuid_js
    assert "crypto.randomUUID()" not in (root / "connect.js").read_text(encoding="utf-8")
    assert "crypto.randomUUID()" not in (root / "popup.js").read_text(encoding="utf-8")
    assert "crypto.randomUUID()" not in (root / "background.js").read_text(encoding="utf-8")
    assert '<script src="uuid.js"></script>' in (root / "connect.html").read_text(encoding="utf-8")
    assert '<script src="uuid.js"></script>' in (root / "popup.html").read_text(encoding="utf-8")
    assert 'importScripts("uuid.js")' in (root / "background.js").read_text(encoding="utf-8")


def test_popup_remembers_drafts_and_requires_live_handshake() -> None:
    background = (Path(__file__).parents[1] / "background.js").read_text(encoding="utf-8")
    popup = (Path(__file__).parents[1] / "popup.js").read_text(encoding="utf-8")
    html = (Path(__file__).parents[1] / "popup.html").read_text(encoding="utf-8")

    assert 'haOriginDraft' in popup
    assert 'haPairTokenDraft' in popup
    assert 'pairing_button_clicked' in popup
    assert 'connect_tab_opening' in popup
    assert 'origin_permission_requested' not in popup
    assert 'chrome.tabs.create' in popup
    assert 'open-connect' in popup
    assert 'chrome.runtime.getURL("connect.html")' in popup
    assert 'chrome.permissions.request' not in popup
    connect_js = (Path(__file__).parents[1] / "connect.js").read_text(encoding="utf-8")
    assert 'chrome.permissions.request' in connect_js
    assert 'register-home-assistant' in connect_js
    assert 'pair-home-assistant' in connect_js
    assert 'copy-logs' in connect_js
    assert 'document.execCommand("copy")' in connect_js
    connect_html = (Path(__file__).parents[1] / "connect.html").read_text(encoding="utf-8")
    assert 'class="brand"' in connect_html
    assert 'id="copy-logs"' in connect_html
    assert 'durationMs' in background
    assert 'exceptionType' in background
    assert 'checkPairingStatus()' in popup
    assert "Status wordt gecontroleerd" in html
