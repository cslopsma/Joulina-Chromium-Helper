const originInput = document.querySelector("#origin");
const pairTokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const status = document.querySelector("#status");
const diagnostics = document.querySelector("#diagnostics");
const copyDiagnostics = document.querySelector("#copy-diagnostics");
const clearDiagnostics = document.querySelector("#clear-diagnostics");

function formatDiagnostics(events) {
  if (!events?.length) return "Nog geen gebeurtenissen.";
  return [...events].reverse().map((event) => {
    const time = new Date(event.timestamp).toLocaleTimeString("nl-NL");
    return `${time} [${event.level || "info"}] ${event.event}\n  id=${event.correlationId || "-"}${event.origin ? `\n  origin=${event.origin}` : ""}${event.detail ? `\n  detail=${event.detail}` : ""}${Number.isFinite(event.durationMs) ? `\n  duur=${event.durationMs}ms` : ""}${event.exceptionType ? `\n  type=${event.exceptionType}` : ""}${event.error ? `\n  fout=${event.error}` : ""}`;
  }).join("\n\n");
}

async function refreshDiagnostics() {
  const result = await chrome.runtime.sendMessage({type: "diagnostics"}).catch(() => ({events: []}));
  diagnostics.textContent = formatDiagnostics(result?.events || []);
}

copyDiagnostics.addEventListener("click", async () => {
  await navigator.clipboard.writeText(diagnostics.textContent);
  copyDiagnostics.textContent = "Gekopieerd";
  setTimeout(() => { copyDiagnostics.textContent = "Log kopiëren"; }, 1500);
});
clearDiagnostics.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({type: "clear-diagnostics"});
  await refreshDiagnostics();
});
chrome.runtime.sendMessage({type: "popup-opened"}).finally(refreshDiagnostics);
refreshDiagnostics();
setInterval(refreshDiagnostics, 2000);

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = kind;
}

async function checkPairingStatus() {
  setStatus("Verbinding met Bridge-add-on controleren…");
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ok: false, error: "Statuscontrole duurde te lang. Controleer de Home Assistant URL."}), 7000));
  const result = await Promise.race([
    chrome.runtime.sendMessage({type: "bridge-status"}),
    timeout,
  ]).catch((error) => ({ok: false, error: error?.message || "Statuscontrole mislukt."}));
  if (result?.origin) originInput.value = result.origin;
  if (result?.paired) {
    setStatus(`Gekoppeld · add-on online · plugin v${result.version || chrome.runtime.getManifest().version}`, "ok");
  } else {
    setStatus(result?.error || "Niet gekoppeld. Vul de koppelcode uit de Bridge-add-on in.", result?.origin ? "error" : "");
  }
  return result;
}

chrome.storage.local.get(["haOrigin", "haOriginDraft"], ({haOrigin, haOriginDraft}) => {
  const savedOrigin = haOrigin || haOriginDraft;
  if (savedOrigin) originInput.value = savedOrigin;
});
chrome.storage.session.get(["haPairTokenDraft"], ({haPairTokenDraft}) => {
  if (haPairTokenDraft) pairTokenInput.value = haPairTokenDraft;
});
originInput.addEventListener("input", () => chrome.storage.local.set({haOriginDraft: originInput.value.trim()}));
pairTokenInput.addEventListener("input", () => chrome.storage.session.set({haPairTokenDraft: pairTokenInput.value.trim()}));
checkPairingStatus();

async function registerHomeAssistant(origin) {
  const id = "joulina-home-assistant";
  await chrome.scripting.unregisterContentScripts({ids: [id]}).catch(() => {});
  await chrome.scripting.registerContentScripts([{
    id,
    matches: [`${origin}/*`],
    js: ["ha-bridge.js"],
    runAt: "document_start",
    persistAcrossSessions: true,
  }]);
}

connect.addEventListener("click", async () => {
  connect.disabled = true;
  const correlationId = crypto.randomUUID();
  await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "pairing_button_clicked", correlationId}).catch(() => {});
  setStatus("Home Assistant-toegang aanvragen…");
  try {
    const rawOrigin = originInput.value.trim();
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "origin_validation_started", correlationId, origin: rawOrigin}).catch(() => {});
    let parsed;
    try {
      parsed = new URL(rawOrigin);
    } catch (error) {
      await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "origin_invalid", correlationId, level: "error", error: `${error.name}: ${error.message}`}).catch(() => {});
      throw error;
    }
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("URL moet met http of https beginnen");
    const origin = parsed.origin;
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "origin_validated", correlationId, origin}).catch(() => {});
    const permissionPattern = `${origin}/*`;
    const permissionStartedAt = Date.now();
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "origin_permission_requested", correlationId, origin, detail: permissionPattern}).catch(() => {});
    let granted;
    try {
      granted = await chrome.permissions.request({origins: [permissionPattern]});
    } catch (error) {
      await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "origin_permission_exception", correlationId, origin, level: "error", error: `${error.name}: ${error.message}`, durationMs: Date.now() - permissionStartedAt}).catch(() => {});
      throw error;
    }
    const runtimeError = chrome.runtime.lastError?.message || "";
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: granted ? "origin_permission_granted" : "origin_permission_denied", correlationId, origin, level: granted ? "info" : "error", detail: permissionPattern, error: runtimeError, durationMs: Date.now() - permissionStartedAt}).catch(() => {});
    if (!granted) throw new Error("Toegang tot Home Assistant is niet toegestaan");
    await chrome.storage.local.set({haOriginDraft: origin});
    await registerHomeAssistant(origin);
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "content_script_registered", correlationId, origin}).catch(() => {});
    const pairToken = pairTokenInput.value.trim();
    if (!pairToken) {
      const pairedOrigin = (await chrome.storage.local.get("haOrigin")).haOrigin;
      if (pairedOrigin !== origin) throw new Error("Plak de koppelcode uit de Bridge-add-on om deze Home Assistant-origin te koppelen.");
    } else {
      setStatus("Koppelcode controleren bij Home Assistant…");
      await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "pairing_request_sending", correlationId, origin}).catch(() => {});
      const result = await chrome.runtime.sendMessage({
        type: "pair-home-assistant",
        origin,
        token: pairToken,
        correlationId,
      });
      if (!result?.ok) throw new Error(result?.error || "Koppelen via Home Assistant is mislukt.");
      pairTokenInput.value = "";
      await chrome.storage.session.remove("haPairTokenDraft");
      const live = await checkPairingStatus();
      if (!live?.paired) throw new Error(live?.error || "Koppeling is aangemaakt maar de live Bridge-status kon niet worden bevestigd.");
    }
    connect.disabled = false;
  } catch (error) {
    const pairToken = pairTokenInput.value.trim();
    if (pairToken) await chrome.storage.session.set({haPairTokenDraft: pairToken});
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "pairing_popup_failed", correlationId, origin: originInput.value.trim(), level: "error", error: error.message || String(error), exceptionType: error.name}).catch(() => {});
    setStatus(error.message || String(error), "error");
    connect.disabled = false;
  }
});
