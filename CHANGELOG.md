# Changelog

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
