setInterval(() => {
  chrome.runtime.sendMessage({type: "accounts-page", url: location.href}).catch(() => {});
}, 1000);
