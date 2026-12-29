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
    assert 'joulina.browser-flow/v1' in background
    assert 'validateFlow' in background
    assert 'prepareCookiePolicy' in background
    assert 'policy.clear_existing' in background
    assert 'step.ignore_existing' in background
    assert 'getMatchingCookies' in background
    assert 'chrome.cookies.remove' in background
    assert 'browser_flow_cookie_captured' in background
    assert 'chrome.tabs.onUpdated.addListener' in background
    assert 'chrome.cookies.onChanged.addListener' in background
    assert 'chrome.alarms.onAlarm.addListener' in background
    assert 'periodInMinutes: 0.5' in background
    assert 'browser_flow_poll' in background
    assert 'browser_flow_url_observed' in background
    assert 'browser_flow_cookie_observed' in background
    assert 'safeFlowUrl(changeInfo.url)' in background
    assert 'await fingerprint(change.cookie.value)' in background
    assert 'fingerprint=${valueFingerprint.slice(0, 12)' in background
    assert '[step.capture_as]: boundedCapturedValue(change.cookie.value)' in background
    assert 'activeState.status === "preparing" || activeTab' in background
    assert 'Vorige browserflow-tab is gesloten' in background
    assert 'cookie.value} url=' not in background
    assert 'request.version !== "1.3"' in background
    assert 'rawFlow.capture !== undefined' in background
    assert '!Array.isArray(rawFlow.steps)' in background
    assert '["1.0", "1.1"' not in background
    assert 'rawFlow.capture\n      ?' not in background
    assert 'runCookieStep' in background
    assert 'runNavigateStep' in background
    assert 'runCaptureStep' in background
    assert 'runDomCaptureStep' in background
    assert 'runFormStep' in background
    assert 'runClickStep' in background
    assert 'capture.type === "dom"' in background
    assert 'flow.steps.length' in background
    assert 'flow.cookie_policy !== undefined' in background
    assert 'flow.continue_on_cookie !== undefined' in background
    assert 'step?.kind === "capture"' in background
    assert 'else if (step.kind === "form") succeeded = await runFormStep(tabId, state, step)' in background
    assert 'state.runningStep === runningStep' in background
    assert 'enqueueFlowOperation' in background
    assert 'Er is al een actieve browserflow' in background
    assert 'state?.captureNonce === startNonce' in background
    assert 'MAX_CAPTURE_BYTES' in background
    assert 'eval(' not in background
    assert 'new Function' not in background
    assert 'world: "MAIN"' in background
    assert 'captureRun?.[0]?.result' in background
    assert 'registry.resolvers' in background
    assert 'message?.type === "browser-capture"' not in background
    assert 'captureNonce' in background
    assert 'browser_flow_completion_started' in background
    assert 'browser_flow_completion_accepted' in background
    assert 'browser_flow_completion_failed' in background
    assert 'completion.return_path || "/joulina"' in background
    assert 'homeAssistantTabId' in background
    assert 'chrome.tabs.update(originalTab.id, {url: returnUrl, active: true})' in background
    assert 'browser_flow_returned_to_tab' in background
    assert 'message?.type === "browser-capture"' not in background
    assert 'google' not in background.lower()
    assert 'oauth_token' not in background
    assert 'vault_keys' not in background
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
    ha_bridge = (root / "ha-bridge.js").read_text(encoding="utf-8")

    assert '"/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair"' in background
    assert 'action: "plugin_sync"' in background
    assert 'plugin_action: action' in background
    assert 'events: events.slice(-50)' in background
    assert 'setInterval(heartbeatPairing, 30000)' in ha_bridge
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


def test_extension_uses_runtime_capture_instead_of_static_product_scripts() -> None:
    root = Path(__file__).parents[1]
    manifest = (root / "manifest.json").read_text(encoding="utf-8")
    builder = (root / "scripts" / "build_release.py").read_text(encoding="utf-8")
    addon_manifest = (root / "custom_components/joulina_chromium_bridge/manifest.json").read_text(encoding="utf-8")

    assert '"id": "bridge"' in addon_manifest
    assert '"version": "1.0.4"' in addon_manifest
    assert '"capability": "browser_bridge"' in addon_manifest
    assert '"version": "1.3.0"' in addon_manifest

    assert '"content_scripts"' not in manifest
    assert 'security-main.js' not in manifest
    assert 'security-isolated.js' not in manifest
    assert '"accounts.js"' not in builder
    assert '"security-main.js"' not in builder
    assert '"security-isolated.js"' not in builder
    assert 'executeScript' in (root / "background.js").read_text(encoding="utf-8")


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


def test_extension_cookie_access_is_permission_bounded() -> None:
    root = Path(__file__).parents[1]
    manifest = (root / "manifest.json").read_text(encoding="utf-8")
    background = (root / "background.js").read_text(encoding="utf-8")

    assert '"cookies"' in manifest
    assert '"optional_host_permissions"' in manifest
    assert '"host_permissions"' not in manifest
    assert 'google.com' not in manifest.lower()
    assert 'hostMatches(cookie.domain, suffix)' in background
    assert 'cookie.domains.some((suffix) => hostMatches(url.hostname, suffix))' in background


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
    assert 'pending-flow-permissions' in popup
    assert 'grant-flow-permissions' in html
    assert 'chrome.permissions.request({origins})' in popup
    assert 'pending.origins.map' in popup
    assert 'dataset.requestId' in popup
    assert 'pending_request_changed' in background
    builder = (Path(__file__).parents[1] / 'scripts' / 'build_release.py').read_text(encoding='utf-8')
    assert 'permission.html' in builder
    assert 'permission.js' in builder
    assert 'page_opened=true' in background
    assert 'resume-pending-flow-permissions' in background
    assert 'startPairing(' in background
    assert 'pendingFlowPermissions.request' in background
    assert 'pendingFlowPermissions.expiresAt' in background
    permission_page = (Path(__file__).parents[1] / 'permission.js').read_text(encoding='utf-8')
    assert 'pending.origins.map' in permission_page
    assert 'chrome.permissions.request({origins: pending.origins})' in permission_page
    assert 'resume-pending-flow-permissions' in permission_page
    permission_handler = popup[
        popup.index('grantFlowPermissions.addEventListener'):popup.index('async function checkPairingStatus')
    ]
    assert 'haOriginDraft' not in permission_handler
    connect_js = (Path(__file__).parents[1] / "connect.js").read_text(encoding="utf-8")
    assert 'chrome.permissions.request' in connect_js
    assert 'register-home-assistant' in connect_js
    assert 'pair-home-assistant' in connect_js
    assert 'copy-logs' in connect_js
    assert 'status: "connected"' not in background
    assert 'document.execCommand("copy")' in connect_js
    connect_html = (Path(__file__).parents[1] / "connect.html").read_text(encoding="utf-8")
    assert 'class="brand"' in connect_html
    assert 'id="copy-logs"' in connect_html
    assert 'durationMs' in background
    assert 'exceptionType' in background
    assert 'checkPairingStatus()' in popup
    assert "Status wordt gecontroleerd" in html
