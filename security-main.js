(() => {
  let sent = false;
  const send = (vaultKeys) => {
    if (sent) return;
    sent = true;
    window.dispatchEvent(new CustomEvent("joulina-vault-result", {
      detail: typeof vaultKeys === "string" ? vaultKeys : JSON.stringify(vaultKeys),
    }));
  };
  const patch = () => {
    const api = window.mm;
    if (api) {
      if (api.__joulinaPatched) return;
      api.__joulinaPatched = true;
      const originalSet = api.setVaultSharedKeys;
      api.setVaultSharedKeys = function(value, vaultKeys) {
        send(vaultKeys);
        if (typeof originalSet === "function") return originalSet.apply(this, arguments);
      };
      return;
    }
    window.mm = {
      setVaultSharedKeys(_value, vaultKeys) { send(vaultKeys); },
      closeView() {},
      __joulinaPatched: true,
    };
  };
  patch();
  const timer = setInterval(patch, 50);
  setTimeout(() => clearInterval(timer), 120000);
})();
