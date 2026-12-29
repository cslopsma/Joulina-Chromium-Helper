const originInput = document.querySelector("#origin");
const pairTokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const openConnect = document.querySelector("#open-connect");
const status = document.querySelector("#status");
const diagnostics = document.querySelector("#diagnostics");
const copyDiagnostics = document.querySelector("#copy-diagnostics");
const clearDiagnostics = document.querySelector("#clear-diagnostics");
const checkUpdate = document.querySelector("#check-update");
const downloadUpdate = document.querySelector("#download-update");
const grantFlowPermissions = document.querySelector("#grant-flow-permissions");
const pluginVersion = document.querySelector("#plugin-version");
pluginVersion.textContent = `v${chrome.runtime.getManifest().version}`;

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

async function refreshFlowPermissions() {
  const result = await chrome.runtime.sendMessage({type: "pending-flow-permissions"}).catch(() => ({}));
  const pending = result?.pending;
  if (!pending?.origins?.length) {
    grantFlowPermissions.hidden = true;
    return null;
  }
  grantFlowPermissions.hidden = false;
  grantFlowPermissions.dataset.origins = JSON.stringify(pending.origins);
  grantFlowPermissions.dataset.requestId = pending.requestId || "";
  const hosts = pending.origins.map((origin) => new URL(origin).hostname).join(", ");
  grantFlowPermissions.textContent = `Toegang toestaan voor: ${hosts}`;
  grantFlowPermissions.title = pending.origins.join("\n");
  return pending;
}

grantFlowPermissions.addEventListener("click", async () => {
  const origins = JSON.parse(grantFlowPermissions.dataset.origins || "[]");
  grantFlowPermissions.disabled = true;
  try {
    const granted = await chrome.permissions.request({origins});
    if (!granted) throw new Error("Browsertoegang is niet toegestaan.");
    const cleared = await chrome.runtime.sendMessage({
      type: "clear-pending-flow-permissions",
      requestId: grantFlowPermissions.dataset.requestId,
    });
    if (!cleared?.ok) throw new Error("De permissionaanvraag is tussentijds gewijzigd. Controleer de hosts opnieuw.");
    setStatus("Browsertoegang toegestaan. Start de koppeling opnieuw in Joulina.", "ok");
    grantFlowPermissions.hidden = true;
  } catch (error) {
    setStatus(error?.message || "Browsertoegang toestaan is mislukt.", "error");
  } finally {
    grantFlowPermissions.disabled = false;
  }
});

async function checkPairingStatus() {
  checkUpdate.disabled = true;
  downloadUpdate.disabled = true;
  setStatus("Verbinding met Bridge-add-on controleren…");
  const timeout = new Promise((resolve) => setTimeout(() => resolve({ok: false, error: "Statuscontrole duurde te lang. Controleer de Home Assistant URL."}), 7000));
  const result = await Promise.race([
    chrome.runtime.sendMessage({type: "bridge-status"}),
    timeout,
  ]).catch((error) => ({ok: false, error: error?.message || "Statuscontrole mislukt."}));
  if (result?.origin) originInput.value = result.origin;
  if (result?.paired && result?.online !== false) {
    const version = result.version || chrome.runtime.getManifest().version;
    checkUpdate.disabled = false;
    downloadUpdate.disabled = !result.updateAvailable;
    setStatus(result.updateAvailable
      ? `Gekoppeld · plugin v${version} · update v${result.availableVersion} beschikbaar`
      : `Gekoppeld · add-on online · plugin v${version} · actueel`, "ok");
  } else if (result?.paired && result?.degraded) {
    setStatus(`Gekoppeld · tijdelijk offline; opnieuw proberen vindt automatisch plaats.`, "");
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
refreshFlowPermissions();

async function verifyChecksum(bytes, expected) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const actual = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join("");
  if (actual !== expected) throw new Error("De pluginupdate heeft geen geldige checksum.");
}

checkUpdate.addEventListener("click", async () => {
  checkUpdate.disabled = true;
  setStatus("Update zoeken via de gekoppelde Bridge…");
  const result = await chrome.runtime.sendMessage({type: "check-update", action: "check-force"})
    .catch((error) => ({ok: false, error: error.message}));
  if (!result?.ok) {
    setStatus(result?.error || "Updatecontrole mislukt.", "error");
    checkUpdate.disabled = false;
    return;
  }
  downloadUpdate.disabled = !result.updateAvailable;
  setStatus(result.updateAvailable
    ? `Update ${result.availableVersion} beschikbaar.`
    : `Plugin ${result.version} is actueel.`, "ok");
  checkUpdate.disabled = false;
});

downloadUpdate.addEventListener("click", async () => {
  downloadUpdate.disabled = true;
  setStatus("Geverifieerde update downloaden…");
  const result = await chrome.runtime.sendMessage({type: "check-update", action: "download"})
    .catch((error) => ({ok: false, error: error.message}));
  try {
    if (!result?.ok || !result.data) throw new Error(result?.error || "Bridge gaf geen updatebestand terug.");
    const binary = atob(result.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    await verifyChecksum(bytes, result.sha256);
    const url = URL.createObjectURL(new Blob([bytes], {type: "application/zip"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = result.filename || "JoulinaChromiumPlugin.zip";
    link.click();
    URL.revokeObjectURL(url);
    setStatus("Update gedownload. Pak over de huidige extensiemap uit en klik Herladen in Edge.", "ok");
  } catch (error) {
    setStatus(error.message, "error");
    downloadUpdate.disabled = false;
  }
});

openConnect.addEventListener("click", async () => {
  const configured = originInput.value.trim();
  try {
    const origin = configured ? new URL(configured).origin : "";
    if (origin) await chrome.storage.local.set({haOriginDraft: origin});
    const connectUrl = new URL(chrome.runtime.getURL("connect.html"));
    if (origin) connectUrl.searchParams.set("origin", origin);
    await chrome.tabs.create({url: connectUrl.href});
    window.close();
  } catch (error) {
    setStatus(error?.message || "De Home Assistant URL is ongeldig.", "error");
  }
});

connect.addEventListener("click", async () => {
  connect.disabled = true;
  const correlationId = joulinaUuid();
  await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "pairing_button_clicked", correlationId}).catch(() => {});
  setStatus("Home Assistant-toegang aanvragen…");
  try {
    const rawOrigin = originInput.value.trim();
    const parsed = new URL(rawOrigin);
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("URL moet met http of https beginnen");
    const origin = parsed.origin;
    const pairToken = pairTokenInput.value.trim();
    await chrome.storage.local.set({haOriginDraft: origin});
    await chrome.storage.session.set({haPairTokenDraft: pairToken});
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "connect_tab_opening", correlationId, origin}).catch(() => {});
    const connectUrl = new URL(chrome.runtime.getURL("connect.html"));
    connectUrl.searchParams.set("origin", origin);
    connectUrl.searchParams.set("correlation", correlationId);
    await chrome.tabs.create({url: connectUrl.href});
    setStatus("Koppeltabblad geopend. Voltooi de toestemming daar.");
    connect.disabled = false;
  } catch (error) {
    const pairToken = pairTokenInput.value.trim();
    if (pairToken) await chrome.storage.session.set({haPairTokenDraft: pairToken});
    await chrome.runtime.sendMessage({type: "popup-diagnostic", event: "pairing_popup_failed", correlationId, origin: originInput.value.trim(), level: "error", error: error.message || String(error), exceptionType: error.name}).catch(() => {});
    setStatus(error.message || String(error), "error");
    connect.disabled = false;
  }
});
