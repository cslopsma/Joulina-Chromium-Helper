importScripts("uuid.js");

const GOOGLE_OAUTH_ALARM = "joulina-google-oauth-check";
const PLUGIN_SYNC_PATH = "/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair";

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
  const correlationId = detail.correlationId || joulinaUuid();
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

async function oauthCookieFingerprints() {
  const cookies = await chrome.cookies.getAll({name: "oauth_token"}).catch(() => []);
  const fingerprints = [];
  for (const cookie of cookies) {
    if (!cookie?.value || !String(cookie.domain || "").endsWith("google.com")) continue;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookie.value));
    fingerprints.push([...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join(""));
  }
  return [...new Set(fingerprints)];
}

async function postHandoff(origin, callbackPath, payload) {
  const endpoint = `${origin}${callbackPath}`;
  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  const correlationId = joulinaUuid();
  await diagnostic("handoff_transport_started", {correlationId, origin, detail: endpoint});
  try {
    await waitForTabOrigin(target.id, origin, correlationId);
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (url, body) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(url, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(body),
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json().catch(() => ({}));
          return {ok: response.ok, status: response.status, data, url, transport: "fetch"};
        } catch (fetchError) {
          return await new Promise((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", url, true);
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.timeout = 10000;
            xhr.onload = () => {
              let data = {};
              try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
              resolve({
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                data,
                url,
                transport: "xhr",
              });
            };
            xhr.onerror = () => resolve({
              ok: false,
              status: "network",
              data: {error: "xhr_failed", message: `XHR onerror after fetch ${fetchError.name}: ${fetchError.message}`},
              url,
              transport: "xhr",
            });
            xhr.ontimeout = () => resolve({
              ok: false,
              status: "timeout",
              data: {error: "xhr_timeout", message: "XHR timeout after 10000ms"},
              url,
              transport: "xhr",
            });
            xhr.send(JSON.stringify(body));
          });
        } finally {
          clearTimeout(timer);
        }
      },
      args: [endpoint, payload],
    });
    if (!result?.result?.ok) {
      const detail = result?.result?.data || {};
      await diagnostic("handoff_transport_http_error", {
        correlationId,
        origin,
        level: "error",
        error: detail.message || detail.error || `HTTP ${result?.result?.status || "network"}`,
        detail: `${result?.result?.transport || "fetch"} ${result?.result?.status || "network"} ${result?.result?.url || endpoint}`,
      });
      throw new Error(detail.message || detail.error || `Home Assistant HTTP ${result?.result?.status || "network"}`);
    }
      await diagnostic("handoff_transport_accepted", {
      correlationId,
      origin,
      detail: `${result.result.transport || "fetch"} ${result.result.status}`,
    });
    return result.result.data;
  } catch (error) {
    await diagnostic("handoff_transport_failed", {
      correlationId,
      origin,
      level: "error",
      error: error.message || String(error),
      detail: endpoint,
    });
    throw error;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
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
  if (request.flow.return_path) {
    const returnUrl = new URL(request.flow.return_path, origin);
    if (returnUrl.origin !== origin || returnUrl.pathname !== "/joulina") {
      throw new Error("Ongeldig lokaal terugkeerpad");
    }
  }
  return {...request, origin};
}

async function startPairing(request, homeAssistantTabId = null) {
  const sessionRequest = validateSessionRequest(request);
  const {origin, callback_path: callbackPath, token, flow} = sessionRequest;
  await setState({origin, callbackPath, token, flow, status: "preparing", message: "Koppelcode valideren…"});
  const prepared = await postHandoff(origin, callbackPath, {action: "prepare", token});
  const oauthCookieBaselines = await oauthCookieFingerprints();
  const tab = await chrome.tabs.create({url: flow.start_url});
  await setState({
    origin,
    callbackPath,
    token,
    flow,
    status: "login",
    message: flow.login_message || "Rond de browserverbinding af",
    embeddedTabId: tab.id,
    homeAssistantTabId,
    unlockUrl: prepared.unlock_url,
    oauthCookieBaselines,
  });
  await chrome.alarms.clear(GOOGLE_OAUTH_ALARM);
  await chrome.alarms.create(GOOGLE_OAUTH_ALARM, {periodInMinutes: 0.5});
  await diagnostic("google_login_tab_opened", {
    origin,
    detail: `tab=${tab.id} url=${flow.start_url}`,
  });
  return {ok: true};
}

async function checkOAuth(tabId) {
  const state = await getState();
  if (!state || state.status !== "login" || state.embeddedTabId !== tabId) return;
  const cookieUrls = [
    "https://accounts.google.com/",
    "https://www.google.com/",
  ];
  const candidates = [];
  for (const url of cookieUrls) {
    const cookie = await chrome.cookies.get({url, name: "oauth_token"}).catch(() => null);
    if (cookie) candidates.push(cookie);
  }
  const matches = await chrome.cookies.getAll({name: "oauth_token"}).catch(() => []);
  const cookies = [...candidates, ...matches].filter(
    (item) => item?.value && String(item.domain || "").endsWith("google.com")
  );
  const baselines = new Set(state.oauthCookieBaselines || []);
  let cookie = null;
  for (const candidate of cookies) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(candidate.value));
    const fingerprint = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    if (!baselines.has(fingerprint)) {
      cookie = candidate;
      break;
    }
  }
  if (!cookie?.value) {
    if (cookies.length && !state.staleOauthCookieNotified) {
      await setState({...state, staleOauthCookieNotified: true});
      await diagnostic("google_oauth_cookie_ignored_stale", {
        origin: state.origin,
        detail: `tab=${tabId} candidates=${cookies.length}`,
      });
    }
    return;
  }
  await chrome.alarms.clear(GOOGLE_OAUTH_ALARM);
  await diagnostic("google_oauth_cookie_detected", {origin: state.origin, detail: `tab=${tabId}`});
  await setState({...state, status: "unlock", oauthToken: cookie.value, message: "Google-keyherstel openen…"});
  await chrome.tabs.update(tabId, {url: state.unlockUrl});
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== GOOGLE_OAUTH_ALARM) return;
  getState().then(async (state) => {
    if (state?.status !== "login" || !Number.isInteger(state.embeddedTabId)) {
      await chrome.alarms.clear(GOOGLE_OAUTH_ALARM);
      return;
    }
    await diagnostic("google_oauth_alarm_check", {detail: `tab=${state.embeddedTabId}`});
    await checkOAuth(state.embeddedTabId);
  }).catch(async (error) => {
    await diagnostic("google_oauth_alarm_failed", {level: "error", error: error.message});
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !String(tab.url || "").startsWith("https://accounts.google.com/")) return;
  checkOAuth(tabId).catch(async (error) => {
    await setState({status: "error", message: error.message});
  });
});

chrome.cookies.onChanged.addListener((change) => {
  if (change.removed || change.cookie.name !== "oauth_token" || !String(change.cookie.domain).endsWith("google.com")) return;
  getState().then((state) => {
    if (state?.status === "login" && Number.isInteger(state.embeddedTabId)) {
      return checkOAuth(state.embeddedTabId);
    }
  }).catch(async (error) => {
    await setState({status: "error", message: error.message});
  });
});

async function completePairing(tabId, vaultKeys) {
  const state = await getState();
  if (!state || state.status !== "unlock" || state.embeddedTabId !== tabId) return;
  await setState({...state, status: "completing", message: "Accountgegevens intern verwerken…"});
  await diagnostic("google_vault_completion_started", {origin: state.origin, detail: `tab=${tabId}`});
  const result = await postHandoff(state.origin, state.callbackPath, {
    action: "complete",
    token: state.token,
    oauth_token: state.oauthToken,
    vault_keys: typeof vaultKeys === "string" ? vaultKeys : JSON.stringify(vaultKeys),
  });
  await diagnostic("google_vault_completion_accepted", {origin: state.origin, detail: `tab=${tabId}`});
  await chrome.alarms.clear(GOOGLE_OAUTH_ALARM);
  await chrome.tabs.remove(tabId).catch(() => {});
  await setState({status: "completed", message: "Google-account verbonden", account: result.account});
  const returnUrl = new URL(state.flow?.return_path || "/joulina", state.origin).href;
  const originalTab = Number.isInteger(state.homeAssistantTabId)
    ? await chrome.tabs.get(state.homeAssistantTabId).catch(() => null)
    : null;
  if (originalTab?.id && new URL(originalTab.url || state.origin).origin === state.origin) {
    await chrome.tabs.update(originalTab.id, {url: returnUrl, active: true});
    await diagnostic("google_completion_reused_tab", {origin: state.origin, detail: `tab=${originalTab.id}`});
    return;
  }
  await chrome.tabs.create({url: returnUrl, active: true});
  await diagnostic("google_completion_created_tab", {origin: state.origin});
}

async function waitForTabOrigin(tabId, origin, correlationId) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    await diagnostic("pairing_transport_tab_status", {
      correlationId,
      origin,
      detail: `status=${tab?.status || "missing"} url=${tab?.url || ""}`,
    });
    if (tab?.status === "complete" && tab.url) {
      try {
        if (new URL(tab.url).origin === origin) return tab;
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Home Assistant-tab werd niet tijdig geladen (${origin})`);
}

async function postPairing(origin, payload) {
  const endpoint = `${origin}/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair`;
  const correlationId = payload.correlation_id || joulinaUuid();
  if (payload.token) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(payload.token).trim()));
    const tokenHashPrefix = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 12);
    payload = {...payload, token: String(payload.token).trim(), token_hash_prefix: tokenHashPrefix};
    await diagnostic("pairing_token_fingerprint", {correlationId, origin, detail: tokenHashPrefix});
  }
  payload = {...payload, correlation_id: correlationId};
  await diagnostic(payload.action === "heartbeat" ? "heartbeat_request" : "pairing_request", {correlationId, origin});

  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  await diagnostic(existing ? "pairing_transport_existing_tab" : "pairing_transport_tab_created", {
    correlationId,
    origin,
    detail: target?.id ? `tab=${target.id}` : "",
  });
  try {
    const readyTab = await waitForTabOrigin(target.id, origin, correlationId);
    await diagnostic("pairing_transport_tab_ready", {
      correlationId,
      origin,
      detail: `url=${readyTab.url}`,
    });
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (pairingEndpoint, pairingPayload) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(pairingEndpoint, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(pairingPayload),
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json().catch(() => ({}));
          return {ok: response.ok, status: response.status, data, url: pairingEndpoint};
        } catch (fetchError) {
          const xhrResult = await new Promise((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", pairingEndpoint, true);
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.timeout = 10000;
            xhr.onload = () => {
              let data = {};
              try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
              resolve({
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                data,
                url: pairingEndpoint,
                transport: "xhr",
              });
            };
            xhr.onerror = () => resolve({
              ok: false,
              status: "network",
              data: {error: "xhr_failed", message: `XHR onerror after fetch ${fetchError.name}: ${fetchError.message}`},
              url: pairingEndpoint,
              transport: "xhr",
            });
            xhr.ontimeout = () => resolve({
              ok: false,
              status: "timeout",
              data: {error: "xhr_timeout", message: "XHR timeout after 10000ms"},
              url: pairingEndpoint,
              transport: "xhr",
            });
            xhr.send(JSON.stringify(pairingPayload));
          });
          return xhrResult;
        } finally {
          clearTimeout(timer);
        }
      },
      args: [endpoint, payload],
    });
    if (!result?.result?.ok) {
      const detail = result?.result?.data || {};
      await diagnostic("pairing_tab_http_error", {
        correlationId,
        origin,
        level: "error",
        error: detail.message || detail.error || `HTTP ${result?.result?.status || "network"}`,
        detail: `${result?.result?.transport || "fetch"} ${result?.result?.url || endpoint}`,
        exceptionType: detail.message?.split(":", 1)[0] || "",
      });
      throw new Error(
        detail.message
          || (detail.error === "expired_or_invalid_pairing"
            ? "De koppelcode is verlopen of ongeldig. Maak een nieuwe code in de Bridge-add-on."
            : `Koppelen via Home Assistant mislukte (HTTP ${result?.result?.status || "netwerk"}).`),
      );
    }
    await diagnostic(payload.action === "heartbeat" ? "heartbeat_accepted_tab" : "pairing_accepted_tab", {correlationId, origin});
    return result.result.data;
  } catch (error) {
    await diagnostic("pairing_tab_failed", {correlationId, origin, level: "error", error: error.message || String(error)});
    throw error;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
}

async function syncPlugin(origin, action = "check") {
  const {haPairingId, joulinaDiagnostics = [], lastSyncedDiagnosticTimestamp = 0} = await chrome.storage.local.get([
    "haPairingId",
    "joulinaDiagnostics",
    "lastSyncedDiagnosticTimestamp",
  ]);
  if (!haPairingId) throw new Error("Plugin is niet gekoppeld");
  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  const events = joulinaDiagnostics.filter((event) => Number(event.timestamp || 0) > lastSyncedDiagnosticTimestamp);
  try {
    await waitForTabOrigin(target.id, origin, joulinaUuid());
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (url, body) => {
        const response = await fetch(url, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(body),
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        return {ok: response.ok, status: response.status, data};
      },
      args: [`${origin}${PLUGIN_SYNC_PATH}`, {
        action: "plugin_sync",
        plugin_action: action,
        pairing_id: haPairingId,
        origin,
        extension_version: chrome.runtime.getManifest().version,
        events: events.slice(-50),
      }],
    });
    if (!result?.result?.ok) {
      throw new Error(result?.result?.data?.error || `Bridge-updatecontrole HTTP ${result?.result?.status || "netwerk"}`);
    }
    const latestTimestamp = events.reduce((latest, event) => Math.max(latest, Number(event.timestamp || 0)), lastSyncedDiagnosticTimestamp);
    await chrome.storage.local.set({lastSyncedDiagnosticTimestamp: latestTimestamp});
    return result.result.data;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
}

async function checkForUpdate(_sender, action = "check") {
  const {haOrigin, lastUpdateCheck = 0} = await chrome.storage.local.get(["haOrigin", "lastUpdateCheck"]);
  if (!haOrigin) return {ok: false, version: chrome.runtime.getManifest().version, error: "Plugin is niet gekoppeld"};
  if (action === "check" && Date.now() - lastUpdateCheck < 60 * 1000) {
    const cached = (await chrome.storage.local.get("pluginUpdate")).pluginUpdate;
    return cached || {ok: true, version: chrome.runtime.getManifest().version, updateStatus: "current"};
  }
  const started = Date.now();
  try {
    const status = await syncPlugin(haOrigin, action);
    const update = {
      ok: true,
      version: chrome.runtime.getManifest().version,
      availableVersion: status.latest_version,
      updateStatus: status.update_available ? "update_available" : "current",
      updateAvailable: Boolean(status.update_available),
      filename: status.filename,
      sha256: status.sha256,
      data: status.data,
    };
    const {data: _data, ...metadata} = update;
    await chrome.storage.local.set({lastUpdateCheck: Date.now(), pluginUpdate: metadata});
    await diagnostic("update_check_completed", {
      origin: haOrigin,
      durationMs: Date.now() - started,
      detail: `${update.version} -> ${update.availableVersion || update.version}`,
    });
    return update;
  } catch (error) {
    await diagnostic("update_check_failed", {
      origin: haOrigin,
      level: "error",
      durationMs: Date.now() - started,
      error: error.message,
    });
    throw error;
  }
}

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state?.embeddedTabId === tabId && state.status !== "completed") {
    await chrome.alarms.clear(GOOGLE_OAUTH_ALARM);
    await chrome.storage.session.remove("joulinaState");
  }
});

chrome.runtime.onInstalled.addListener(() => diagnostic("extension_installed_or_updated"));
chrome.runtime.onStartup.addListener(() => diagnostic("extension_started"));

let lastAccountsPage = "";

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
        const originTabs = await chrome.tabs.query({url: `${origin}/*`});
        let injectedTabs = 0;
        for (const tab of originTabs) {
          if (!tab.id || tab.url === `chrome://extensions/`) continue;
          try {
            const [present] = await chrome.scripting.executeScript({
              target: {tabId: tab.id},
              func: () => Boolean(document.documentElement?.dataset.joulinaExtensionVersion),
            });
            if (!present?.result) {
              await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["ha-bridge.js"]});
              injectedTabs += 1;
            }
          } catch (error) {
            await diagnostic("content_script_existing_tab_failed", {
              correlationId: message.correlationId,
              origin,
              level: "warn",
              detail: `tab=${tab.id}`,
              error: error.message,
            });
          }
        }
        await diagnostic("content_script_registered", {
          correlationId: message.correlationId,
          origin,
          detail: `existingTabsInjected=${injectedTabs}`,
        });
        sendResponse({ok: true, origin, injectedTabs});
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
        const correlationId = message.correlationId || joulinaUuid();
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
        const update = await checkForUpdate(null, "check").catch((error) => ({
          ok: false,
          error: error.message,
        }));
        sendResponse({
          ok: true,
          paired: true,
          online: true,
          origin: haOrigin,
          version: chrome.runtime.getManifest().version,
          updateAvailable: Boolean(update.updateAvailable),
          availableVersion: update.availableVersion || null,
          updateError: update.ok ? null : update.error,
        });
      } catch (error) {
        const explicitInvalid = /pairing is no longer registered|verlopen|expired_or_invalid_pairing|not registered/i.test(error.message || "");
        if (explicitInvalid) await chrome.storage.local.remove("haPairingId");
        await diagnostic(explicitInvalid ? "status_invalidated" : "status_transport_error", {
          origin: haOrigin,
          level: explicitInvalid ? "error" : "warn",
          error: error.message,
        });
        sendResponse({
          ok: false,
          paired: !explicitInvalid,
          online: false,
          degraded: !explicitInvalid,
          origin: haOrigin,
          error: explicitInvalid ? error.message : `Tijdelijk offline, koppeling wordt behouden: ${error.message}`,
        });
      }
    })();
    return true;
  }
  if (message?.type === "start") {
    startPairing(message.request, sender.tab?.id || null)
      .then(sendResponse)
      .catch((error) => sendResponse({ok: false, error: error.message}));
    return true;
  }
  if (message?.type === "check-update") {
    checkForUpdate(sender, message.action || (message.requestUpdate ? "check-force" : "check"))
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
    const pageStatus = `${message.url || ""}|${message.readyState || "unknown"}`;
    if (pageStatus !== lastAccountsPage) {
      lastAccountsPage = pageStatus;
      diagnostic("google_login_page_observed", {
        detail: `tab=${sender.tab.id} readyState=${message.readyState || "unknown"} url=${message.url || ""}`,
      });
    }
    checkOAuth(sender.tab.id).catch(async (error) => {
      await setState({status: "error", message: error.message});
    });
    return;
  }
  if (message?.type === "vault-event" && sender.tab?.id) {
    const allowed = new Set(["vault_page_loaded", "vault_hook_ready", "vault_keys_captured", "vault_closed"]);
    if (allowed.has(message.event)) {
      diagnostic(`google_${message.event}`, {
        detail: message.event === "vault_keys_captured"
          ? `tab=${sender.tab.id} hasValue=${Boolean(message.detail?.hasValue)}`
          : `tab=${sender.tab.id}`,
      });
    }
    return;
  }
  if (message?.type === "vault-keys" && sender.tab?.id) {
    completePairing(sender.tab.id, message.vaultKeys).catch(async (error) => {
      await diagnostic("google_vault_completion_failed", {
        level: "error",
        error: error.message,
        detail: `tab=${sender.tab.id}`,
      });
      await setState({status: "error", message: error.message});
    });
  }
});
