import {bindJoulinaProductShell, joulinaProductShell} from "/joulina_app_store/core-ui/product-shell.js";

class JoulinaChromiumBridge extends HTMLElement {
  static pairingStorageKey = "joulina_chromium_bridge_pairing";

  constructor() {
    super();
    this.view = "overview";
    this.restorePairing();
  }

  set hass(value) {
    const first = !this._hass;
    this._hass = value;
    this.restorePairing();
    if (first) {
      this.loadConnectionStatus();
      this._statusTimer = setInterval(() => this.loadConnectionStatus(), 10000);
    }
    this.render();
  }

  disconnectedCallback() {
    clearInterval(this._statusTimer);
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
        :host{display:block;width:100%;min-height:100%;color:var(--primary-text-color);background:var(--primary-background-color);font-family:var(--ha-font-family,sans-serif);overflow-x:hidden}
        :host *{box-sizing:border-box}.logs-page{display:grid;gap:18px}.log-list{border-top:1px solid var(--divider-color)}.bridge-log-row{display:grid;grid-template-columns:170px 70px minmax(0,1fr);gap:14px;padding:14px 0;border-bottom:1px solid var(--divider-color);font-size:12px}.bridge-log-row.error{padding-left:12px;box-shadow:inset 3px 0 var(--error-color,#c83d3d)}.bridge-log-row .level{font-weight:800;text-transform:uppercase;color:#087f8c}.bridge-log-row.error .level{color:var(--error-color,#c83d3d)}.bridge-log-row pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;color:var(--secondary-text-color)}.connection-status{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-top:26px;padding:16px 18px;border:1px solid var(--divider-color);border-left:4px solid #087f8c;border-radius:4px;background:var(--card-background-color)}.connection-status > div{display:grid;gap:4px}.connection-status strong{font-size:14px}.connection-status span{color:var(--secondary-text-color);font-size:12px}.connection-indicator{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;font-weight:700;font-size:12px;color:var(--secondary-text-color)}.connection-indicator i{width:8px;height:8px;border-radius:50%;background:var(--secondary-text-color)}.connection-indicator.online{color:var(--success-color,#248257)}.connection-indicator.online i{background:var(--success-color,#248257)}.diagnostics{margin-top:28px;border:1px solid var(--divider-color);border-radius:4px;background:var(--card-background-color)}.diagnostics summary{padding:14px 16px;cursor:pointer;font-weight:700}.diagnostics-log{max-height:260px;overflow:auto;margin:0;padding:0 16px 16px;font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre-wrap;color:var(--secondary-text-color)}.diagnostics-actions{display:flex;justify-content:flex-end;padding:0 16px 16px}.page-head{max-width:820px}.status{display:inline-flex;align-items:center;min-height:24px;padding:4px 9px;border-radius:4px;background:color-mix(in srgb,var(--success-color,#248257) 14%,transparent);color:var(--success-color,#248257);font-size:12px;font-weight:700}h1{margin:8px 0 12px;font-size:38px;line-height:1.15;letter-spacing:0}.page-head>p{max-width:760px;margin:0}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:26px}.button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border:1px solid #087f8c;border-radius:4px;background:#087f8c;color:#fff;text-decoration:none;font-weight:700;letter-spacing:0;cursor:pointer}.button:disabled{opacity:.6;cursor:wait}.secondary{background:var(--card-background-color);color:var(--primary-text-color);border-color:var(--divider-color)}p{color:var(--secondary-text-color);line-height:1.6}.pairing-card{margin-top:28px;padding:24px 28px;background:var(--card-background-color);border:1px solid var(--divider-color);border-left:4px solid #087f8c;border-radius:6px;max-width:100%}.pairing-card h2{margin:0 0 7px;font-size:19px}.pairing-card>p{max-width:760px;margin:0}.pairing-copy{display:grid;grid-template-columns:minmax(0,1fr) 156px;gap:10px;margin-top:20px;min-width:0}.pairing-copy input{display:block;width:100%;min-width:0;height:46px;padding:10px 12px;border:1px solid var(--divider-color);border-radius:4px;background:var(--primary-background-color);color:var(--primary-text-color);font:13px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:0}.pairing-copy .button{width:100%;height:46px}.pairing-meta{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-top:12px;font-size:12px;color:var(--secondary-text-color)}.copy-status{min-width:84px;text-align:right;font-weight:700;color:var(--success-color,#248257)}.error{margin-top:18px;color:var(--error-color,#c83d3d)}@media(max-width:760px){main{padding:32px 24px 56px}h1{font-size:30px}.pairing-card{padding:22px 20px}.pairing-copy{grid-template-columns:1fr}.pairing-copy .button{width:100%}.pairing-meta{align-items:flex-start;flex-direction:column;gap:5px}.copy-status{text-align:left}}@media(max-width:520px){main{padding:24px 16px 48px}.actions{display:grid;grid-template-columns:1fr}.actions .button{width:100%}.page-head h1{font-size:26px}}
      </style>
      ${joulinaProductShell({
        productName: "Chromium Bridge",
        productKind: "Add-on",
        backPath: "/joulina-app-store?view=addons",
        productNavigation: `<button class="${this.view === "overview" ? "active" : ""}" data-bridge-view="overview"><ha-icon icon="mdi:google-chrome"></ha-icon> Overzicht</button><button class="${this.view === "logs" ? "active" : ""}" data-bridge-view="logs"><ha-icon icon="mdi:text-box-search-outline"></ha-icon> Logs</button>`,
        productFooter: "Productpagina · beheerd door Joulina Apps",
        content: this.view === "logs" ? this.renderLogsPage() : `<div class="page-head"><span class="status">Add-on actief in Joulina</span><h1>Joulina Chromium Bridge</h1><p>Download de Chrome/Edge-plugin, laad haar één keer in de browser en koppel haar aan deze Home Assistant-origin.</p></div><section class="connection-status"><div><strong>Browserpluginverbinding</strong><span>${this._connectionStatus?.online ? "Live heartbeat ontvangen van de gekoppelde extension." : this._connectionStatus?.paired ? "Gekoppeld, maar de browserplugin is nu offline." : this._connectionStatus?.loading === false ? "Nog geen gekoppelde browserplugin ontvangen." : "Koppelstatus controleren…"}</span></div><span class="connection-indicator ${this._connectionStatus?.online ? "online" : ""}"><i></i>${this._connectionStatus?.online ? `Gekoppeld · v${this.escape(this._connectionStatus.clients?.[0]?.extension_version || "?")}` : this._connectionStatus?.paired ? "Offline" : "Niet gekoppeld"}</span></section><div class="actions"><button class="button" data-download><ha-icon icon="mdi:download-outline"></ha-icon> Browserplugin downloaden</button><button class="button secondary" data-pair><ha-icon icon="mdi:link-variant"></ha-icon> Koppelcode maken</button></div><div id="pairing">${this._pairing ? this.renderPairing() : this._pairingError ? `<p class="error">${this.escape(this._pairingError)}</p>` : ""}</div>`,
      })}`;
    bindJoulinaProductShell(this);
    this.querySelectorAll("[data-bridge-view]").forEach((button) => button.addEventListener("click", () => {
      this.view = button.dataset.bridgeView;
      this.render();
      if (this.view === "logs") this.loadConnectionStatus();
    }));
    this.querySelector("[data-download]")?.addEventListener("click", () => this.downloadPlugin());
    this.querySelector("[data-pair]")?.addEventListener("click", () => this.createPairing());
    this.querySelector("[data-copy-pairing]")?.addEventListener("click", () => this.copyPairing());
    this.querySelector("[data-copy-diagnostics]")?.addEventListener("click", () => this.copyDiagnostics());
  }

  renderLogsPage() {
    const events = this._connectionStatus?.diagnostics || [];
    return `<section class="logs-page"><div class="page-head"><span class="status">Add-on diagnostiek</span><h1>Bridge-logs</h1><p>Veilige runtimegebeurtenissen van koppelen, heartbeat en foutafhandeling. Tokens en pairing-ID’s zijn niet opgenomen.</p></div><div class="actions"><button class="button secondary" data-copy-diagnostics><ha-icon icon="mdi:content-copy"></ha-icon> Log kopiëren</button></div><div class="log-list">${events.length ? events.map((event) => `<article class="bridge-log-row ${event.level === "error" ? "error" : ""}"><span>${new Date(Number(event.timestamp || 0) * 1000).toLocaleString("nl-NL")}</span><span class="level">${this.escape(event.level || "info")}</span><pre>${this.escape(`${event.event || "event"}\nid=${event.correlation_id || "-"}${event.origin ? `\norigin=${event.origin}` : ""}${event.extension_version ? `\nplugin=v${event.extension_version}` : ""}${event.token_hash_prefix ? `\ntoken=${event.token_hash_prefix}` : ""}${event.error ? `\nfout=${event.error}` : ""}`)}</pre></article>`).join("") : `<p class="diagnostics-log">Nog geen servergebeurtenissen. Maak een koppelcode of koppel de plugin opnieuw.</p>`}</div></section>`;
  }

  formatDiagnostics(events) {
    if (!events.length) return "Nog geen servergebeurtenissen.";
    return events.map((event) => {
      const time = new Date(Number(event.timestamp || 0) * 1000).toLocaleString("nl-NL");
      return `${time} [${event.level || "info"}] ${event.event}\n  id=${event.correlation_id || "-"}${event.origin ? `\n  origin=${event.origin}` : ""}${event.extension_version ? `\n  plugin=v${event.extension_version}` : ""}${event.token_hash_prefix ? `\n  token=${event.token_hash_prefix}` : ""}${event.error ? `\n  fout=${event.error}` : ""}`;
    }).join("\n\n");
  }

  async copyDiagnostics() {
    const text = this.formatDiagnostics(this._connectionStatus?.diagnostics || []);
    const button = this.querySelector("[data-copy-diagnostics]");
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        textarea.remove();
        if (!copied) throw new Error("Kopiëren werd door de browser geweigerd.");
      }
      if (button) {
        button.innerHTML = `<ha-icon icon="mdi:check"></ha-icon> Gekopieerd`;
        setTimeout(() => { if (button.isConnected) button.innerHTML = `<ha-icon icon="mdi:content-copy"></ha-icon> Log kopiëren`; }, 1800);
      }
    } catch (error) {
      if (button) {
        button.innerHTML = `<ha-icon icon="mdi:alert-circle-outline"></ha-icon> Kopiëren mislukt`;
        button.title = error?.message || "Kopiëren is mislukt";
      }
    }
  }

  async loadConnectionStatus() {
    try {
      const response = await this._hass.callWS({
        type: "call_service",
        domain: "joulina_app_store",
        service: "call_runtime_module",
        service_data: {
          owner: "joulina_chromium_bridge",
          module: "bridge",
          operation: "status",
          payload: {},
        },
        return_response: true,
      });
      const status = response?.response || response || {};
      this._connectionStatus = {
        loading: false,
        paired: Boolean(status.paired),
        online: Boolean(status.online),
        clients: status.paired_clients || [],
        diagnostics: status.diagnostics || [],
      };
    } catch (error) {
      this._connectionStatus = {loading: false, paired: false, online: false, error: error?.message};
    }
    this.render();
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
