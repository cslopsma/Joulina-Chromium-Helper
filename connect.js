const originInput = document.querySelector("#origin");
const tokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const statusElement = document.querySelector("#status");
const logs = document.querySelector("#logs");

function setStatus(message, kind = "") {
  statusElement.textContent = message;
  statusElement.className = `status ${kind}`;
}

function correlationId() {
  return new URLSearchParams(location.search).get("correlation") || crypto.randomUUID();
}

async function log(event, data = {}) {
  await chrome.runtime.sendMessage({
    type: "popup-diagnostic",
    event,
    correlationId: correlationId(),
    ...data,
  }).catch(() => {});
}

function format(events) {
  return [...(events || [])].reverse().slice(0, 30).map((event) => {
    const time = new Date(event.timestamp).toLocaleTimeString("nl-NL");
    return `${time} [${event.level || "info"}] ${event.event}\n  id=${event.correlationId || "-"}${event.origin ? `\n  origin=${event.origin}` : ""}${event.detail ? `\n  detail=${event.detail}` : ""}${event.error ? `\n  fout=${event.error}` : ""}`;
  }).join("\n\n") || "Nog geen gebeurtenissen.";
}

async function refreshLogs() {
  const result = await chrome.runtime.sendMessage({type: "diagnostics"}).catch(() => ({}));
  logs.textContent = format(result?.events);
}

async function initialize() {
  const {haOrigin, haOriginDraft} = await chrome.storage.local.get(["haOrigin", "haOriginDraft"]);
  const {haPairTokenDraft} = await chrome.storage.session.get("haPairTokenDraft");
  originInput.value = new URLSearchParams(location.search).get("origin") || haOriginDraft || haOrigin || "";
  tokenInput.value = haPairTokenDraft || "";
  await log("connect_tab_opened", {origin: originInput.value});
  await refreshLogs();
}

connect.addEventListener("click", async () => {
  connect.disabled = true;
  const id = correlationId();
  const started = Date.now();
  try {
    const origin = new URL(originInput.value.trim()).origin;
    const token = tokenInput.value.trim();
    if (!token) throw new Error("Plak de koppelcode uit de Bridge-add-on.");
    const pattern = `${origin}/*`;
    await log("origin_permission_requested", {origin, detail: pattern});
    setStatus("Wacht op toestemming voor deze Home Assistant-server…");
    let granted;
    try {
      granted = await chrome.permissions.request({origins: [pattern]});
    } catch (error) {
      await log("origin_permission_exception", {origin, level: "error", error: `${error.name}: ${error.message}`, durationMs: Date.now() - started});
      throw error;
    }
    await log(granted ? "origin_permission_granted" : "origin_permission_denied", {origin, level: granted ? "info" : "error", durationMs: Date.now() - started, error: chrome.runtime.lastError?.message});
    if (!granted) throw new Error("Toegang tot Home Assistant is niet toegestaan.");
    await chrome.storage.local.set({haOriginDraft: origin});
    const registration = await chrome.runtime.sendMessage({type: "register-home-assistant", origin, correlationId: id});
    if (!registration?.ok) throw new Error(registration?.error || "Content script registreren is mislukt.");
    await log("pairing_request_sending", {origin});
    setStatus("Koppelcode bij Home Assistant controleren…");
    const result = await chrome.runtime.sendMessage({type: "pair-home-assistant", origin, token, correlationId: id});
    if (!result?.ok) throw new Error(result?.error || "Koppelen via Home Assistant is mislukt.");
    await chrome.storage.session.remove("haPairTokenDraft");
    setStatus("Gekoppeld. Je kunt dit tabblad sluiten en teruggaan naar Tracking.", "ok");
    await refreshLogs();
  } catch (error) {
    await log("pairing_connect_tab_failed", {origin: originInput.value.trim(), level: "error", error: error.message || String(error), exceptionType: error.name});
    setStatus(error.message || String(error), "error");
    await refreshLogs();
    connect.disabled = false;
  }
});

initialize();
