const ENDPOINT = "/api/joulina_tracking/google_auth_handoff";

async function setState(state) {
  await chrome.storage.session.set({joulinaState: state});
}

async function getState() {
  return (await chrome.storage.session.get("joulinaState")).joulinaState || null;
}

async function postHandoff(origin, payload) {
  const response = await fetch(`${origin}${ENDPOINT}`, {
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

async function startPairing(origin, token) {
  await setState({origin, token, status: "preparing", message: "Koppelcode valideren…"});
  const prepared = await postHandoff(origin, {action: "prepare", token});
  const tab = await chrome.tabs.create({url: "https://accounts.google.com/EmbeddedSetup"});
  await setState({
    origin,
    token,
    status: "login",
    message: "Log in bij Google",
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
  const result = await postHandoff(state.origin, {
    action: "complete",
    token: state.token,
    oauth_token: state.oauthToken,
    vault_keys: typeof vaultKeys === "string" ? vaultKeys : JSON.stringify(vaultKeys),
  });
  await chrome.tabs.remove(tabId).catch(() => {});
  await setState({status: "completed", message: "Google-account verbonden", account: result.account});
  await chrome.tabs.create({url: `${state.origin}/joulina`});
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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "start") {
    startPairing(message.origin, message.token)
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
