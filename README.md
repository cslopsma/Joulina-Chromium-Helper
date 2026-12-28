# Joulina Chromium Bridge

Installable Joulina Core add-on above Home Assistant. The add-on owns its runtime module, pairing state, management panel, and child Chrome/Edge plugin artifact; Core serves its panel and lifecycle without loading an add-on Python adapter into Home Assistant. Tracking is a consumer of the bridge for its Google Find My callback; the bridge itself is not a Google Find My or Tracking component.

After installing the add-on in Joulina, open its own panel. From that panel, download the bundled browser plugin and pair it once to your Home Assistant origin. Product-specific setup remains inside the Bridge add-on; Core only installs, opens, monitors, and updates the add-on.

## Responsibility

- Joulina Apps Core resolves browser capability requests between apps and companion add-ons.
- Tracking owns its Google Find My account flow and may request a browser callback through this bridge.
- The bridge opens the requested normal-browser session and returns only the approved one-time callback.
- Chrome or Edge owns production installation and seamless updates after the first store installation.

The bridge advertises `browser_bridge` in `joulina-app.json` and exposes `joulina_chromium_bridge.start_browser_session`. Tracking requests Google sessions through Joulina Core's capability router; Core verifies the consumer permission before Bridge approves the request. No app imports another app's source code.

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
