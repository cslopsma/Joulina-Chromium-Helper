window.addEventListener("joulina-vault-result", (event) => {
  chrome.runtime.sendMessage({type: "vault-keys", vaultKeys: event.detail}).catch(() => {});
}, {once: true});
