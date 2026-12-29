"""Joulina Chromium Bridge add-on runtime module."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import secrets
import sys
import time
import zipfile
from io import BytesIO
from pathlib import Path
from typing import Any

PAIRING_TTL_SECONDS = 600
SESSION_TTL_SECONDS = 600
PAIRED_CLIENT_TTL_SECONDS = 30 * 24 * 60 * 60
PAIRED_CLIENT_ONLINE_SECONDS = 90
MAX_DIAGNOSTICS = 200
RUNTIME_DIR = Path(os.environ.get("JOULINA_RUNTIME_DIR") or ".")
STATE_PATH = RUNTIME_DIR / "bridge-state.json"
pairings: dict[str, float] = {}
paired_clients: dict[str, dict[str, object]] = {}
consumed_correlations: dict[str, str] = {}
browser_sessions: dict[str, float] = {}
diagnostics: list[dict[str, object]] = []


def token_fingerprint(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def persist_state() -> None:
    try:
        RUNTIME_DIR.mkdir(parents=True, exist_ok=True)
        temp = STATE_PATH.with_suffix(".tmp")
        temp.write_text(json.dumps({
            "pairings": {
                fingerprint: expires_at
                for fingerprint, expires_at in pairings.items()
                if len(str(fingerprint)) == 64
            },
            "paired_clients": paired_clients,
            "consumed_correlations": consumed_correlations,
            "diagnostics": diagnostics[-MAX_DIAGNOSTICS:],
        }), encoding="utf-8")
        temp.replace(STATE_PATH)
        STATE_PATH.chmod(0o600)
    except OSError:
        pass


def restore_state() -> None:
    try:
        state = json.loads(STATE_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    stored_pairings = state.get("pairings")
    stored_clients = state.get("paired_clients")
    stored_correlations = state.get("consumed_correlations")
    stored_diagnostics = state.get("diagnostics")
    if isinstance(stored_pairings, dict):
        now = time.time()
        pairings.update({
            str(key): float(value)
            for key, value in stored_pairings.items()
            if len(str(key)) == 64 and float(value) > now
        })
    if isinstance(stored_clients, dict):
        paired_clients.update(stored_clients)
    if isinstance(stored_correlations, dict):
        consumed_correlations.update({str(key): str(value) for key, value in stored_correlations.items()})
    if isinstance(stored_diagnostics, list):
        diagnostics.extend(item for item in stored_diagnostics if isinstance(item, dict))
        del diagnostics[:-MAX_DIAGNOSTICS]


restore_state()


def _safe_plugin_text(value: Any) -> str:
    import re

    text = str(value or "")[:500]
    text = re.sub(
        r"(?i)(token|cookie|password|secret|authorization|vault[_ -]?keys?)\s*[=:]\s*[^\s,;]+",
        r"\1=[redacted]",
        text,
    )
    return re.sub(
        r"(?<![A-Za-z0-9_-])[A-Za-z0-9_=-]{32,}(?![A-Za-z0-9_-])",
        "[redacted]",
        text,
    )


def diagnostic(event: str, payload: dict[str, Any], *, level: str = "info", error: str = "") -> None:
    diagnostics.append({
        "timestamp": int(time.time()),
        "event": _safe_plugin_text(event),
        "level": level,
        "correlation_id": str(payload.get("correlation_id") or "")[:128],
        "origin": str(payload.get("origin") or "")[:512],
        "extension_version": str(payload.get("extension_version") or "")[:64],
        "token_hash_prefix": str(payload.get("token_hash_prefix") or "")[:12],
        **({"source": str(payload["source"])[:128]} if payload.get("source") else {}),
        **({"detail": _safe_plugin_text(payload["detail"])} if payload.get("detail") else {}),
        **({"error": _safe_plugin_text(error)} if error else {}),
    })
    del diagnostics[:-MAX_DIAGNOSTICS]
    persist_state()


diagnostic("runtime_started", {})


def handle(operation: str, payload: dict[str, Any]) -> dict[str, Any]:
    now = time.time()
    for token, expires_at in list(pairings.items()):
        if expires_at < now:
            pairings.pop(token, None)
    if operation == "create_pairing":
        token = secrets.token_urlsafe(32)
        fingerprint = token_fingerprint(token)
        pairings[fingerprint] = now + PAIRING_TTL_SECONDS
        diagnostic("pairing_created", {**payload, "token_hash_prefix": fingerprint[:12]})
        return {"token": token, "expires_in": PAIRING_TTL_SECONDS}
    if operation == "consume_pairing":
        correlation_id = str(payload.get("correlation_id") or "")
        existing_pairing_id = consumed_correlations.get(correlation_id)
        if existing_pairing_id and existing_pairing_id in paired_clients:
            diagnostic("pairing_replay_accepted", payload)
            return {"paired": True, "pairing_id": existing_pairing_id, "replayed": True}
        token = str(payload.get("token") or "").strip()
        fingerprint = token_fingerprint(token)
        expires_at = pairings.pop(fingerprint, 0)
        if expires_at < now:
            diagnostic("pairing_rejected", {**payload, "token_hash_prefix": fingerprint[:12]}, level="error", error="expired_or_invalid_pairing")
            raise ValueError("pairing token is expired or invalid")
        pairing_id = secrets.token_urlsafe(32)
        paired_clients[pairing_id] = {
            "origin": str(payload.get("origin") or ""),
            "extension_version": str(payload.get("extension_version") or ""),
            "paired_at": now,
            "last_seen": now,
        }
        if correlation_id:
            consumed_correlations[correlation_id] = pairing_id
        diagnostic("pairing_accepted", payload)
        return {"paired": True, "pairing_id": pairing_id}
    if operation == "heartbeat_pairing":
        pairing_id = str(payload.get("pairing_id") or "")
        client = paired_clients.get(pairing_id)
        if not isinstance(client, dict) or now - float(client.get("last_seen") or 0) > PAIRED_CLIENT_TTL_SECONDS:
            paired_clients.pop(pairing_id, None)
            diagnostic("heartbeat_rejected", payload, level="error", error="pairing_not_registered")
            raise ValueError("pairing is no longer registered")
        request_origin = str(payload.get("origin") or "")
        if client.get("origin") and request_origin != client.get("origin"):
            diagnostic("heartbeat_rejected", payload, level="error", error="origin_mismatch")
            raise ValueError("pairing origin does not match")
        client["origin"] = request_origin or str(client.get("origin") or "")
        client["extension_version"] = str(payload.get("extension_version") or client.get("extension_version") or "")
        client["last_seen"] = now
        diagnostic("heartbeat_accepted", payload)
        return {"paired": True, "online": True}
    if operation == "plugin_sync":
        pairing_id = str(payload.get("pairing_id") or "")
        client = paired_clients.get(pairing_id)
        origin = str(payload.get("origin") or "")
        if not isinstance(client, dict) or client.get("origin") != origin:
            raise ValueError("pairing is no longer registered")
        extension_version = str(payload.get("extension_version") or "")
        client["extension_version"] = extension_version
        client["last_seen"] = now
        plugin_path = Path(__file__).resolve().parents[2] / "plugin" / "JoulinaChromiumPlugin.zip"
        plugin_bytes = plugin_path.read_bytes()
        with zipfile.ZipFile(BytesIO(plugin_bytes)) as archive:
            plugin_manifest = json.loads(archive.read("manifest.json").decode("utf-8-sig"))
        latest_version = str(plugin_manifest.get("version") or "0.0.0")
        raw_events = payload.get("events")
        accepted = 0
        if isinstance(raw_events, list):
            for raw in raw_events[-50:]:
                if not isinstance(raw, dict):
                    continue
                event = str(raw.get("event") or "plugin_event")[:100]
                if not event.startswith(("browser_flow_", "google_", "handoff_", "bridge_", "pairing_", "content_", "status_", "update_", "popup_", "extension_")):
                    continue
                level = str(raw.get("level") or "info")
                if level not in {"info", "warn", "error"}:
                    level = "info"
                diagnostic(event, {
                    "correlation_id": raw.get("correlationId") or raw.get("correlation_id"),
                    "origin": origin,
                    "extension_version": extension_version,
                    "source": "joulina_chromium_bridge.plugin",
                    "detail": _safe_plugin_text(raw.get("detail")),
                }, level=level, error=_safe_plugin_text(raw.get("error")))
                accepted += 1
        result = {
            "ok": True,
            "accepted": accepted,
            "version": extension_version,
            "latest_version": latest_version,
            "update_available": extension_version != latest_version,
            "filename": plugin_path.name,
            "sha256": hashlib.sha256(plugin_bytes).hexdigest(),
        }
        if payload.get("download") and result["update_available"]:
            result["data"] = base64.b64encode(plugin_bytes).decode("ascii")
        diagnostic("plugin_sync_accepted", {
            "origin": origin,
            "extension_version": extension_version,
            "detail": f"latest={latest_version} events={accepted}",
        })
        return result
    if operation == "plugin_diagnostics":
        pairing_id = str(payload.get("pairing_id") or "")
        client = paired_clients.get(pairing_id)
        if not isinstance(client, dict):
            raise ValueError("pairing is no longer registered")
        raw_events = payload.get("events")
        if not isinstance(raw_events, list):
            raise ValueError("plugin diagnostics must be a list")
        accepted = 0
        for raw in raw_events[-50:]:
            if not isinstance(raw, dict):
                continue
            event = str(raw.get("event") or "plugin_event")[:100]
            if not event.startswith(("browser_flow_", "google_", "handoff_", "bridge_", "pairing_", "content_", "status_", "update_", "popup_", "extension_")):
                continue
            level = str(raw.get("level") or "info")
            if level not in {"info", "warn", "error"}:
                level = "info"
            diagnostic(event, {
                "correlation_id": raw.get("correlationId") or raw.get("correlation_id"),
                "origin": payload.get("origin"),
                "extension_version": payload.get("extension_version"),
                "source": "joulina_chromium_bridge.plugin",
                "detail": _safe_plugin_text(raw.get("detail")),
            }, level=level, error=_safe_plugin_text(raw.get("error")))
            accepted += 1
        return {"accepted": accepted}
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
        clients = []
        for pairing_id, client in list(paired_clients.items()):
            age = now - float(client.get("last_seen") or 0)
            if age > PAIRED_CLIENT_TTL_SECONDS:
                paired_clients.pop(pairing_id, None)
                continue
            clients.append({
                "origin": str(client.get("origin") or ""),
                "extension_version": str(client.get("extension_version") or ""),
                "online": age <= PAIRED_CLIENT_ONLINE_SECONDS,
                "last_seen_age": int(max(0, age)),
            })
        return {
            "active_pairings": len(pairings),
            "active_sessions": len(browser_sessions),
            "paired_clients": clients,
            "paired": bool(clients),
            "online": any(client["online"] for client in clients),
            "diagnostics": list(reversed(diagnostics)),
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
