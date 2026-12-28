const VERSION = chrome.runtime.getManifest().version;
const SOURCE = "joulina-chromium-helper";

function publish(detail) {
  document.documentElement.dataset.joulinaExtensionVersion = detail.version;
  document.documentElement.dataset.joulinaExtensionUpdate = detail.updateStatus || "unknown";
  window.dispatchEvent(new CustomEvent("joulina-extension-status", {detail: {...detail, source: SOURCE}}));
}

window.addEventListener("joulina-extension-request", async (event) => {
  const request = event.detail;
  if (!request || request.source !== "joulina-tracking") return;
  const result = await chrome.runtime.sendMessage({
    type: "check-update",
    requestUpdate: request.type === "check-update",
  }).catch((error) => ({ok: false, version: VERSION, error: error.message}));
  publish({...result, requestId: request.requestId});
});

publish({ok: true, version: VERSION, updateStatus: "unknown"});
