const unlockFlow = new URL(location.href).pathname.startsWith("/encryption/unlock/")
  || new URL(location.href).searchParams.get("flowName") === "EncryptionUnlockAndroid";

if (!unlockFlow) {
  // Ordinary EmbeddedSetup pages continue through accounts.js only.
} else {
window.addEventListener("joulina-vault-event", (event) => {
  chrome.runtime.sendMessage({
    type: "vault-event",
    event: event.detail?.event,
    detail: event.detail,
  }).catch(() => {});
});

window.addEventListener("joulina-vault-result", (event) => {
  chrome.runtime.sendMessage({type: "vault-keys", vaultKeys: event.detail}).catch(() => {});
}, {once: true});
}
