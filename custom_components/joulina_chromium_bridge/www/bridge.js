class JoulinaChromiumBridge extends HTMLElement {
  set hass(value) {
    this._hass = value;
    this.render();
  }

  render() {
    this.innerHTML = `
      <style>
        :host{display:block;min-height:100%;padding:48px;color:var(--primary-text-color);background:var(--primary-background-color);font-family:var(--ha-font-family,sans-serif)}
        main{max-width:760px;margin:0 auto}h1{font-size:34px;margin:0 0 10px}p{color:var(--secondary-text-color);line-height:1.6}.status{display:inline-flex;padding:5px 10px;border-radius:4px;background:color-mix(in srgb,var(--success-color,#248257) 14%,transparent);color:var(--success-color,#248257);font-size:12px;font-weight:700}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}.button{display:inline-flex;align-items:center;gap:8px;min-height:42px;padding:0 16px;border-radius:4px;border:1px solid #087f8c;background:#087f8c;color:#fff;text-decoration:none;font-weight:700;cursor:pointer}.secondary{background:var(--card-background-color);color:var(--primary-text-color);border-color:var(--divider-color)}code{display:block;padding:12px;margin-top:18px;background:var(--card-background-color);border:1px solid var(--divider-color);border-radius:4px;word-break:break-all}
      </style>
      <main>
        <span class="status">Add-on actief in Joulina</span>
        <h1>Joulina Chromium Bridge</h1>
        <p>Deze add-on is geïnstalleerd boven op Core. Download hieronder de Chrome/Edge-plugin, laad haar één keer in de browser en koppel haar aan deze Home Assistant-origin.</p>
        <div class="actions">
          <button class="button" data-download><ha-icon icon="mdi:download-outline"></ha-icon> Browserplugin downloaden</button>
          <button class="button secondary" data-pair><ha-icon icon="mdi:link-variant"></ha-icon> Koppelcode maken</button>
        </div>
        <div id="pairing"></div>
      </main>`;
    this.querySelector("[data-download]").addEventListener("click", () => this.downloadPlugin());
    this.querySelector("[data-pair]").addEventListener("click", () => this.createPairing());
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

  async createPairing() {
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
    this.querySelector("#pairing").innerHTML = `<p>Gebruik deze code eenmalig in de Bridge-plugin. De koppeling verloopt na ${result.expires_in || 600} seconden.</p><code>${result.token}</code>`;
  }
}

customElements.define("joulina-chromium-bridge", JoulinaChromiumBridge);
