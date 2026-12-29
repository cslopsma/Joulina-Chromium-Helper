importScripts("uuid.js");

const BROWSER_FLOW_ALARM = "joulina-browser-flow-check";
const PLUGIN_SYNC_PATH = "/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair";
const FLOW_SCHEMA = "joulina.browser-flow/v1";
const MAX_CAPTURE_BYTES = 128 * 1024;
let flowOperationQueue = Promise.resolve();

function enqueueFlowOperation(operation) {
  const pending = flowOperationQueue.then(operation, operation);
  flowOperationQueue = pending.catch(() => {});
  return pending;
}

function boundedCapturedValue(value) {
  const serialized = String(value);
  if (new TextEncoder().encode(serialized).byteLength > MAX_CAPTURE_BYTES) {
    throw new Error("Captured flowwaarde overschrijdt de toegestane grootte");
  }
  return serialized;
}

async function setState(state) {
  await chrome.storage.session.set({joulinaState: state});
}

function safeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return String(value).slice(0, 512);
  }
}

function safeFlowUrl(value) {
  try {
    const parsed = new URL(value);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return "invalid_url";
  }
}

async function diagnostic(event, detail = {}) {
  const correlationId = detail.correlationId || joulinaUuid();
  const {joulinaDiagnostics = []} = await chrome.storage.local.get("joulinaDiagnostics");
  const safe = {
    timestamp: Date.now(),
    event,
    correlationId,
    level: detail.level || "info",
    origin: detail.origin ? safeOrigin(detail.origin) : undefined,
    detail: detail.detail ? String(detail.detail).slice(0, 500) : undefined,
    durationMs: Number.isFinite(detail.durationMs) ? detail.durationMs : undefined,
    error: detail.error ? String(detail.error).slice(0, 1000) : undefined,
    exceptionType: detail.exceptionType ? String(detail.exceptionType).slice(0, 100) : undefined,
    extensionVersion: chrome.runtime.getManifest().version,
  };
  await chrome.storage.local.set({
    joulinaDiagnostics: [...joulinaDiagnostics, safe].slice(-100),
  });
  return correlationId;
}

async function getState() {
  return (await chrome.storage.session.get("joulinaState")).joulinaState || null;
}

async function fingerprint(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function boundedBrowserOperation(operation, fallback, timeoutMs = 3000) {
  let timer;
  try {
    return await Promise.race([
      operation(),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallback), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function hostMatches(host, suffix) {
  const normalized = String(host || "").replace(/^\./, "").toLowerCase();
  const expected = String(suffix || "").replace(/^\./, "").toLowerCase();
  return normalized === expected || normalized.endsWith(`.${expected}`);
}

function validUrlCondition(condition) {
  if (!condition || typeof condition !== "object" || !Array.isArray(condition.all_of) || condition.all_of.length > 8) return false;
  return condition.all_of.every((rule) => {
    if (!rule || !["starts_with", "not_starts_with"].includes(rule.operator)) return false;
    return Array.isArray(rule.values) && rule.values.length > 0 && rule.values.length <= 8
      && rule.values.every((value) => /^https:\/\//.test(String(value || "")));
  });
}

function urlMatchesPrefix(url, prefix) {
  try {
    const candidate = new URL(url);
    const expected = new URL(prefix);
    return candidate.origin === expected.origin && candidate.href.startsWith(expected.href);
  } catch {
    return false;
  }
}

function urlConditionMatches(url, condition) {
  if (!condition) return true;
  return condition.all_of.every((rule) => {
    const matches = rule.values.some((value) => urlMatchesPrefix(url, value));
    return rule.operator === "starts_with" ? matches : !matches;
  });
}

function cookieUrl(cookie) {
  const host = String(cookie.domain || "").replace(/^\./, "");
  return `${cookie.secure ? "https:" : "http:"}//${host}${cookie.path || "/"}`;
}

function normalizeFlow(rawFlow) {
  if (rawFlow?.schema !== FLOW_SCHEMA) throw new Error("Niet-ondersteund browserflow-schema");
  if (rawFlow.capture !== undefined) throw new Error("Browserflow gebruikt verouderde capture; gebruik steps");
  if (!Array.isArray(rawFlow.steps)) throw new Error("Browserflow vereist steps");
  return rawFlow;
}

function validateCookieStep(cookie, usedKeys) {
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(cookie.name || "")) throw new Error("Ongeldige cookienaam");
  if (typeof cookie.clear_existing !== "boolean" || typeof cookie.ignore_existing !== "boolean") {
    throw new Error("Ongeldige cookievlaggen");
  }
  if (!Number.isInteger(cookie.operation_timeout_ms) || cookie.operation_timeout_ms < 500 || cookie.operation_timeout_ms > 10000) {
    throw new Error("Ongeldige cookieoperationtimeout");
  }
  if (cookie.ready_condition && !validUrlCondition(cookie.ready_condition)) throw new Error("Ongeldige cookie-ready-conditie");
  if (!/^[A-Za-z0-9_]{1,64}$/.test(cookie.capture_as || "") || ["action", "token", ...usedKeys].includes(cookie.capture_as)) {
    throw new Error("Ongeldige of dubbele cookiecapturenaam");
  }
  if (!Array.isArray(cookie.domains) || !cookie.domains.length || cookie.domains.length > 8) throw new Error("Cookiestap vereist domeinen");
  if (!cookie.domains.every((suffix) => /^[a-z0-9.-]+$/i.test(String(suffix)))) throw new Error("Ongeldig cookiedomein");
  if (!Array.isArray(cookie.urls) || !cookie.urls.length || cookie.urls.length > 8) throw new Error("Cookiestap vereist URL's");
  cookie.urls.forEach((value) => {
    const url = new URL(value);
    if (url.protocol !== "https:" || !cookie.domains.some((suffix) => hostMatches(url.hostname, suffix))) {
      throw new Error("Cookie-URL valt buiten toegestane domeinen");
    }
  });
  usedKeys.push(cookie.capture_as);
}

function validateNavigateStep(step) {
  const hasUrl = typeof step.url === "string";
  const hasUrlFrom = typeof step.url_from === "string";
  if (hasUrl === hasUrlFrom) throw new Error("Navigatiestap vereist precies een URL-bron");
  if (hasUrl && !/^https:\/\//.test(step.url)) throw new Error("Navigatie-URL vereist HTTPS");
  if (hasUrlFrom && !/^(prepared|captures)\.[A-Za-z0-9_]{1,64}$/.test(step.url_from)) throw new Error("Ongeldige navigatiewaardereferentie");
  if (!Array.isArray(step.allowed_url_prefixes) || !step.allowed_url_prefixes.length || step.allowed_url_prefixes.length > 8
      || !step.allowed_url_prefixes.every((value) => /^https:\/\//.test(String(value || "")))) {
    throw new Error("Navigatiestap vereist HTTPS-prefixen");
  }
}

function validateCaptureStep(capture, usedKeys) {
  if (!/^https:\/\//.test(capture.url_prefix || "")) throw new Error("Capture vereist een HTTPS-prefix");
  if (!Number.isInteger(capture.wait_timeout_ms) || capture.wait_timeout_ms < 1000 || capture.wait_timeout_ms > 30000) throw new Error("Ongeldige capturetimeout");
  if (capture.type === "window_method") {
    if (capture.object_path?.length > 160 || !/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(capture.object_path || "")) throw new Error("Ongeldig capture-objectpad");
    if (!/^[A-Za-z_$][\w$]*$/.test(capture.method || "")) throw new Error("Ongeldige capturemethode");
    if (!Number.isInteger(capture.argument_index) || capture.argument_index < 0 || capture.argument_index > 8) throw new Error("Ongeldige captureargumentindex");
    if (capture.serialize !== undefined && capture.serialize !== "json") throw new Error("Ongeldige captureserialisatie");
  } else if (capture.type === "dom") {
    if (typeof capture.selector !== "string" || !capture.selector || capture.selector.length > 256) throw new Error("Ongeldige captureselector");
    if (!["value", "text", "attribute"].includes(capture.read)) throw new Error("Ongeldige DOM-capturebron");
    if (capture.read === "attribute" && (!/^[A-Za-z_:][A-Za-z0-9_.:-]*$/.test(capture.attribute || "") || capture.attribute.length > 128)) {
      throw new Error("Ongeldig capture-attribuut");
    }
  } else {
    throw new Error("Niet-ondersteunde browsercapture");
  }
  if (!/^[A-Za-z0-9_]{1,64}$/.test(capture.capture_as || "") || ["action", "token", ...usedKeys].includes(capture.capture_as)) {
    throw new Error("Ongeldige of dubbele capturenaam");
  }
  usedKeys.push(capture.capture_as);
}

function validateFormStep(form) {
  if (!/^https:\/\//.test(form.url_prefix || "")) throw new Error("Formulierstap vereist een HTTPS-prefix");
  if (!Number.isInteger(form.wait_timeout_ms) || form.wait_timeout_ms < 1000 || form.wait_timeout_ms > 30000) {
    throw new Error("Ongeldige formuliertimeout");
  }
  if (!Array.isArray(form.fields) || !form.fields.length || form.fields.length > 16) throw new Error("Ongeldige formuliervelden");
  for (const field of form.fields) {
    if (typeof field?.selector !== "string" || !field.selector || field.selector.length > 256) throw new Error("Ongeldige formulierveldselector");
    const hasValue = Object.hasOwn(field, "value");
    const hasValueFrom = typeof field.value_from === "string";
    if (hasValue === hasValueFrom || (hasValue && (typeof field.value !== "string" || field.value.length > 4096))) {
      throw new Error("Formulierveld vereist precies een geldige waarde");
    }
    if (hasValueFrom && !/^(prepared|captures)\.[A-Za-z0-9_]{1,64}$/.test(field.value_from)) {
      throw new Error("Ongeldige formulierwaardereferentie");
    }
  }
  if (form.submit_selector !== undefined && (typeof form.submit_selector !== "string" || !form.submit_selector || form.submit_selector.length > 256)) {
    throw new Error("Ongeldige formulieractie-selector");
  }
}

function validateClickStep(step) {
  if (!/^https:\/\//.test(step.url_prefix || "")) throw new Error("Klikstap vereist een HTTPS-prefix");
  if (typeof step.selector !== "string" || !step.selector || step.selector.length > 256) throw new Error("Ongeldige klikselector");
  if (!Number.isInteger(step.wait_timeout_ms) || step.wait_timeout_ms < 1000 || step.wait_timeout_ms > 30000) {
    throw new Error("Ongeldige kliktimeout");
  }
}

function validateFlow(rawFlow, origin) {
  const flow = normalizeFlow(rawFlow);
  if (!flow.id || !/^[a-z0-9_-]{1,64}$/i.test(flow.id)) throw new Error("Ongeldig browserverloop-id");
  const startUrl = new URL(flow.start_url);
  if (startUrl.protocol !== "https:") throw new Error("Browserflow vereist HTTPS");
  if (flow.cookie_policy !== undefined || flow.continue_on_cookie !== undefined) {
    throw new Error("Cookiebeleid hoort als cookie-stap in steps");
  }
  if (!Array.isArray(flow.steps) || flow.steps.length > 16) throw new Error("Ongeldige browserflowstappen");
  const usedKeys = [];
  for (const step of flow.steps) {
    if (step?.kind === "cookie") validateCookieStep(step, usedKeys);
    else if (step?.kind === "navigate") validateNavigateStep(step);
    else if (step?.kind === "capture") validateCaptureStep(step, usedKeys);
    else if (step?.kind === "form") validateFormStep(step);
    else if (step?.kind === "click") validateClickStep(step);
    else throw new Error("Ongeldig browserflowstaptype");
  }
  if (!/^[A-Za-z0-9_]{1,64}$/.test(flow.completion?.callback_action || "complete")) throw new Error("Ongeldige completionactie");
  const returnUrl = new URL(flow.completion?.return_path || "/joulina", origin);
  if (returnUrl.origin !== origin) throw new Error("Ongeldig lokaal terugkeerpad");
  return flow;
}

async function getMatchingCookies(policy) {
  const found = [];
  for (const url of policy.urls || []) {
    const cookies = await boundedBrowserOperation(
      () => chrome.cookies.getAll({url, name: policy.name}),
      [],
      policy.operation_timeout_ms,
    );
    if (Array.isArray(cookies)) found.push(...cookies);
  }
  const deduplicated = new Map();
  for (const cookie of found) {
    if (!cookie?.value || !policy.domains.some((suffix) => hostMatches(cookie.domain, suffix))) continue;
    deduplicated.set(`${cookie.domain}|${cookie.path}|${cookie.storeId}|${cookie.value}`, cookie);
  }
  return [...deduplicated.values()];
}

async function prepareCookiePolicy(policy) {
  const cookies = await getMatchingCookies(policy);
  const baselines = [];
  let removed = 0;
  for (const cookie of cookies) {
    const valueFingerprint = await fingerprint(cookie.value);
    if (!policy.clear_existing) {
      baselines.push(valueFingerprint);
      continue;
    }
    const details = await boundedBrowserOperation(
      () => chrome.cookies.remove({
        url: cookieUrl(cookie),
        name: cookie.name,
        storeId: cookie.storeId,
      }).catch(() => null),
      null,
      policy.operation_timeout_ms,
    );
    if (details) removed += 1;
    else baselines.push(valueFingerprint);
  }
  return {baselines: [...new Set(baselines)], removed};
}

async function postHandoff(origin, callbackPath, payload) {
  const endpoint = `${origin}${callbackPath}`;
  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  const correlationId = joulinaUuid();
  await diagnostic("handoff_transport_started", {correlationId, origin, detail: endpoint});
  try {
    await waitForTabOrigin(target.id, origin, correlationId);
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (url, body) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(url, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(body),
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json().catch(() => ({}));
          return {ok: response.ok, status: response.status, data, url, transport: "fetch"};
        } catch (fetchError) {
          return await new Promise((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", url, true);
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.timeout = 10000;
            xhr.onload = () => {
              let data = {};
              try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
              resolve({
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                data,
                url,
                transport: "xhr",
              });
            };
            xhr.onerror = () => resolve({
              ok: false,
              status: "network",
              data: {error: "xhr_failed", message: `XHR onerror after fetch ${fetchError.name}: ${fetchError.message}`},
              url,
              transport: "xhr",
            });
            xhr.ontimeout = () => resolve({
              ok: false,
              status: "timeout",
              data: {error: "xhr_timeout", message: "XHR timeout after 10000ms"},
              url,
              transport: "xhr",
            });
            xhr.send(JSON.stringify(body));
          });
        } finally {
          clearTimeout(timer);
        }
      },
      args: [endpoint, payload],
    });
    if (!result?.result?.ok) {
      const detail = result?.result?.data || {};
      await diagnostic("handoff_transport_http_error", {
        correlationId,
        origin,
        level: "error",
        error: detail.message || detail.error || `HTTP ${result?.result?.status || "network"}`,
        detail: `${result?.result?.transport || "fetch"} ${result?.result?.status || "network"} ${result?.result?.url || endpoint}`,
      });
      throw new Error(detail.message || detail.error || `Home Assistant HTTP ${result?.result?.status || "network"}`);
    }
      await diagnostic("handoff_transport_accepted", {
      correlationId,
      origin,
      detail: `${result.result.transport || "fetch"} ${result.result.status}`,
    });
    return result.result.data;
  } catch (error) {
    await diagnostic("handoff_transport_failed", {
      correlationId,
      origin,
      level: "error",
      error: error.message || String(error),
      detail: endpoint,
    });
    throw error;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
}

function validateSessionRequest(request) {
  if (!request || request.capability !== "browser_bridge" || request.version !== "1.3") {
    throw new Error("Ongeldig browserverzoek; versie 1.3 vereist");
  }
  const origin = new URL(request.origin).origin;
  if (!["http:", "https:"].includes(new URL(origin).protocol)) throw new Error("Ongeldige Home Assistant-origin");
  if (!String(request.callback_path || "").startsWith("/api/")) throw new Error("Ongeldig callback-pad");
  if (!request.token) throw new Error("Ontbrekende eenmalige code");
  return {...request, origin, flow: validateFlow(request.flow, origin)};
}

function flowPermissionOrigins(flow) {
  const values = [flow.start_url];
  for (const step of flow.steps || []) {
    if (step.url_prefix) values.push(step.url_prefix);
    if (step.url) values.push(step.url);
    if (step.allowed_url_prefixes) values.push(...step.allowed_url_prefixes);
    if (step.urls) values.push(...step.urls);
    for (const rule of step.ready_condition?.all_of || []) values.push(...rule.values);
  }
  return [...new Set(values.map((value) => `${new URL(value).origin}/*`))];
}

function startPairing(request, homeAssistantTabId = null) {
  return enqueueFlowOperation(() => startPairingNow(request, homeAssistantTabId));
}

async function startPairingNow(request, homeAssistantTabId = null) {
  const activeState = await getState();
  if (["preparing", "waiting_step", "completing"].includes(activeState?.status)) {
    const activeTab = Number.isInteger(activeState.embeddedTabId)
      ? await chrome.tabs.get(activeState.embeddedTabId).catch(() => null)
      : null;
    if (activeState.status === "preparing" || activeTab) {
      throw new Error("Er is al een actieve browserflow");
    }
    await chrome.alarms.clear(BROWSER_FLOW_ALARM);
    await setState({status: "stale", message: "Vorige browserflow-tab is gesloten"});
  }
  const startNonce = joulinaUuid();
  const sessionRequest = validateSessionRequest(request);
  const {origin, callback_path: callbackPath, token, flow} = sessionRequest;
  const requiredOrigins = flowPermissionOrigins(flow);
  const missingOrigins = [];
  for (const requiredOrigin of requiredOrigins) {
    if (!await chrome.permissions.contains({origins: [requiredOrigin]})) missingOrigins.push(requiredOrigin);
  }
  if (missingOrigins.length) {
    const requestId = joulinaUuid();
    await chrome.storage.session.set({pendingFlowPermissions: {
      requestId,
      flowId: flow.id,
      origins: missingOrigins,
      request: sessionRequest,
      homeAssistantTabId,
      requestedAt: Date.now(),
      expiresAt: Date.now() + 15 * 60 * 1000,
    }});
    const permissionUrl = new URL(chrome.runtime.getURL("permission.html"));
    permissionUrl.searchParams.set("request_id", requestId);
    await chrome.tabs.create({url: permissionUrl.href, active: true});
    await diagnostic("browser_flow_permission_required", {origin, detail: `flow=${flow.id} origins=${missingOrigins.length} page_opened=true`});
    return {
      ok: false,
      permissionRequired: true,
      requiredOrigins: missingOrigins,
      error: "De Chromium Bridge heeft een toestemmingstab geopend. Geef de weergegeven browsertoegang toe; de flow hervat daarna automatisch.",
    };
  }
  await chrome.storage.session.remove("pendingFlowPermissions");
  await setState({origin, callbackPath, token, flow, status: "preparing", captureNonce: startNonce});
  let createdTabId = null;
  try {
    const prepared = await postHandoff(origin, callbackPath, {action: "prepare", token});
    const cookieStates = {};
    let removedCookies = 0;
    for (const [index, step] of flow.steps.entries()) {
      if (step.kind !== "cookie") continue;
      cookieStates[index] = await prepareCookiePolicy(step);
      removedCookies += cookieStates[index].removed;
    }
    const tab = await chrome.tabs.create({url: flow.start_url});
    createdTabId = tab.id;
    await setState({
      origin,
      callbackPath,
      token,
      flow,
      prepared,
      captures: {},
      status: "waiting_step",
      stepIndex: 0,
      message: flow.login_message || "Rond de browserverbinding af",
      embeddedTabId: tab.id,
      homeAssistantTabId,
      cookieStates,
      captureNonce: startNonce,
    });
    await chrome.alarms.clear(BROWSER_FLOW_ALARM);
    await chrome.alarms.create(BROWSER_FLOW_ALARM, {periodInMinutes: 0.5});
    await diagnostic("browser_flow_started", {
      origin,
      detail: `flow=${flow.id} tab=${tab.id} steps=${flow.steps.length} removedCookies=${removedCookies}`,
    });
    return {ok: true};
  } catch (error) {
    const state = await getState();
    if (state?.captureNonce === startNonce && ["preparing", "waiting_step"].includes(state.status)) {
      await chrome.alarms.clear(BROWSER_FLOW_ALARM);
      if (createdTabId !== null) await chrome.tabs.remove(createdTabId).catch(() => {});
      await setState({status: "error", message: error.message, captureNonce: startNonce});
    }
    throw error;
  }
}

function stepUrlMatches(url, step) {
  return !step.url_prefix || urlMatchesPrefix(url, step.url_prefix);
}

function resolveFlowValue(state, reference, label) {
  const [scope, key] = String(reference || "").split(".");
  const value = scope === "prepared" ? state.prepared?.[key] : state.captures?.[key];
  if (value === undefined || value === null) throw new Error(`${label} ontbreekt: ${reference}`);
  return value;
}

async function runCookieStep(tabId, state, step) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!urlConditionMatches(String(tab?.url || ""), step.ready_condition)) return false;
  const cookies = await getMatchingCookies(step);
  const baselines = new Set(state.cookieStates?.[state.stepIndex]?.baselines || []);
  let cookie = null;
  for (const candidate of cookies) {
    const valueFingerprint = await fingerprint(candidate.value);
    if (!step.ignore_existing || !baselines.has(valueFingerprint)) {
      cookie = candidate;
      break;
    }
  }
  if (!cookie?.value) return false;
  await diagnostic("browser_flow_cookie_captured", {
    origin: state.origin,
    detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`,
  });
  await advanceFlowStep(tabId, state, {[step.capture_as]: boundedCapturedValue(cookie.value)});
  return true;
}

async function runNavigateStep(tabId, state, step) {
  const rawUrl = step.url || resolveFlowValue(state, step.url_from, "Navigatie-URL");
  const url = new URL(String(rawUrl)).href;
  if (!step.allowed_url_prefixes.some((prefix) => urlMatchesPrefix(url, prefix))) {
    throw new Error("Navigatie-URL valt buiten gedeclareerde prefixes");
  }
  await chrome.tabs.update(tabId, {url});
  await diagnostic("browser_flow_navigation_started", {
    origin: state.origin,
    detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`,
  });
  await advanceFlowStep(tabId, state);
  return true;
}

async function advanceFlowStep(tabId, state, captured = {}) {
  const latest = await getState();
  if (!latest || latest.status !== "waiting_step" || latest.captureNonce !== state.captureNonce || latest.stepIndex !== state.stepIndex) return;
  const nextState = {
    ...latest,
    captures: {...latest.captures, ...captured},
    stepIndex: state.stepIndex + 1,
  };
  await setState(nextState);
  if (nextState.stepIndex >= nextState.flow.steps.length) {
    await completeFlowWithDiagnostics(tabId);
    return;
  }
  await runFlowStep(tabId, nextState);
}

function formValues(state, step) {
  return step.fields.map((field) => ({
    selector: field.selector,
    value: String(field.value_from ? resolveFlowValue(state, field.value_from, "Formulierwaarde") : field.value),
  }));
}

async function runDomCaptureStep(tabId, state, capture) {
  await diagnostic("browser_flow_dom_capture_started", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  const captureRun = await chrome.scripting.executeScript({
    target: {tabId},
    world: "MAIN",
    func: async (spec) => {
      const deadline = Date.now() + spec.wait_timeout_ms;
      while (Date.now() < deadline) {
        const element = document.querySelector(spec.selector);
        if (element) {
          if (spec.read === "value") return element.value === undefined ? null : String(element.value);
          if (spec.read === "text") return String(element.textContent ?? "");
          return element.getAttribute(spec.attribute);
        }
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      return null;
    },
    args: [capture],
  }).catch(async (error) => {
    await diagnostic("browser_flow_dom_capture_failed", {origin: state.origin, level: "warn", error: error.message});
    return [];
  });
  const value = captureRun?.[0]?.result;
  if (value === undefined || value === null) return false;
  await advanceFlowStep(tabId, state, {[capture.capture_as]: boundedCapturedValue(value)});
  return true;
}

async function runCaptureStep(tabId, state, capture) {
  if (capture.type === "dom") return runDomCaptureStep(tabId, state, capture);
  await diagnostic("browser_flow_capture_injected", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  const captureRun = await chrome.scripting.executeScript({
    target: {tabId},
    world: "MAIN",
    func: async (flowId, flowNonce, spec) => {
      const registryName = `joulina-browser-capture-${flowNonce}`;
      const registry = window[registryName] ||= {resolvers: [], patched: false};
      const resolveCapture = (value) => {
        const resolvers = registry.resolvers.splice(0);
        for (const resolve of resolvers) resolve(value);
      };
      const patch = () => {
        let object = window;
        for (const part of spec.object_path.split(".")) object = object?.[part];
        if (!object || typeof object[spec.method] === "undefined" || registry.patched) return false;
        const original = object[spec.method];
        object[spec.method] = function(...args) {
          resolveCapture(args[spec.argument_index]);
          if (typeof original === "function") return original.apply(this, args);
        };
        object[spec.method].__joulinaPatched = true;
        registry.patched = true;
        return true;
      };
      if (!patch() && !registry.patched && spec.create_missing_object) {
        const parts = spec.object_path.split(".");
        let object = window;
        for (const part of parts) object = object[part] ||= {};
        object[spec.method] = (...args) => resolveCapture(args[spec.argument_index]);
        object[spec.method].__joulinaPatched = true;
        registry.patched = true;
      }
      if (!registry.interval) registry.interval = window.setInterval(patch, 50);
      return await new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          resolve(value);
        };
        registry.resolvers.push(finish);
        window.setTimeout(() => finish(null), spec.wait_timeout_ms);
      });
    },
    args: [state.flow.id, `${state.captureNonce}-${state.stepIndex}`, capture],
  }).catch(async (error) => {
    await diagnostic("browser_flow_capture_injection_failed", {origin: state.origin, level: "warn", error: error.message});
    return [];
  });
  const value = captureRun?.[0]?.result;
  if (value === undefined || value === null) return false;
  let serialized = value;
  if (capture.serialize === "json" && typeof serialized !== "string") serialized = JSON.stringify(serialized);
  await diagnostic("browser_flow_capture_received", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  await advanceFlowStep(tabId, state, {[capture.capture_as]: boundedCapturedValue(serialized)});
  return true;
}

async function runFormStep(tabId, state, form) {
  const fields = formValues(state, form);
  await diagnostic("browser_flow_form_started", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  const formRun = await chrome.scripting.executeScript({
    target: {tabId},
    world: "MAIN",
    func: async (spec, values) => {
      const deadline = Date.now() + spec.wait_timeout_ms;
      const controls = [];
      while (Date.now() < deadline) {
        controls.length = 0;
        for (const field of values) controls.push(document.querySelector(field.selector));
        if (controls.every(Boolean) && (!spec.submit_selector || document.querySelector(spec.submit_selector))) break;
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      if (!controls.length || controls.some((control) => !control)
          || (spec.submit_selector && !document.querySelector(spec.submit_selector))) return false;
      values.forEach((field, index) => {
        const control = controls[index];
        const prototype = control instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : control instanceof HTMLSelectElement
            ? HTMLSelectElement.prototype
            : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (setter) setter.call(control, field.value);
        else control.value = field.value;
        control.dispatchEvent(new Event("input", {bubbles: true}));
        control.dispatchEvent(new Event("change", {bubbles: true}));
      });
      if (spec.submit_selector) document.querySelector(spec.submit_selector).click();
      return true;
    },
    args: [form, fields],
  }).catch(async (error) => {
    await diagnostic("browser_flow_form_failed", {origin: state.origin, level: "warn", error: error.message});
    return [];
  });
  if (!formRun?.[0]?.result) return false;
  await diagnostic("browser_flow_form_completed", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  await advanceFlowStep(tabId, state);
  return true;
}

async function runClickStep(tabId, state, step) {
  await diagnostic("browser_flow_click_started", {origin: state.origin, detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId}`});
  const clickRun = await chrome.scripting.executeScript({
    target: {tabId},
    world: "MAIN",
    func: async (spec) => {
      const deadline = Date.now() + spec.wait_timeout_ms;
      while (Date.now() < deadline) {
        const control = document.querySelector(spec.selector);
        if (control) {
          control.click();
          return true;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      return false;
    },
    args: [step],
  }).catch(async (error) => {
    await diagnostic("browser_flow_click_failed", {origin: state.origin, level: "warn", error: error.message});
    return [];
  });
  if (!clickRun?.[0]?.result) return false;
  await advanceFlowStep(tabId, state);
  return true;
}

async function runFlowStep(tabId, state) {
  if (state.status !== "waiting_step") return;
  const step = state.flow.steps[state.stepIndex];
  if (!step) {
    await completeFlowWithDiagnostics(tabId);
    return;
  }
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  if (!stepUrlMatches(tab.url, step)) return;
  const runningStep = `${state.captureNonce}:${state.stepIndex}`;
  if (state.runningStep === runningStep) return;
  await setState({...state, runningStep});
  let succeeded = false;
  if (step.kind === "cookie") succeeded = await runCookieStep(tabId, state, step);
  else if (step.kind === "navigate") succeeded = await runNavigateStep(tabId, state, step);
  else if (step.kind === "capture") succeeded = await runCaptureStep(tabId, state, step);
  else if (step.kind === "form") succeeded = await runFormStep(tabId, state, step);
  else if (step.kind === "click") succeeded = await runClickStep(tabId, state, step);
  if (!succeeded) {
    const latest = await getState();
    if (latest?.runningStep === runningStep && latest.stepIndex === state.stepIndex) {
      await setState({...latest, runningStep: null});
    }
  }
}

async function completeFlowWithDiagnostics(tabId) {
  try {
    await completeFlow(tabId);
  } catch (error) {
    const state = await getState();
    await diagnostic("browser_flow_completion_failed", {origin: state?.origin, level: "error", error: error.message});
    throw error;
  }
}

async function completeFlow(tabId) {
  const state = await getState();
  if (!state || state.embeddedTabId !== tabId || state.status !== "waiting_step") return;
  await setState({...state, status: "completing"});
  await diagnostic("browser_flow_completion_started", {origin: state.origin, detail: `flow=${state.flow.id} tab=${tabId}`});
  const completion = state.flow.completion || {};
  const payload = {action: completion.callback_action || "complete", token: state.token, ...state.captures};
  const result = await postHandoff(state.origin, state.callbackPath, payload);
  await diagnostic("browser_flow_completion_accepted", {origin: state.origin, detail: `flow=${state.flow.id} tab=${tabId}`});
  await chrome.alarms.clear(BROWSER_FLOW_ALARM);
  await chrome.tabs.remove(tabId).catch(() => {});
  await setState({status: "completed", message: "Browserflow voltooid", account: result.account});
  const returnUrl = new URL(completion.return_path || "/joulina", state.origin).href;
  const originalTab = Number.isInteger(state.homeAssistantTabId)
    ? await chrome.tabs.get(state.homeAssistantTabId).catch(() => null)
    : null;
  if (originalTab?.id && new URL(originalTab.url || state.origin).origin === state.origin) {
    await chrome.tabs.update(originalTab.id, {url: returnUrl, active: true});
    await diagnostic("browser_flow_returned_to_tab", {origin: state.origin, detail: `flow=${state.flow.id} tab=${originalTab.id}`});
    return;
  }
  await chrome.tabs.create({url: returnUrl, active: true});
  await diagnostic("browser_flow_returned_new_tab", {origin: state.origin, detail: `flow=${state.flow.id}`});
}

async function installFlowObserver(tabId, state) {
  if (!state || state.embeddedTabId !== tabId) return;
  await chrome.scripting.executeScript({
    target: {tabId},
    world: "ISOLATED",
    func: () => {
      if (window.__joulinaFlowObserver) return;
      window.__joulinaFlowObserver = true;
      const report = () => chrome.runtime.sendMessage({type: "browser-flow-observed"}).catch(() => {});
      report();
      window.setInterval(report, 1000);
    },
  }).catch(async (error) => {
    await diagnostic("browser_flow_observer_injection_failed", {
      origin: state.origin,
      level: "warn",
      error: error.message,
    });
  });
}

function checkActiveFlow(tabId) {
  return enqueueFlowOperation(() => checkActiveFlowNow(tabId));
}

async function checkActiveFlowNow(tabId) {
  const state = await getState();
  if (!state || state.embeddedTabId !== tabId) return;
  if (state.status === "waiting_step") await runFlowStep(tabId, state);
  await installFlowObserver(tabId, state);
}

function failActiveFlow(tabId, error, event = "browser_flow_failed") {
  return enqueueFlowOperation(async () => {
    const state = await getState();
    if (!state || state.embeddedTabId !== tabId || !["waiting_step", "completing"].includes(state.status)) return;
    await chrome.alarms.clear(BROWSER_FLOW_ALARM);
    const message = error.message || String(error);
    await setState({...state, status: "error", message, runningStep: null});
    await diagnostic(event, {origin: state.origin, level: "error", error: message});
  });
}

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== BROWSER_FLOW_ALARM) return;
  enqueueFlowOperation(async () => {
    const state = await getState();
    if (!state || state.status !== "waiting_step" || !Number.isInteger(state.embeddedTabId)) {
      await chrome.alarms.clear(BROWSER_FLOW_ALARM);
      return;
    }
    await diagnostic("browser_flow_poll", {detail: `flow=${state.flow.id} tab=${state.embeddedTabId}`});
    await checkActiveFlowNow(state.embeddedTabId);
  }).catch(async (error) => {
    const state = await getState();
    if (state?.embeddedTabId) await failActiveFlow(state.embeddedTabId, error, "browser_flow_poll_failed");
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.url) {
    getState().then((state) => {
      if (state?.embeddedTabId !== tabId || state.status !== "waiting_step") return;
      return diagnostic("browser_flow_url_observed", {
        origin: state.origin,
        detail: `flow=${state.flow.id} step=${state.stepIndex} tab=${tabId} url=${safeFlowUrl(changeInfo.url)}`,
      });
    }).catch(() => {});
  }
  if (!["loading", "complete"].includes(changeInfo.status)) return;
  checkActiveFlow(tabId).catch((error) => failActiveFlow(tabId, error));
});

chrome.cookies.onChanged.addListener((change) => {
  enqueueFlowOperation(async () => {
    const state = await getState();
    const step = state?.flow?.steps?.[state.stepIndex];
    if (state?.status !== "waiting_step" || step?.kind !== "cookie" || change.cookie.name !== step.name) return;
    const valueFingerprint = change.cookie.value ? await fingerprint(change.cookie.value) : "";
    const tab = await chrome.tabs.get(state.embeddedTabId).catch(() => null);
    await diagnostic("browser_flow_cookie_observed", {
      origin: state.origin,
      detail: `flow=${state.flow.id} step=${state.stepIndex} name=${change.cookie.name} domain=${change.cookie.domain} removed=${change.removed ? 1 : 0} cause=${change.cause} fingerprint=${valueFingerprint.slice(0, 12) || "-"} url=${safeFlowUrl(tab?.url)}`,
    });
    if (change.removed || !change.cookie.value || !Number.isInteger(state.embeddedTabId)) return;
    if (!step.domains.some((suffix) => hostMatches(change.cookie.domain, suffix))) return;
    if (!urlConditionMatches(String(tab?.url || ""), step.ready_condition)) return;
    const baselines = new Set(state.cookieStates?.[state.stepIndex]?.baselines || []);
    if (step.ignore_existing && baselines.has(valueFingerprint)) return;
    await advanceFlowStep(state.embeddedTabId, state, {
      [step.capture_as]: boundedCapturedValue(change.cookie.value),
    });
  }).catch(async (error) => {
    const state = await getState();
    if (state?.embeddedTabId) await failActiveFlow(state.embeddedTabId, error);
  });
});

async function waitForTabOrigin(tabId, origin, correlationId) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    await diagnostic("pairing_transport_tab_status", {
      correlationId,
      origin,
      detail: `status=${tab?.status || "missing"} url=${tab?.url || ""}`,
    });
    if (tab?.status === "complete" && tab.url) {
      try {
        if (new URL(tab.url).origin === origin) return tab;
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Home Assistant-tab werd niet tijdig geladen (${origin})`);
}

async function postPairing(origin, payload) {
  const endpoint = `${origin}/api/joulina_app_store/runtime/joulina_chromium_bridge/bridge/pair`;
  const correlationId = payload.correlation_id || joulinaUuid();
  if (payload.token) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(payload.token).trim()));
    const tokenHashPrefix = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 12);
    payload = {...payload, token: String(payload.token).trim(), token_hash_prefix: tokenHashPrefix};
    await diagnostic("pairing_token_fingerprint", {correlationId, origin, detail: tokenHashPrefix});
  }
  payload = {...payload, correlation_id: correlationId};
  await diagnostic(payload.action === "heartbeat" ? "heartbeat_request" : "pairing_request", {correlationId, origin});

  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  await diagnostic(existing ? "pairing_transport_existing_tab" : "pairing_transport_tab_created", {
    correlationId,
    origin,
    detail: target?.id ? `tab=${target.id}` : "",
  });
  try {
    const readyTab = await waitForTabOrigin(target.id, origin, correlationId);
    await diagnostic("pairing_transport_tab_ready", {
      correlationId,
      origin,
      detail: `url=${readyTab.url}`,
    });
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (pairingEndpoint, pairingPayload) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        try {
          const response = await fetch(pairingEndpoint, {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(pairingPayload),
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json().catch(() => ({}));
          return {ok: response.ok, status: response.status, data, url: pairingEndpoint};
        } catch (fetchError) {
          const xhrResult = await new Promise((resolve) => {
            const xhr = new XMLHttpRequest();
            xhr.open("POST", pairingEndpoint, true);
            xhr.setRequestHeader("Content-Type", "application/json");
            xhr.timeout = 10000;
            xhr.onload = () => {
              let data = {};
              try { data = JSON.parse(xhr.responseText || "{}"); } catch {}
              resolve({
                ok: xhr.status >= 200 && xhr.status < 300,
                status: xhr.status,
                data,
                url: pairingEndpoint,
                transport: "xhr",
              });
            };
            xhr.onerror = () => resolve({
              ok: false,
              status: "network",
              data: {error: "xhr_failed", message: `XHR onerror after fetch ${fetchError.name}: ${fetchError.message}`},
              url: pairingEndpoint,
              transport: "xhr",
            });
            xhr.ontimeout = () => resolve({
              ok: false,
              status: "timeout",
              data: {error: "xhr_timeout", message: "XHR timeout after 10000ms"},
              url: pairingEndpoint,
              transport: "xhr",
            });
            xhr.send(JSON.stringify(pairingPayload));
          });
          return xhrResult;
        } finally {
          clearTimeout(timer);
        }
      },
      args: [endpoint, payload],
    });
    if (!result?.result?.ok) {
      const detail = result?.result?.data || {};
      await diagnostic("pairing_tab_http_error", {
        correlationId,
        origin,
        level: "error",
        error: detail.message || detail.error || `HTTP ${result?.result?.status || "network"}`,
        detail: `${result?.result?.transport || "fetch"} ${result?.result?.url || endpoint}`,
        exceptionType: detail.message?.split(":", 1)[0] || "",
      });
      throw new Error(
        detail.message
          || (detail.error === "expired_or_invalid_pairing"
            ? "De koppelcode is verlopen of ongeldig. Maak een nieuwe code in de Bridge-add-on."
            : `Koppelen via Home Assistant mislukte (HTTP ${result?.result?.status || "netwerk"}).`),
      );
    }
    await diagnostic(payload.action === "heartbeat" ? "heartbeat_accepted_tab" : "pairing_accepted_tab", {correlationId, origin});
    return result.result.data;
  } catch (error) {
    await diagnostic("pairing_tab_failed", {correlationId, origin, level: "error", error: error.message || String(error)});
    throw error;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
}

async function syncPlugin(origin, action = "check") {
  const {haPairingId, joulinaDiagnostics = [], lastSyncedDiagnosticTimestamp = 0} = await chrome.storage.local.get([
    "haPairingId",
    "joulinaDiagnostics",
    "lastSyncedDiagnosticTimestamp",
  ]);
  if (!haPairingId) throw new Error("Plugin is niet gekoppeld");
  const existing = (await chrome.tabs.query({url: `${origin}/*`})).find((tab) => tab.id);
  const target = existing || await chrome.tabs.create({url: `${origin}/`, active: false});
  const events = joulinaDiagnostics.filter((event) => Number(event.timestamp || 0) > lastSyncedDiagnosticTimestamp);
  try {
    await waitForTabOrigin(target.id, origin, joulinaUuid());
    const [result] = await chrome.scripting.executeScript({
      target: {tabId: target.id},
      world: "MAIN",
      func: async (url, body) => {
        const response = await fetch(url, {
          method: "POST",
          headers: {"Content-Type": "application/json"},
          body: JSON.stringify(body),
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        return {ok: response.ok, status: response.status, data};
      },
      args: [`${origin}${PLUGIN_SYNC_PATH}`, {
        action: "plugin_sync",
        plugin_action: action,
        pairing_id: haPairingId,
        origin,
        extension_version: chrome.runtime.getManifest().version,
        events: events.slice(-50),
      }],
    });
    if (!result?.result?.ok) {
      throw new Error(result?.result?.data?.error || `Bridge-updatecontrole HTTP ${result?.result?.status || "netwerk"}`);
    }
    const latestTimestamp = events.reduce((latest, event) => Math.max(latest, Number(event.timestamp || 0)), lastSyncedDiagnosticTimestamp);
    await chrome.storage.local.set({lastSyncedDiagnosticTimestamp: latestTimestamp});
    return result.result.data;
  } finally {
    if (!existing && target?.id) await chrome.tabs.remove(target.id).catch(() => {});
  }
}

async function checkForUpdate(_sender, action = "check") {
  const {haOrigin, lastUpdateCheck = 0} = await chrome.storage.local.get(["haOrigin", "lastUpdateCheck"]);
  if (!haOrigin) return {ok: false, version: chrome.runtime.getManifest().version, error: "Plugin is niet gekoppeld"};
  if (action === "check" && Date.now() - lastUpdateCheck < 60 * 1000) {
    const cached = (await chrome.storage.local.get("pluginUpdate")).pluginUpdate;
    return cached || {ok: true, version: chrome.runtime.getManifest().version, updateStatus: "current"};
  }
  const started = Date.now();
  try {
    const status = await syncPlugin(haOrigin, action);
    const update = {
      ok: true,
      version: chrome.runtime.getManifest().version,
      availableVersion: status.latest_version,
      updateStatus: status.update_available ? "update_available" : "current",
      updateAvailable: Boolean(status.update_available),
      filename: status.filename,
      sha256: status.sha256,
      data: status.data,
    };
    const {data: _data, ...metadata} = update;
    await chrome.storage.local.set({lastUpdateCheck: Date.now(), pluginUpdate: metadata});
    await diagnostic("update_check_completed", {
      origin: haOrigin,
      durationMs: Date.now() - started,
      detail: `${update.version} -> ${update.availableVersion || update.version}`,
    });
    return update;
  } catch (error) {
    await diagnostic("update_check_failed", {
      origin: haOrigin,
      level: "error",
      durationMs: Date.now() - started,
      error: error.message,
    });
    throw error;
  }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  enqueueFlowOperation(async () => {
    const state = await getState();
    if (state?.embeddedTabId !== tabId || state.status === "completed") return;
    await chrome.alarms.clear(BROWSER_FLOW_ALARM);
    const latest = await getState();
    if (latest?.embeddedTabId === tabId && latest.captureNonce === state.captureNonce) {
      await chrome.storage.session.remove("joulinaState");
    }
  }).catch(() => {});
});

chrome.runtime.onInstalled.addListener(() => diagnostic("extension_installed_or_updated"));
chrome.runtime.onStartup.addListener(() => diagnostic("extension_started"));

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "register-home-assistant") {
    (async () => {
      try {
        const origin = new URL(String(message.origin || "")).origin;
        const id = "joulina-home-assistant";
        await chrome.scripting.unregisterContentScripts({ids: [id]}).catch(() => {});
        await chrome.scripting.registerContentScripts([{
          id,
          matches: [`${origin}/*`],
          js: ["ha-bridge.js"],
          runAt: "document_start",
          persistAcrossSessions: true,
        }]);
        const originTabs = await chrome.tabs.query({url: `${origin}/*`});
        let injectedTabs = 0;
        for (const tab of originTabs) {
          if (!tab.id || tab.url === `chrome://extensions/`) continue;
          try {
            const [present] = await chrome.scripting.executeScript({
              target: {tabId: tab.id},
              func: () => Boolean(document.documentElement?.dataset.joulinaExtensionVersion),
            });
            if (!present?.result) {
              await chrome.scripting.executeScript({target: {tabId: tab.id}, files: ["ha-bridge.js"]});
              injectedTabs += 1;
            }
          } catch (error) {
            await diagnostic("content_script_existing_tab_failed", {
              correlationId: message.correlationId,
              origin,
              level: "warn",
              detail: `tab=${tab.id}`,
              error: error.message,
            });
          }
        }
        await diagnostic("content_script_registered", {
          correlationId: message.correlationId,
          origin,
          detail: `existingTabsInjected=${injectedTabs}`,
        });
        sendResponse({ok: true, origin, injectedTabs});
      } catch (error) {
        await diagnostic("content_script_registration_failed", {correlationId: message.correlationId, origin: message.origin, level: "error", error: error.message});
        sendResponse({ok: false, error: error.message});
      }
    })();
    return true;
  }
  if (message?.type === "popup-diagnostic") {
    diagnostic(message.event || "popup_event", {
      correlationId: message.correlationId,
      origin: message.origin,
      level: message.level,
      detail: message.detail,
      durationMs: message.durationMs,
      error: message.error,
      exceptionType: message.exceptionType,
    }).then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "popup-opened") {
    diagnostic("popup_opened").then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "pair-home-assistant") {
    (async () => {
      try {
        const origin = new URL(String(message.origin || "")).origin;
        const token = String(message.token || "").trim();
        if (!token) throw new Error("Plak eerst de koppelcode uit de Bridge-add-on.");
        const correlationId = message.correlationId || joulinaUuid();
        await diagnostic("pairing_started", {correlationId, origin});
        const result = await postPairing(origin, {
          token,
          origin,
          extension_version: chrome.runtime.getManifest().version,
          correlation_id: correlationId,
        });
        if (!result?.pairing_id) throw new Error("Bridge gaf geen koppeling-ID terug. Update eerst de add-on en plugin.");
        await chrome.storage.local.set({
          haOrigin: origin,
          haOriginDraft: origin,
          haPairingId: result.pairing_id,
          lastUpdateCheck: 0,
        });
        sendResponse({ok: true, origin});
      } catch (error) {
        await diagnostic("pairing_failed", {origin: message.origin, level: "error", error: error.message});
        sendResponse({ok: false, error: error.message || "Koppelen via Home Assistant is mislukt."});
      }
    })();
    return true;
  }
  if (message?.type === "diagnostics") {
    chrome.storage.local.get("joulinaDiagnostics", ({joulinaDiagnostics = []}) => {
      sendResponse({ok: true, events: joulinaDiagnostics.slice(-100)});
    });
    return true;
  }
  if (message?.type === "clear-diagnostics") {
    chrome.storage.local.set({joulinaDiagnostics: []}).then(() => sendResponse({ok: true}));
    return true;
  }
  if (message?.type === "pending-flow-permissions") {
    chrome.storage.session.get("pendingFlowPermissions", ({pendingFlowPermissions = null}) => {
      const pending = pendingFlowPermissions && (!message.requestId || pendingFlowPermissions.requestId === message.requestId)
        ? pendingFlowPermissions
        : null;
      sendResponse({ok: true, pending});
    });
    return true;
  }
  if (message?.type === "resume-pending-flow-permissions") {
    (async () => {
      const {pendingFlowPermissions = null} = await chrome.storage.session.get("pendingFlowPermissions");
      if (!pendingFlowPermissions || pendingFlowPermissions.requestId !== message.requestId
          || Number(pendingFlowPermissions.expiresAt || 0) < Date.now()) {
        sendResponse({ok: false, error: "De toestemmingsaanvraag is verlopen of gewijzigd."});
        return;
      }
      for (const origin of pendingFlowPermissions.origins || []) {
        if (!await chrome.permissions.contains({origins: [origin]})) {
          sendResponse({ok: false, error: `Ontbrekende browsertoegang: ${origin}`});
          return;
        }
      }
      await chrome.storage.session.remove("pendingFlowPermissions");
      try {
        const result = await startPairing(
          pendingFlowPermissions.request,
          Number.isInteger(pendingFlowPermissions.homeAssistantTabId)
            ? pendingFlowPermissions.homeAssistantTabId
            : null,
        );
        sendResponse(result);
      } catch (error) {
        sendResponse({ok: false, error: error.message || String(error)});
      }
    })();
    return true;
  }
  if (message?.type === "clear-pending-flow-permissions") {
    chrome.storage.session.get("pendingFlowPermissions", async ({pendingFlowPermissions = null}) => {
      if (!pendingFlowPermissions || pendingFlowPermissions.requestId !== message.requestId) {
        sendResponse({ok: false, error: "pending_request_changed"});
        return;
      }
      await chrome.storage.session.remove("pendingFlowPermissions");
      sendResponse({ok: true});
    });
    return true;
  }
  if (message?.type === "bridge-status") {
    (async () => {
      const {haOrigin, haPairingId} = await chrome.storage.local.get(["haOrigin", "haPairingId"]);
      if (!haOrigin || !haPairingId) {
        await diagnostic("status_not_paired", {origin: haOrigin});
        sendResponse({ok: true, paired: false, origin: haOrigin || null});
        return;
      }
      try {
        await postPairing(haOrigin, {
          action: "heartbeat",
          pairing_id: haPairingId,
          origin: haOrigin,
          extension_version: chrome.runtime.getManifest().version,
        });
        const update = await checkForUpdate(null, "check").catch((error) => ({
          ok: false,
          error: error.message,
        }));
        sendResponse({
          ok: true,
          paired: true,
          online: true,
          origin: haOrigin,
          version: chrome.runtime.getManifest().version,
          updateAvailable: Boolean(update.updateAvailable),
          availableVersion: update.availableVersion || null,
          updateError: update.ok ? null : update.error,
        });
      } catch (error) {
        const explicitInvalid = /pairing is no longer registered|verlopen|expired_or_invalid_pairing|not registered/i.test(error.message || "");
        if (explicitInvalid) await chrome.storage.local.remove("haPairingId");
        await diagnostic(explicitInvalid ? "status_invalidated" : "status_transport_error", {
          origin: haOrigin,
          level: explicitInvalid ? "error" : "warn",
          error: error.message,
        });
        sendResponse({
          ok: false,
          paired: !explicitInvalid,
          online: false,
          degraded: !explicitInvalid,
          origin: haOrigin,
          error: explicitInvalid ? error.message : `Tijdelijk offline, koppeling wordt behouden: ${error.message}`,
        });
      }
    })();
    return true;
  }
  if (message?.type === "browser-flow-observed" && sender.tab?.id) {
    checkActiveFlow(sender.tab.id).catch((error) => failActiveFlow(sender.tab.id, error, "browser_flow_observer_failed"));
    return;
  }
  if (message?.type === "start") {
    startPairing(message.request, sender.tab?.id || null)
      .then(sendResponse)
      .catch((error) => sendResponse({ok: false, error: error.message}));
    return true;
  }
  if (message?.type === "check-update") {
    checkForUpdate(sender, message.action || (message.requestUpdate ? "check-force" : "check"))
      .then(sendResponse)
      .catch((error) => sendResponse({
        ok: false,
        version: chrome.runtime.getManifest().version,
        updateStatus: "error",
        error: error.message,
      }));
    return true;
  }
});
