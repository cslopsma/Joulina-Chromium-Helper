# Joulina Chromium Bridge

Standalone Joulina browser-extension add-on for Chrome and Edge. It bridges approved Joulina browser capability requests to the normal browser. Tracking is a consumer of this bridge for its Google Find My callback; the bridge itself is not a Google Find My or Tracking component.

## Responsibility

- Joulina Apps Core resolves browser capability requests between apps and companion add-ons.
- Tracking owns its Google Find My account flow and may request a browser callback through this bridge.
- The bridge opens the requested normal-browser session and returns only the approved one-time callback.
- Chrome or Edge owns production installation and seamless updates after the first store installation.

The bridge advertises `browser_bridge` in `joulina-app.json`. Tracking may consume it, but no app imports another app's source code.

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
