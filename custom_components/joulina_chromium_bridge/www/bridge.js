class JoulinaChromiumBridge extends HTMLElement {
  static pairingStorageKey = "joulina_chromium_bridge_pairing";

  constructor() {
    super();
    this.restorePairing();
  }

  set hass(value) {
    this._hass = value;
    this.restorePairing();
    this.render();
  }

  restorePairing() {
    if (this._pairing) return;
    try {
      const stored = JSON.parse(sessionStorage.getItem(JoulinaChromiumBridge.pairingStorageKey) || "null");
      if (stored?.token && Number(stored.expiresAt) > Date.now()) {
        this._pairing = {token: String(stored.token), expiresAt: Number(stored.expiresAt)};
      } else {
        sessionStorage.removeItem(JoulinaChromiumBridge.pairingStorageKey);
      }
    } catch {
      sessionStorage.removeItem(JoulinaChromiumBridge.pairingStorageKey);
    }
  }

  render() {
    this.innerHTML = `
      <style>
        :host{display:block;min-height:100%;padding:48px;color:var(--primary-text-color);background:var(--primary-background-color);font-family:var(--ha-font-family,sans-serif)}
        main{max-width:760px;margin:0 auto}h1{font-size:34px;margin:0 0 10px}p{color:var(--secondary-text-color);line-height:1.6}.status{display:inline-flex;padding:5px 10px;border-radius:4px;background:color-mix(in srgb,var(--success-color,#248257) 14%,transparent);color:var(--success-color,#248257);font-size:12px;font-weight:700}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}.button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 16px;border-radius:4px;border:1px solid #087f8c;background:#087f8c;color:#fff;text-decoration:none;font-weight:700;cursor:pointer}.button:disabled{opacity:.6;cursor:wait}.secondary{background:var(--card-background-color);color:var(--primary-text-color);border-color:var(--divider-color)}.pairing-card{margin-top:28px;padding:22px;background:var(--card-background-color);border:1px solid var(--divider-color);border-left:4px solid #087f8c;border-radius:6px}.pairing-card h2{margin:0 0 6px;font-size:18px}.pairing-copy{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;margin-top:18px}.pairing-copy input{width:100%;min-height:44px;padding:10px 12px;border:1px solid var(--divider-color);border-radius:4px;background:var(--primary-background-color);color:var(--primary-text-color);font:13px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}.pairing-meta{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:10px;font-size:12px;color:var(--secondary-text-color)}.copy-status{font-weight:700;color:var(--success-color,#248257)}.error{margin-top:18px;color:var(--error-color,#c83d3d)}@media(max-width:560px){:host{padding:28px 20px}.pairing-copy{grid-template-columns:1fr}.pairing-meta{align-items:flex-start;flex-direction:column}.button{width:100%}}
      </style>
      <main>
        <span class="status">Add-on actief in Joulina</span>
        <h1>Joulina Chromium Bridge</h1>
        <p>Deze add-on is geïnstalleerd boven op Core. Download hieronder de Chrome/Edge-plugin, laad haar één keer in de browser en koppel haar aan deze Home Assistant-origin.</p>
        <div class="actions">
          <button class="button" data-download><ha-icon icon="mdi:download-outline"></ha-icon> Browserplugin downloaden</button>
          <button class="button secondary" data-pair><ha-icon icon="mdi:link-variant"></ha-icon> Koppelcode maken</button>
        </div>
        <div id="pairing">${this._pairing ? this.renderPairing() : this._pairingError ? `<p class="error">${this.escape(this._pairingError)}</p>` : ""}</div>
      </main>`;
    this.querySelector("[data-download]").addEventListener("click", () => this.downloadPlugin());
    this.querySelector("[data-pair]").addEventListener("click", () => this.createPairing());
    this.querySelector("[data-copy-pairing]")?.addEventListener("click", () => this.copyPairing());
  }

  async downloadPlugin() {
    const response = await this._hass.callWS({
      type: "call_service",
      domain: "joulina_app_store",
      service: "download_runtime_asset",
      service_data: {
        owner: "joulina_chromium_bridge",
        asset: "plugin",
      },
      return_response: true,
    });
    const result = response?.response || response;
    const binary = atob(result.data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    const url = URL.createObjectURL(new Blob([bytes], {type: "application/zip"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = result.filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  renderPairing() {
    const expiresIn = Math.max(0, Math.ceil(((this._pairing.expiresAt - Date.now()) / 1000)));
    if (!expiresIn) {
      this._pairing = null;
      sessionStorage.removeItem(JoulinaChromiumBridge.pairingStorageKey);
      return `<p class="error">De koppelcode is verlopen. Maak een nieuwe code om door te gaan.</p>`;
    }
    return `<section class="pairing-card"><h2>Eenmalige koppelcode</h2><p>Plak deze code in de Joulina Chromium Bridge-plugin. Deze pagina houdt de code zichtbaar totdat hij is verlopen.</p><div class="pairing-copy"><input data-pairing-token value="${this.escape(this._pairing.token)}" readonly aria-label="Koppelcode"><button class="button" type="button" data-copy-pairing><ha-icon icon="mdi:content-copy"></ha-icon> Kopiëren</button></div><div class="pairing-meta"><span>Geldig tot ${new Date(this._pairing.expiresAt).toLocaleTimeString("nl-NL")} (${expiresIn} seconden)</span><span class="copy-status">${this.escape(this._pairingCopied ? "Gekopieerd" : "")}</span></div></section>`;
  }

  async createPairing() {
    this._pairingError = "";
    const button = this.querySelector("[data-pair]");
    if (button) button.disabled = true;
    try {
      const response = await this._hass.callWS({
        type: "call_service",
        domain: "joulina_app_store",
        service: "call_runtime_module",
        service_data: {
          owner: "joulina_chromium_bridge",
          module: "bridge",
          operation: "create_pairing",
          payload: {},
        },
        return_response: true,
      });
      const result = response?.response || response;
      if (!result?.token) throw new Error("De Bridge gaf geen koppelcode terug.");
      this._pairing = {
        token: String(result.token),
        expiresAt: Date.now() + Number(result.expires_in || 600) * 1000,
      };
      sessionStorage.setItem(
        JoulinaChromiumBridge.pairingStorageKey,
        JSON.stringify(this._pairing),
      );
      this._pairingCopied = false;
    } catch (error) {
      this._pairingError = error?.message || "Koppelcode maken is mislukt.";
    }
    this.render();
  }

  async copyPairing() {
    const input = this.querySelector("[data-pairing-token]");
    if (!input) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(input.value);
      } else {
        input.focus();
        input.select();
        if (!document.execCommand("copy")) throw new Error("Kopiëren is niet toegestaan door de browser.");
      }
      this._pairingCopied = true;
      this.render();
    } catch (error) {
      this._pairingCopied = false;
      input.focus();
      input.select();
      this._pairingError = error?.message || "Selecteer de code en kopieer hem handmatig.";
      this.render();
    }
  }

  escape(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }
}

customElements.define("joulina-chromium-bridge", JoulinaChromiumBridge);
