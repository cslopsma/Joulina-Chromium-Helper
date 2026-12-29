setInterval(() => {
  chrome.runtime.sendMessage({
    type: "accounts-page",
    url: location.href,
    readyState: document.readyState,
  }).catch(() => {});
}, 1000);
