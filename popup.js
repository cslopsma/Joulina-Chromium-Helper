const originInput = document.querySelector("#origin");
const pairTokenInput = document.querySelector("#pair-token");
const connect = document.querySelector("#connect");
const status = document.querySelector("#status");

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = kind;
}

chrome.runtime.sendMessage({type: "bridge-status"}).then((result) => {
  if (result?.origin) originInput.value = result.origin;
  if (result?.paired) {
    setStatus(`Gekoppeld · add-on online · plugin v${result.version || chrome.runtime.getManifest().version}`, "ok");
  } else if (result?.origin) {
    setStatus(result.error || "Niet gekoppeld met de Bridge-add-on. Maak een nieuwe koppelcode.", "error");
  }
}).catch(() => {});
chrome.storage.session.get(["joulinaState"], ({joulinaState}) => {
  if (joulinaState?.origin) originInput.value = joulinaState.origin;
  if (joulinaState?.status === "connected") {
    setStatus(joulinaState.message || "Bridge-plugin gekoppeld.", "ok");
  }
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
    if (!pairToken) {
      const pairedOrigin = (await chrome.storage.local.get("haOrigin")).haOrigin;
      if (pairedOrigin !== origin) throw new Error("Plak de koppelcode uit de Bridge-add-on om deze Home Assistant-origin te koppelen.");
    } else {
      setStatus("Koppelcode controleren bij Home Assistant…");
      const result = await chrome.runtime.sendMessage({
        type: "pair-home-assistant",
        origin,
        token: pairToken,
      });
      if (!result?.ok) throw new Error(result?.error || "Koppelen via Home Assistant is mislukt.");
      pairTokenInput.value = "";
    }
    setStatus("Bridge-plugin gekoppeld. Je kunt nu terug naar Tracking.", "ok");
    connect.disabled = false;
  } catch (error) {
    setStatus(error.message || String(error), "error");
    connect.disabled = false;
  }
});
