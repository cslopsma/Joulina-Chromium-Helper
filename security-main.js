(() => {
  const unlockFlow = new URL(location.href).pathname.startsWith("/encryption/unlock/")
    || new URL(location.href).searchParams.get("flowName") === "EncryptionUnlockAndroid";
  if (!unlockFlow) return;

  let sent = false;
  const notify = (event, detail = {}) => {
    window.dispatchEvent(new CustomEvent("joulina-vault-event", {detail: {event, ...detail}}));
  };
  const send = (vaultKeys) => {
    if (sent) return;
    sent = true;
    notify("vault_keys_captured", {hasValue: Boolean(vaultKeys)});
    window.dispatchEvent(new CustomEvent("joulina-vault-result", {
      detail: typeof vaultKeys === "string" ? vaultKeys : JSON.stringify(vaultKeys),
    }));
  };
  const patch = () => {
    const api = window.mm;
    if (api && !api.__joulinaPatched) {
      api.__joulinaPatched = true;
      const originalSet = api.setVaultSharedKeys;
      const originalClose = api.closeView;
      api.setVaultSharedKeys = function(value, vaultKeys) {
        send(vaultKeys);
        if (typeof originalSet === "function") return originalSet.apply(this, arguments);
      };
      api.closeView = function() {
        if (!sent) notify("vault_closed");
        if (typeof originalClose === "function") return originalClose.apply(this, arguments);
      };
      notify("vault_hook_ready");
      return;
    }
    if (!api) {
      window.mm = {
        setVaultSharedKeys(_value, vaultKeys) { send(vaultKeys); },
        closeView() { if (!sent) notify("vault_closed"); },
        __joulinaPatched: true,
      };
      notify("vault_hook_ready");
    }
  };
  notify("vault_page_loaded", {url: location.href});
  patch();
  setInterval(patch, 50);
})();
