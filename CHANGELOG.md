# Changelog

## 1.5.4

- Run purely as a Joulina Core module: remove the unused Home Assistant adapter, config flow, and service definitions.
- Give the browser plugin its own version. The plugin stays at `1.5.3` and does not need to be reloaded for this update.
- Describe the runtime module in the add-on manifest instead of in Core.

## 1.5.3

- Consume a fresh cookie directly from Chrome's explicit cookie change event after readiness and domain checks.
- Remove a stale active-flow marker when its browser tab no longer exists so a new attempt can start cleanly.

## 1.5.2

- Observe active-flow URL transitions without query/hash data and cookie changes without cookie values.
- Preserve generic flow behavior while exposing sanitized metadata needed to calibrate provider completion criteria.

## 1.5.1

- Open a dedicated extension permission tab when a flow needs new provider origins.
- Show every requested origin, bind approval to the exact pending flow, and resume that flow automatically.
- Store the resumable one-time request in extension session storage with a 15-minute expiry.

## 1.5.0

- Generalize browser flow request `1.3` into one step pipeline for `cookie`, `navigate`, `form`, `click`, and `capture` operations.
- Add bounded DOM-value/text/attribute capture alongside window-method capture.
- Support cookie-less and multi-cookie flows without provider-specific Bridge logic.
- Remove permanent Google host permissions; all provider origins use explicit optional permissions.
- Constrain dynamic navigation to declared exact-origin HTTPS prefixes.

## 1.4.1

- Make request `1.2` and explicit `steps` the only supported browser-flow line.
- Reject requests from `1.0`/`1.1` and reject legacy top-level `capture` definitions.
- Keep arbitrary script and executable page imports outside the browser-flow contract.

## 1.4.0

- Add request `1.2` declarative `steps` for multiple bounded window-method captures and form steering.
- Keep arbitrary script and executable page imports outside the browser-flow contract.

## 1.3.11

- Remove the last product-specific plugin event-name exception so Bridge remains provider-neutral.
- Keep app-specific flow policy in the requesting app while Bridge executes only the shared browser-flow schema.

## 1.3.10

- Bump the Bridge runtime module version so Core deterministically reloads the plugin-log source contract.
- Keep browser-to-Bridge-to-Core log routing generic and avoid adding a Core-specific plugin endpoint.

## 1.3.9

- Mark synchronized browser plugin diagnostics with `joulina_chromium_bridge.plugin` so Core's generic log view keeps them distinct from Bridge runtime events.
- Preserve periodic bounded sync, pairing validation, and secret redaction through the Bridge generic runtime endpoint.

## 1.3.8

- Replace special cookie readiness fields with generic declarative URL-condition operators.
- Let consumers change product URL rules without requiring another Bridge release.

## 1.3.7

- Support consumer-owned URL exclusion prefixes for cookie readiness.
- Allow short-lived auth redirects to complete without advancing on interactive login and consent pages.

## 1.3.6

- Execute a consumer-declared cookie ready URL prefix before advancing a generic browser flow.
- Keep login completion-page selection owned by the consuming product, not by Bridge.

## 1.3.5

- Keep declarative browser flows progressing through a lightweight in-page observer while alarms and tab navigation events are idle.
- Preserve consumer-owned URLs, cookie rules, capture methods, waits, callbacks, and redirects.

## 1.3.4

- Record capture URL mismatches with origin and path only, omitting query strings and secrets.
- Deduplicate mismatch diagnostics while polling so redirects can be diagnosed without log flooding.

## 1.3.3

- Return declarative window-method capture results directly from the MAIN-world script to the service worker.
- Remove the cross-world CustomEvent relay that could stall the flow after Google login and add explicit injection diagnostics.

## 1.3.2

- Execute cookie-operation timeout policy supplied by the consumer flow within safe validated bounds.
- Keep Bridge free of product-specific timeout, URL, cookie, capture, and callback decisions.

## 1.3.1

- Bound cookie read/removal operations so a stalled browser cookie API cannot prevent the login tab from opening.
- Record safe cookie-preparation stage diagnostics and retain failed removals as stale-cookie fingerprints.

## 1.3.0

- Replace the Google-specific browser extension flow with the versioned `joulina.browser-flow/v1` declarative executor.
- Let consumers define cookie cleanup, continuation, window-method capture, callback mapping, and same-origin return behavior.
- Support explicit popup approval for newly required host permissions without embedding consumer JavaScript.

## 1.2.37

- Return to the exact Home Assistant tab that started the browser flow after Google authentication completes.
- Honor only a validated `/joulina` return path supplied by the requesting product.

## 1.2.36

- Ignore OAuth cookies that already existed before EmbeddedSetup starts, preventing stale cookies from redirecting to Google unlock before login.
- Preserve the original EmbeddedSetup URL, vault hook, completion page, update synchronization, and diagnostics behavior.

## 1.2.35

- Restore the last proven working Google flow by accepting the first matching Google OAuth cookie without stale-cookie fingerprint filtering.
- Keep the `/joulina` completion page, update synchronization, paired runtime endpoint, and diagnostics behavior unchanged.

## 1.2.34

- Restore the previously working completion behavior by opening `/joulina` after Google flow completion.
- Remove return-path tab mutation while preserving stale-cookie rejection and all existing diagnostics.

## 1.2.33

- Honor a validated product-owned local return path after browser completion.
- Return Google authentication directly to Tracking's Tag toevoegen flow in the existing Home Assistant tab.

## 1.2.32

- Reuse and activate the existing paired Home Assistant tab after Google completion instead of opening a duplicate page.
- Record whether completion reused an existing tab or created a fallback tab.

## 1.2.31

- Snapshot existing Google OAuth-cookie fingerprints before EmbeddedSetup starts.
- Ignore stale cookies, wait for a newly issued cookie, and report that distinction without logging token values.

## 1.2.30

- Route paired plugin updates and diagnostics through Core's generic runtime endpoint instead of an unregistered legacy Home Assistant view.
- Fix the plugin update HTTP 404 while keeping package version, checksum, logs, and origin validation inside the Bridge runtime module.

## 1.2.29

- Capture Google's current `EncryptionUnlockAndroid` challenge redirects in addition to legacy `/encryption/unlock/` pages.
- Keep the vault hook runtime-gated to unlock flows while injecting it early enough on every Google Accounts navigation.

## 1.2.28

- Notify paired plugins when a newer Bridge-managed plugin package is available and let them check on demand.
- Download updates through the paired Home Assistant origin and verify the ZIP with SHA-256 before saving.
- Sync bounded, redacted browser diagnostics into Bridge Logs while binding every update request to its paired origin.

## 1.2.27

- Add a Manifest V3 alarm fallback that checks for the Google OAuth cookie every 30 seconds while login is active.
- Record alarm checks and failures so a suspended or missed browser event cannot hide a stalled login flow.

## 1.2.26

- Keep the Google security-key callback hook active beyond long PIN and 2FA waits.
- Record safe unlock-page, callback, and completion diagnostics without logging vault data.

## 1.2.25

- Continue Google EmbeddedSetup from native tab and cookie events without depending only on page polling.
- Read the OAuth cookie with access to Google's scoped cookie domains in Chrome and Edge.

## 1.2.24

- Detect the Google OAuth cookie across matching Google cookie domains so EmbeddedSetup can continue reliably.
- Record Google tab creation, loaded URL state, and successful OAuth-cookie detection in plugin diagnostics.

## 1.2.23

- Add the proven XHR fallback to Google handoff POSTs when tab-context fetch is blocked.
- Record handoff transport, status, endpoint, timeout, and network failure details for diagnosis.

## 1.2.22

- Run Google handoff POST requests inside the Home Assistant tab instead of the MV3 service-worker network context.
- Avoid Chrome mixed/private-network `Failed to fetch` errors for local HTTP Home Assistant origins.
- Add handoff transport diagnostics for prepare and completion requests.

## 1.2.21

- Carry Bridge requests and responses through DOM dataset state across Chrome MAIN and ISOLATED worlds.
- Prevent Tracking from timing out when `CustomEvent.detail` is unavailable in the content-script world.

## 1.2.20

- Inject the Bridge content script immediately into already-open Home Assistant tabs after pairing.
- Restore live Tracking status and heartbeat reporting without requiring a page reload or new tab.
- Preserve the existing persistent origin registration for future Home Assistant pages.

## 1.2.19

- Support Bridge popup and pairing pages in browser contexts without `crypto.randomUUID`.
- Package one compatible UUID helper across the extension worker, popup, and connect page.

## 1.2.18

- Preserve a valid browser pairing when the Home Assistant Bridge runtime is temporarily unavailable.
- Distinguish invalid/expired pairing from transport failures in extension and add-on diagnostics.
- Return live pairing status to Tracking through the content bridge before starting a browser session.
- Clarify that pairing is stored and awaits automatic live confirmation.

## 1.2.17

- Open the persistent branded connect page from the extension popup.
