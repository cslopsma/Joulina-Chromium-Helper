async function setState(state) {
  await chrome.storage.session.set({joulinaState: state});
}

function safeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return String(value).slice(0, 512);
  }
}

async function diagnostic(event, detail = {}) {
  const correlationId = detail.correlationId || crypto.randomUUID();
  const {joulinaDiagnostics = []} = await chrome.storage.local.get("joulinaDiagnostics");
  const safe = {
    timestamp: Date.now(),
    event,
    correlationId,
    level: detail.level || "info",
    origin: detail.origin ? safeOrigin(detail.origin) : undefined,
    detail: detail.detail ? String(detail.detail).slice(0, 500) : undefined,
    durationMs: Number.isFinite(detail.durationMs) ? detail.durationMs : undefined,
    error: detail.error ? String(detail.error).slice(0, 1000) : undefined,
    exceptionType: detail.exceptionType ? String(detail.exceptionType).slice(0, 100) : undefined,
    extensionVersion: chrome.runtime.getManifest().version,
  };
  await chrome.storage.local.set({
    joulinaDiagnostics: [...joulinaDiagnostics, safe].slice(-100),
  });
  return correlationId;
}

async function getState() {
  return (await chrome.storage.session.get("joulinaState")).joulinaState || null;
}

async function postHandoff(origin, callbackPath, payload) {
  const response = await fetch(`${origin}${callbackPath}`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.message || data.error || `Home Assistant HTTP ${response.status}`);
  }
  return data;
}

function validateSessionRequest(request) {
  if (!request || request.capability !== "browser_bridge" || request.version !== "1.0") {
    throw new Error("Ongeldig browserverzoek");
  }
  const origin = new URL(request.origin).origin;
  if (!["http:", "https:"].includes(new URL(origin).protocol)) {
    throw new Error("Ongeldige Home Assistant-origin");
  }
  if (!String(request.callback_path || "").startsWith("/api/")) {
    throw new Error("Ongeldig callback-pad");
  }
  if (!request.token) throw new Error("Ontbrekende eenmalige code");
  if (!request.flow?.start_url) throw new Error("Ontbrekende browserstart-URL");
  const startUrl = new URL(request.flow.start_url);
  if (startUrl.protocol !== "https:") throw new Error("Browserverzoek vereist HTTPS");
  return {...request, origin};
}

async function startPairing(request) {
  const sessionRequest = validateSessionRequest(request);
  const {origin, callback_path: callbackPath, token, flow} = sessionRequest;
  await setState({origin, callbackPath, token, flow, status: "preparing", message: "Koppelcode valideren…"});
  const prepared = await postHandoff(origin, callbackPath, {action: "prepare", token});
  const tab = await chrome.tabs.create({url: flow.start_url});
  await setState({
    origin,
    callbackPath,
    token,
    flow,
    status: "login",
    message: flow.login_message || "Rond de browserverbinding af",
    embeddedTabId: tab.id,
    unlockUrl: prepared.unlock_url,
  });
  return {ok: true};
}

async function checkOAuth(tabId) {
  const state = await getState();
  if (!state || state.status !== "login" || state.embeddedTabId !== tabId) return;
  const cookie = await chrome.cookies.get({
    url: "https://accounts.google.com/",
    name: "oauth_token",
  });
  if (!cookie?.value) return;
  await setState({...state, status: "unlock", oauthToken: cookie.value, message: "Google-keyherstel openen…"});
  await chrome.tabs.update(tabId, {url: state.unlockUrl});
}

async function completePairing(tabId, vaultKeys) {
  const state = await getState();
  if (!state || state.status !== "unlock" || state.embeddedTabId !== tabId) return;
  await setState({...state, status: "completing", message: "Accountgegevens intern verwerken…"});
  const result = await postHandoff(state.origin, state.callbackPath, {
    action: "complete",
    token: state.token,
    oauth_token: state.oauthToken,
    vault_keys: typeof vaultKeys === "string" ? vaultKeys : JSON.stringify(vaultKeys),
  });
  await chrome.tabs.remove(tabId).catch(() => {});
  await setState({status: "completed", message: "Google-account verbonden", account: result.account});
  await chrome.tabs.create({url: `${state.origin}/joulina`});
}

async function postPairing(origin, payload) {
  const endpoint = `${origin}/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair`;
  const correlationId = payload.correlation_id || crypto.randomUUID();
  payload = {...payload, correlation_id: correlationId};
  await diagnostic(payload.action === "heartbeat" ? "heartbeat_request" : "pairing_request", {correlationId, origin});
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(payload),
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      await diagnostic("pairing_http_error", {correlationId, origin, level: "error", error: `HTTP ${response.status}: ${data.message || data.error || "unknown"}`});
      throw new Error(
        data.message
          || (data.error === "expired_or_invalid_pairing"
            ? "De koppelcode is verlopen of ongeldig. Maak een nieuwe code in de Bridge-add-on."
            : `Home Assistant gaf HTTP ${response.status} terug.`),
      );
    }
    await diagnostic(payload.action === "heartbeat" ? "heartbeat_accepted" : "pairing_accepted", {correlationId, origin});
    return data;
  } catch (error) {
    await diagnostic("pairing_fallback", {correlationId, origin, level: "warn", error: error?.message});
    const tabs = await chrome.tabs.query({url: `${origin}/*`});
    const target = tabs.find((tab) => tab.id);
    if (!target) throw error;
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      func: async (pairingEndpoint, pairingToken) => {
        const response = await fetch(pairingEndpoint, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(pairingToken),
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        return {ok: response.ok, status: response.status, data};
      },
      args: [endpoint, payload],
    });
    if (!result?.result?.ok) {
      const detail = result?.result?.data || {};
      await diagnostic("pairing_fallback_error", {correlationId, origin, level: "error", error: detail.message || detail.error || `HTTP ${result?.result?.status || "network"}`});
      throw new Error(
        detail.message
          || (detail.error === "expired_or_invalid_pairing"
            ? "De koppelcode is verlopen of ongeldig. Maak een nieuwe code in de Bridge-add-on."
            : `Koppelen via Home Assistant mislukte (HTTP ${result?.result?.status || "netwerk"}).`),
      );
    }
    await diagnostic(payload.action === "heartbeat" ? "heartbeat_accepted_fallback" : "pairing_accepted_fallback", {correlationId, origin});
    return result.result.data;
  }
}

async function checkForUpdate(sender, requestUpdate) {
  const {haOrigin, lastUpdateCheck = 0} = await chrome.storage.local.get(["haOrigin", "lastUpdateCheck"]);
  const senderOrigin = sender.url ? new URL(sender.url).origin : "";
  if (!haOrigin || senderOrigin !== haOrigin) {
    return {ok: false, version: chrome.runtime.getManifest().version, error: "Onbekende Home Assistant-origin"};
  }
  if (!requestUpdate || Date.now() - lastUpdateCheck < 60 * 60 * 1000) {
    return {ok: true, version: chrome.runtime.getManifest().version, updateStatus: "current"};
  }
  await chrome.storage.local.set({lastUpdateCheck: Date.now()});
  const status = await chrome.runtime.requestUpdateCheck();
  return {
    ok: true,
    version: chrome.runtime.getManifest().version,
    updateStatus: status.status,
    availableVersion: status.version || null,
  };
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state?.embeddedTabId === tabId && state.status !== "completed") {
    await chrome.storage.session.remove("joulinaState");
  }
});

chrome.runtime.onInstalled.addListener(() => diagnostic("extension_installed_or_updated"));
chrome.runtime.onStartup.addListener(() => diagnostic("extension_started"));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "register-home-assistant") {
    (async () => {
      try {
        const origin = new URL(String(message.origin || "")).origin;
        const id = "joulina-home-assistant";
        await chrome.scripting.unregisterContentScripts({ids: [id]}).catch(() => {});
        await chrome.scripting.registerContentScripts([{
          id,
          matches: [`${origin}/*`],
          js: ["ha-bridge.js"],
          runAt: "document_start",
          persistAcrossSessions: true,
        }]);
        await diagnostic("content_script_registered", {correlationId: message.correlationId, origin});
        sendResponse({ok: true, origin});
      } catch (error) {
        await diagnostic("content_script_registration_failed", {correlationId: message.correlationId, origin: message.origin, level: "error", error: error.message});
        sendResponse({ok: false, error: error.message});
      }
    })();
    return true;
  }
  if (message?.type === "popup-diagnostic") {
    diagnostic(message.event || "popup_event", {
      correlationId: message.correlationId,
      origin: message.origin,
      level: message.level,
      detail: message.detail,
      durationMs: message.durationMs,
      error: message.error,
      exceptionType: message.exceptionType,
    }).then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "popup-opened") {
    diagnostic("popup_opened").then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "pair-home-assistant") {
    (async () => {
      try {
        const origin = new URL(String(message.origin || "")).origin;
        const token = String(message.token || "").trim();
        if (!token) throw new Error("Plak eerst de koppelcode uit de Bridge-add-on.");
        const correlationId = message.correlationId || crypto.randomUUID();
        await diagnostic("pairing_started", {correlationId, origin});
        const result = await postPairing(origin, {
          token,
          origin,
          extension_version: chrome.runtime.getManifest().version,
          correlation_id: correlationId,
        });
        if (!result?.pairing_id) throw new Error("Bridge gaf geen koppeling-ID terug. Update eerst de add-on en plugin.");
        await chrome.storage.local.set({
          haOrigin: origin,
          haOriginDraft: origin,
          haPairingId: result.pairing_id,
          lastUpdateCheck: 0,
        });
        await chrome.storage.session.set({
          joulinaState: {
            origin,
            status: "connected",
            message: "Bridge-plugin gekoppeld en gereed voor Tracking.",
          },
        });
        sendResponse({ok: true, origin});
      } catch (error) {
        await diagnostic("pairing_failed", {origin: message.origin, level: "error", error: error.message});
        sendResponse({ok: false, error: error.message || "Koppelen via Home Assistant is mislukt."});
      }
    })();
    return true;
  }
  if (message?.type === "diagnostics") {
    chrome.storage.local.get("joulinaDiagnostics", ({joulinaDiagnostics = []}) => {
      sendResponse({ok: true, events: joulinaDiagnostics.slice(-100)});
    });
    return true;
  }
  if (message?.type === "clear-diagnostics") {
    chrome.storage.local.set({joulinaDiagnostics: []}).then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "bridge-status") {
    (async () => {
      const {haOrigin, haPairingId} = await chrome.storage.local.get(["haOrigin", "haPairingId"]);
      if (!haOrigin || !haPairingId) {
        await diagnostic("status_not_paired", {origin: haOrigin});
        sendResponse({ok: true, paired: false, origin: haOrigin || null});
        return;
      }
      try {
        await postPairing(haOrigin, {
          action: "heartbeat",
          pairing_id: haPairingId,
          origin: haOrigin,
          extension_version: chrome.runtime.getManifest().version,
        });
        sendResponse({ok: true, paired: true, online: true, origin: haOrigin, version: chrome.runtime.getManifest().version});
      } catch (error) {
        await chrome.storage.local.remove("haPairingId");
        sendResponse({ok: false, paired: false, online: false, origin: haOrigin, error: error.message});
      }
    })();
    return true;
  }
  if (message?.type === "start") {
    startPairing(message.request)
      .then(sendResponse)
      .catch((error) => sendResponse({ok: false, error: error.message}));
    return true;
  }
  if (message?.type === "check-update") {
    checkForUpdate(sender, Boolean(message.requestUpdate))
      .then(sendResponse)
      .catch((error) => sendResponse({
        ok: false,
        version: chrome.runtime.getManifest().version,
        updateStatus: "error",
        error: error.message,
      }));
    return true;
  }
  if (message?.type === "accounts-page" && sender.tab?.id) {
    checkOAuth(sender.tab.id).catch(async (error) => {
      await setState({status: "error", message: error.message});
    });
    return;
  }
  if (message?.type === "vault-keys" && sender.tab?.id) {
    completePairing(sender.tab.id, message.vaultKeys).catch(async (error) => {
      await setState({status: "error", message: error.message});
    });
  }
});
