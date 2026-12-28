# Joulina Chromium Helper

Standalone Joulina browser-extension app for Chrome and Edge. It sits beside other Joulina apps above Joulina Apps Core and is not a Tracking module or Home Assistant add-on.

## Responsibility

- Tracking owns the Google Find My account flow and creates the short-lived pairing code.
- This helper opens Google in a normal browser tab and returns only the one-time OAuth and vault callback.
- Joulina Apps Core is the foundation that installs, resolves, and mediates capabilities between apps and add-ons.
- Chrome or Edge owns production installation and seamless updates after the first store installation.

Tracking integration is intentionally declared through the `google_auth_browser_bridge` capability in `joulina-app.json`. The apps do not import each other's source code.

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
