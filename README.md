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

- `start_url` and the user-facing login message;
- `cookie_policy` with an exact cookie name, allowed domain suffixes/URLs, `ignore_existing`, optional `clear_existing`, and the callback field name;
- `continue_on_cookie` as a trusted prepare-response field or a fixed HTTPS URL;
- optional `capture` metadata for backward compatibility;
- request version `1.2` `steps`, limited to bounded `capture` and `form` operations;
- `completion.callback_action` and a same-origin `return_path`.

A request may import multiple capture steps:

```json
{
  "steps": [
    {"kind": "capture", "type": "window_method", "url_prefix": "https://provider.example/step-one", "object_path": "provider", "method": "ready", "argument_index": 0, "wait_timeout_ms": 10000, "serialize": "json", "capture_as": "first_value"},
    {"kind": "capture", "type": "window_method", "url_prefix": "https://provider.example/step-two", "object_path": "provider", "method": "readyAgain", "argument_index": 0, "wait_timeout_ms": 10000, "capture_as": "second_value"}
  ]
}
```

A form step imports selectors and literal or previously captured values, then activates one submit control. It does not accept executable page code:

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

The plugin validates schema, host scopes, selectors, timeouts, and field references. It removes only cookies explicitly matched by the active flow, injects no app-supplied JavaScript, and reports only redacted `browser_flow_*` diagnostics. A product-specific URL, cookie, method, form sequence, callback mapping, or return route can therefore change without changing the plugin. A request for a not-yet-authorized host is stored as a bounded pending request and requires the user to approve it once in the extension popup. New primitives beyond `capture` and `form`, broader browser permissions, or non-declarative execution still require a Bridge release.

## Production install and updates

The extension must be published in the Chrome Web Store. Once installed, Chrome and Edge can update it automatically. The helper also supports a throttled `runtime.requestUpdateCheck()` request from the exact Home Assistant origin when a Joulina page is opened.

A website cannot install or silently replace an unpacked extension. Store publication is therefore required for a signed install, normal update delivery, and fewer browser developer-mode warnings.

## Development install

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Select **Load unpacked** and choose this repository.
4. In a Joulina app, create a one-time pairing code and use it in the extension popup.

## Permissions and data

The extension has permanent access to `accounts.google.com` and persistent access only to the exact Home Assistant origin approved by the user. That Home Assistant permission is used for the one-time handoff and the version/update bridge. It does not request clipboard, downloads, browsing history, passwords, analytics, or access to unrelated sites.

The Home Assistant origin stores no Google password. OAuth and vault callback data are kept only for the active pairing in session storage. The published extension uses readable JavaScript and contains no binaries or obfuscation. Store signing and clean source reduce risk, but no distribution can guarantee virus or reputation flags will never occur.
