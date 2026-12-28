"""Joulina Chromium Bridge add-on runtime module."""

from __future__ import annotations

import json
import secrets
import sys
import time
from typing import Any

PAIRING_TTL_SECONDS = 600
SESSION_TTL_SECONDS = 600
pairings: dict[str, float] = {}
browser_sessions: dict[str, float] = {}


def handle(operation: str, payload: dict[str, Any]) -> dict[str, Any]:
    now = time.time()
    for token, expires_at in list(pairings.items()):
        if expires_at < now:
            pairings.pop(token, None)
    if operation == "create_pairing":
        token = secrets.token_urlsafe(32)
        pairings[token] = now + PAIRING_TTL_SECONDS
        return {"token": token, "expires_in": PAIRING_TTL_SECONDS}
    if operation == "consume_pairing":
        token = str(payload.get("token") or "")
        expires_at = pairings.pop(token, 0)
        if expires_at < now:
            raise ValueError("pairing token is expired or invalid")
        return {"paired": True}
    if operation == "start_browser_session":
        request = payload.get("request")
        if not isinstance(request, dict):
            raise ValueError("browser session request is required")
        token = str(request.get("token") or "")
        if not token:
            raise ValueError("browser session token is required")
        for session_token, expires_at in list(browser_sessions.items()):
            if expires_at < now:
                browser_sessions.pop(session_token, None)
        browser_sessions[token] = now + SESSION_TTL_SECONDS
        return {"browser_request": request, "expires_in": SESSION_TTL_SECONDS}
    if operation == "status":
        return {
            "active_pairings": len(pairings),
            "active_sessions": len(browser_sessions),
        }
    raise ValueError(f"Unsupported operation: {operation}")


def main() -> int:
    for line in sys.stdin:
        try:
            request = json.loads(line)
            result = handle(str(request["operation"]), dict(request.get("payload") or {}))
            print(json.dumps({"ok": True, **result}), flush=True)
        except Exception as err:
            print(json.dumps({"ok": False, "error": str(err)}), flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
