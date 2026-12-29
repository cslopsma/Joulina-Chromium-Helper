const VERSION = chrome.runtime.getManifest().version;
const SOURCE = "joulina-chromium-helper";

function publish(detail) {
  document.documentElement.dataset.joulinaExtensionVersion = detail.version;
  document.documentElement.dataset.joulinaExtensionUpdate = detail.updateStatus || "unknown";
  window.dispatchEvent(new CustomEvent("joulina-extension-status", {detail: {...detail, source: SOURCE}}));
}

async function isPairedOrigin() {
  const {haOrigin} = await chrome.storage.local.get("haOrigin");
  return haOrigin === window.location.origin;
}

async function heartbeatPairing() {
  if (!await isPairedOrigin()) return;
  const result = await chrome.runtime.sendMessage({type: "bridge-status"})
    .catch(() => ({ok: false, paired: false}));
  publish({...result, heartbeat: true});
}

window.addEventListener("joulina-extension-request", async (event) => {
  const request = event.detail;
  if (!request || !/^joulina_[a-z0-9_]+$/.test(request.source || "")) return;
  if (!await isPairedOrigin()) {
    publish({
      ok: false,
      paired: false,
      version: VERSION,
      requestId: request.requestId,
      error: "Koppel de plugin eerst via de Chromium Bridge-add-on",
    });
    return;
  }
  const message = request.type === "browser-session"
    ? {type: "start", request: request.session}
    : request.type === "bridge-status"
      ? {type: "bridge-status"}
      : {type: "check-update", requestUpdate: request.type === "check-update"};
  const result = await chrome.runtime.sendMessage(message)
    .catch((error) => ({ok: false, version: VERSION, error: error.message}));
  publish({...result, requestId: request.requestId});
});

publish({ok: true, version: VERSION, updateStatus: "unknown"});
heartbeatPairing();
setInterval(heartbeatPairing, 30000);
