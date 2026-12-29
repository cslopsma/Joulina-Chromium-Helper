const originInput = document.querySelector("#origin");
const tokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const openJoulina = document.querySelector("#open-joulina");
const statusElement = document.querySelector("#status");
const logs = document.querySelector("#logs");
const copyLogs = document.querySelector("#copy-logs");
const pluginVersion = document.querySelector("#plugin-version");
pluginVersion.textContent = `v${chrome.runtime.getManifest().version}`;

function setStatus(message, kind = "") {
  statusElement.textContent = message;
  statusElement.className = `status ${kind}`;
}

function correlationId() {
  return new URLSearchParams(location.search).get("correlation") || joulinaUuid();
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

copyLogs.addEventListener("click", async () => {
  const text = logs.textContent || "Nog geen gebeurtenissen.";
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      if (!copied) throw new Error("Kopiëren is geweigerd");
    }
    copyLogs.textContent = "Gekopieerd";
    setTimeout(() => { copyLogs.textContent = "Log kopiëren"; }, 1800);
  } catch (error) {
    copyLogs.textContent = "Kopiëren mislukt";
    copyLogs.title = error?.message || "Kopiëren is mislukt";
  }
});

async function initialize() {
  const {haOrigin, haOriginDraft} = await chrome.storage.local.get(["haOrigin", "haOriginDraft"]);
  const {haPairTokenDraft} = await chrome.storage.session.get("haPairTokenDraft");
  originInput.value = new URLSearchParams(location.search).get("origin") || haOriginDraft || haOrigin || "";
  tokenInput.value = haPairTokenDraft || "";
  await log("connect_tab_opened", {origin: originInput.value});
  await refreshLogs();
}

openJoulina.addEventListener("click", async () => {
  try {
    const origin = new URL(originInput.value.trim()).origin;
    window.location.href = `${origin}/joulina-app-store?view=addons`;
  } catch (error) {
    setStatus(error?.message || "Vul eerst een geldige Home Assistant URL in.", "error");
  }
});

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
    const live = await chrome.runtime.sendMessage({type: "bridge-status"}).catch(() => ({}));
    setStatus(live?.paired
      ? `Gekoppeld · plugin v${live.version || chrome.runtime.getManifest().version} · Bridge online${live.updateAvailable ? ` · update v${live.availableVersion} beschikbaar` : ""}`
      : "Gekoppeld opgeslagen. De live status wordt automatisch opnieuw bevestigd.", "ok");
    await refreshLogs();
  } catch (error) {
    await log("pairing_connect_tab_failed", {origin: originInput.value.trim(), level: "error", error: error.message || String(error), exceptionType: error.name});
    setStatus(error.message || String(error), "error");
    await refreshLogs();
    connect.disabled = false;
  }
});

initialize();
