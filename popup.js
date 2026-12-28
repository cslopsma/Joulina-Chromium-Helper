const originInput = document.querySelector("#origin");
const tokenInput = document.querySelector("#token");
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
  await chrome.storage.local.set({haOrigin: origin, lastUpdateCheck: 0});
}

connect.addEventListener("click", async () => {
  connect.disabled = true;
  setStatus("Home Assistant-toegang aanvragen…");
  try {
    const parsed = new URL(originInput.value.trim());
    if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("URL moet met http of https beginnen");
    const origin = parsed.origin;
    const token = tokenInput.value.trim();
    if (!token) throw new Error("Vul de eenmalige koppelcode in");
    const granted = await chrome.permissions.request({origins: [`${origin}/*`]});
    if (!granted) throw new Error("Toegang tot Home Assistant is niet toegestaan");
    await registerHomeAssistant(origin);
    const result = await chrome.runtime.sendMessage({
      type: "start",
      request: {
        capability: "browser_bridge",
        version: "1.0",
        origin,
        token,
        callback_path: "/api/joulina_tracking/google_auth_handoff",
        flow: {
          id: "google_auth",
          start_url: "https://accounts.google.com/EmbeddedSetup",
          login_message: "Log in bij Google",
        },
      },
    });
    if (!result?.ok) throw new Error(result?.error || "Koppeling starten mislukt");
    setStatus("Open Google in het nieuwe tabblad en rond de login af.", "ok");
  } catch (error) {
    setStatus(error.message || String(error), "error");
    connect.disabled = false;
  }
});
