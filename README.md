# Joulina Chromium Bridge

Installable Joulina Core add-on above Home Assistant. The add-on owns its runtime module, pairing state, management panel, and child Chrome/Edge plugin artifact; Core serves its panel and lifecycle without loading an add-on Python adapter into Home Assistant. Tracking is a consumer of the bridge for its Google Find My callback; the bridge itself is not a Google Find My or Tracking component.

After installing the add-on in Joulina, open its own panel. From that panel, download the bundled browser plugin and pair it once to your Home Assistant origin. Product-specific setup remains inside the Bridge add-on; Core only installs, opens, monitors, and updates the add-on.

## Responsibility

- Joulina Apps Core resolves browser capability requests between apps and companion add-ons.
- Tracking owns its Google Find My account flow and may request a browser callback through this bridge.
- The bridge opens the requested normal-browser session and returns only the approved one-time callback.
- Chrome or Edge owns production installation and seamless updates after the first store installation.

The bridge advertises `browser_bridge` in `joulina-app.json` and exposes `joulina_chromium_bridge.start_browser_session`. Tracking requests Google sessions through Joulina Core's capability router; Core verifies the consumer permission before Bridge approves the request. No app imports another app's source code.

## Declarative browser flows

The browser plugin is a generic executor for `joulina.browser-flow/v1`; it is not owned by any one authentication product. A consumer describes the complete bounded flow in its one-time `browser_request`:

- required request version `1.3`;
- `start_url` and the user-facing login message;
- an ordered `steps` list containing only bounded `cookie`, `navigate`, `form`, `click`, and `capture` operations;
- `cookie` steps with an exact cookie name, allowed domains/URLs, readiness rules, cleanup policy, and callback field name;
- `navigate` steps from a fixed HTTPS URL or a `prepared.*`/`captures.*` reference constrained by declared exact-origin path prefixes;
- `click` steps with one bounded selector;
- `capture` steps that read a named window method or a DOM value, text node, or attribute;
- `completion.callback_action` and a same-origin `return_path`.

A flow may contain no cookie at all, or multiple cookie steps. Every step is processed by the same state machine, and every provider starts with explicit optional host permissions requested by the plugin.

A request may import multiple capture steps:

```json
{
  "steps": [
    {"kind": "capture", "type": "window_method", "url_prefix": "https://provider.example/step-one", "object_path": "provider", "method": "ready", "argument_index": 0, "wait_timeout_ms": 10000, "serialize": "json", "capture_as": "first_value"},
    {"kind": "capture", "type": "window_method", "url_prefix": "https://provider.example/step-two", "object_path": "provider", "method": "readyAgain", "argument_index": 0, "wait_timeout_ms": 10000, "capture_as": "second_value"}
  ]
}
```

A form step imports selectors and literal or previously captured values. A submit selector is optional, so a later `click` step can be used for providers with separate consent or confirmation UI. It does not accept executable page code:

```json
{
  "kind": "form",
  "url_prefix": "https://provider.example/login",
  "wait_timeout_ms": 10000,
  "fields": [
    {"selector": "input[name=email]", "value_from": "prepared.email"},
    {"selector": "input[name=one-time-code]", "value": "123456"}
  ],
  "submit_selector": "button[type=submit]"
}
```

The plugin validates schema, exact origins, declared path prefixes, selectors, timeouts, and field references. It removes only cookies explicitly matched by an active cookie step, injects no app-supplied JavaScript, and reports only redacted `browser_flow_*` diagnostics. A provider, URL, cookie, navigation sequence, capture method, form sequence, callback mapping, or return route can therefore change through the app request without changing Bridge. A not-yet-authorized host requires explicit approval in the extension popup. Only a new browser primitive, changed permission model, state-machine bug, security fix, or change beyond bounded declarative data requires a Bridge release.

## Production install and updates

The extension must be published in the Chrome Web Store. Once installed, Chrome and Edge can update it automatically. The helper also supports a throttled `runtime.requestUpdateCheck()` request from the exact Home Assistant origin when a Joulina page is opened.

A website cannot install or silently replace an unpacked extension. Store publication is therefore required for a signed install, normal update delivery, and fewer browser developer-mode warnings.

## Development install

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose this repository.
4. In a Joulina app, create a one-time pairing code and use it in the extension popup.

## Permissions and data

The extension has no permanent provider-host permissions. It requests optional access only for the exact origins declared by an active flow, plus persistent access to the approved Home Assistant origin for one-time handoffs and update synchronization. It does not request clipboard, downloads, browsing history, passwords, analytics, or access to unrelated sites.

The Home Assistant origin never stores provider passwords. Captured callback data is kept only for the active browser session. The published extension uses readable JavaScript and contains no binaries or obfuscation. Store signing and clean source reduce risk, but no distribution can guarantee virus or reputation flags will never occur.
