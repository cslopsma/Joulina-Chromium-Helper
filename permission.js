const grant = document.querySelector("#grant");
const cancel = document.querySelector("#cancel");
const hosts = document.querySelector("#hosts");
const flowCopy = document.querySelector("#flow-copy");
const statusElement = document.querySelector("#status");
const requestId = new URLSearchParams(location.search).get("request_id") || "";
let pending = null;

function setStatus(message, kind = "") {
  statusElement.textContent = message;
  statusElement.className = `status ${kind}`;
}

async function initialize() {
  const result = await chrome.runtime.sendMessage({type: "pending-flow-permissions", requestId}).catch(() => ({}));
  pending = result?.pending || null;
  if (!pending || pending.requestId !== requestId) {
    setStatus("Deze toestemmingsaanvraag is verlopen of vervangen.", "error");
    grant.disabled = true;
    return;
  }
  flowCopy.textContent = `De flow “${pending.flowId}” vraagt toegang tot de volgende websites:`;
  hosts.replaceChildren(...pending.origins.map((origin) => {
    const item = document.createElement("li");
    item.textContent = origin;
    return item;
  }));
  setStatus("Controleer de hosts en geef daarna toestemming.");
}

grant.addEventListener("click", async () => {
  grant.disabled = true;
  cancel.disabled = true;
  try {
    if (!pending?.origins?.length) throw new Error("Geen geldige toestemmingsaanvraag gevonden.");
    const granted = await chrome.permissions.request({origins: pending.origins});
    if (!granted) throw new Error("Browsertoegang is niet toegestaan.");
    const result = await chrome.runtime.sendMessage({
      type: "resume-pending-flow-permissions",
      requestId,
    });
    if (!result?.ok) throw new Error(result?.error || "De browserflow kon niet worden hervat.");
    setStatus("Toestemming opgeslagen. De browserflow wordt hervat…", "ok");
    setTimeout(() => window.close(), 800);
  } catch (error) {
    setStatus(error.message || String(error), "error");
    grant.disabled = false;
    cancel.disabled = false;
  }
});

cancel.addEventListener("click", async () => {
  await chrome.runtime.sendMessage({type: "clear-pending-flow-permissions", requestId}).catch(() => ({}));
  window.close();
});

initialize();
