const originInput = document.querySelector("#origin");
const pairTokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const status = document.querySelector("#status");

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = kind;
}

chrome.storage.session.get(["joulinaState"], ({ joulinaState }) => {
  if (joulinaState?.status) {
    setStatus(joulinaState.message || "Koppeling actief", joulinaState.status === "completed" ? "ok" : "");
  }
  if (joulinaState?.origin) originInput.value = joulinaState.origin;
});

async function registerHomeAssistant(origin) {
  const id = "joulina-home-assistant";
  await chrome.scripting.unregisterContentScripts({ids: [id]}).catch(() => {});
  await chrome.scripting.registerContentScripts([{
    id,
    matches: [`${origin}/*`],
    js: ["ha-bridge.js"],
    runAt: "document_start",
    persistAcrossSessions: true,
  }]);
}

connect.addEventListener("click", async () => {
  connect.disabled = true;
  setStatus("Home Assistant-toegang aanvragen…");
  try {
    const parsed = new URL(originInput.value.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("URL moet met http of https beginnen");
    const origin = parsed.origin;
    const granted = await chrome.permissions.request({origins: [`${origin}/*`]});
    if (!granted) throw new Error("Toegang tot Home Assistant is niet toegestaan");
    await registerHomeAssistant(origin);
    const pairToken = pairTokenInput.value.trim();
    if (pairToken) {
      const pairResponse = await fetch(`${origin}/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({token: pairToken}),
      });
      if (!pairResponse.ok) throw new Error("Add-on koppelcode is verlopen of ongeldig");
      await chrome.storage.local.set({haOrigin: origin, lastUpdateCheck: 0});
    }
    const pairedOrigin = (await chrome.storage.local.get("haOrigin")).haOrigin;
    if (!pairToken && pairedOrigin !== origin) {
      throw new Error("Koppel eerst de plugin met de code uit de Bridge-add-on");
    }
    setStatus("Bridge-plugin gekoppeld. Start de Google-flow vanuit Tracking.", "ok");
    connect.disabled = false;
  } catch (error) {
    setStatus(error.message || String(error), "error");
    connect.disabled = false;
  }
});
