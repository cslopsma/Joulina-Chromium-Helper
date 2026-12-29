"""Joulina Chromium Bridge add-on adapter."""

from __future__ import annotations

import base64
import hashlib
import json
import zipfile
from io import BytesIO
from pathlib import Path
from typing import Any

import voluptuous as vol
from aiohttp import web
from homeassistant.components.http import HomeAssistantView
from homeassistant.components.panel_custom import async_register_panel
from homeassistant.core import SupportsResponse
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.service import async_register_admin_service

DOMAIN = "joulina_chromium_bridge"


async def call_bridge_module(hass, operation: str, payload: dict[str, Any] | None = None) -> dict:
    """Call the Bridge add-on's own runtime module through Core."""
    if not hass.services.has_service("joulina_app_store", "call_runtime_module"):
        raise HomeAssistantError("Joulina Core runtime gateway is not available")
    response = await hass.services.async_call(
        "joulina_app_store",
        "call_runtime_module",
        {
            "owner": DOMAIN,
            "module": "bridge",
            "operation": operation,
            "payload": payload or {},
        },
        blocking=True,
        return_response=True,
    )
    result = response or {}
    if not isinstance(result, dict) or not result.get("ok"):
        raise HomeAssistantError(str(result.get("error") or "Bridge module request failed"))
    return result


def _plugin_release() -> dict[str, str]:
    """Read the bundled plugin version and checksum without exposing secrets."""
    plugin_path = Path(__file__).parent / "plugin" / "JoulinaChromiumPlugin.zip"
    payload = plugin_path.read_bytes()
    with zipfile.ZipFile(BytesIO(payload)) as archive:
        manifest = json.loads(archive.read("manifest.json").decode("utf-8-sig"))
    return {
        "filename": plugin_path.name,
        "version": str(manifest.get("version") or "0.0.0"),
        "sha256": hashlib.sha256(payload).hexdigest(),
    }


class PluginSyncView(HomeAssistantView):
    """Legacy compatibility stub; pure Core runtimes use the generic pair gateway."""

    url = "/api/joulina_chromium_bridge/plugin_sync"
    name = "api:joulina_chromium_bridge:plugin_sync"
    requires_auth = False
    cors_allowed = True

    def __init__(self, hass) -> None:
        self.hass = hass

    async def post(self, request: web.Request) -> web.Response:
        try:
            payload = await request.json()
            pairing_id = str(payload.get("pairing_id") or "")
            origin = str(payload.get("origin") or "")
            extension_version = str(payload.get("extension_version") or "")
            if not pairing_id or not origin:
                raise ValueError("pairing details are required")
            await call_bridge_module(
                self.hass,
                "heartbeat_pairing",
                {
                    "pairing_id": pairing_id,
                    "origin": origin,
                    "extension_version": extension_version,
                },
            )
            events = payload.get("events")
            if isinstance(events, list):
                await call_bridge_module(
                    self.hass,
                    "plugin_diagnostics",
                    {
                        "pairing_id": pairing_id,
                        "origin": origin,
                        "extension_version": extension_version,
                        "events": events[-50:],
                    },
                )
            release = await self.hass.async_add_executor_job(_plugin_release)
            result = {
                "ok": True,
                "version": extension_version,
                "latest_version": release["version"],
                "update_available": extension_version != release["version"],
                "filename": release["filename"],
                "sha256": release["sha256"],
            }
            if payload.get("action") == "download" and result["update_available"]:
                plugin_path = Path(__file__).parent / "plugin" / release["filename"]
                data = await self.hass.async_add_executor_job(plugin_path.read_bytes)
                result["data"] = base64.b64encode(data).decode("ascii")
            return web.json_response(result, headers={"Cache-Control": "no-store"})
        except (OSError, ValueError, KeyError, HomeAssistantError, zipfile.BadZipFile):
            return web.json_response(
                {"ok": False, "error": "plugin_sync_failed"},
                status=403,
                headers={"Cache-Control": "no-store"},
            )


class PluginPairView(HomeAssistantView):
    """Consume one Bridge add-on pairing token from the separately installed plugin."""

    url = "/api/joulina_chromium_bridge/plugin_pair"
    name = "api:joulina_chromium_bridge:plugin_pair"
    requires_auth = False
    cors_allowed = True

    def __init__(self, hass) -> None:
        self.hass = hass

    async def post(self, request: web.Request) -> web.Response:
        try:
            payload = await request.json()
            await call_bridge_module(
                self.hass, "consume_pairing", {"token": str(payload.get("token") or "")}
            )
            return web.json_response(
                {"paired": True},
                headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"},
            )
        except (ValueError, HomeAssistantError):
            return web.json_response(
                {"error": "expired_or_invalid_pairing"},
                status=403,
                headers={"Access-Control-Allow-Origin": "*", "Cache-Control": "no-store"},
            )


async def async_setup(hass, config: dict[str, Any]) -> bool:
    """Register the Bridge management panel and pairing service."""
    hass.http.register_view(PluginPairView(hass))
    hass.http.register_view(PluginSyncView(hass))

    async def create_pairing(call) -> dict[str, Any]:
        return await call_bridge_module(hass, "create_pairing")

    async def start_browser_session(call) -> dict[str, Any]:
        request = call.data.get("request")
        if not isinstance(request, dict):
            raise HomeAssistantError("Browser session request is required")
        return await call_bridge_module(
            hass, "start_browser_session", {"request": request}
        )

    async def download_plugin(call) -> dict[str, Any]:
        plugin_path = Path(__file__).parent / "plugin" / "JoulinaChromiumPlugin.zip"
        try:
            payload = await hass.async_add_executor_job(plugin_path.read_bytes)
        except OSError as err:
            raise HomeAssistantError("Bridge plugin package is unavailable") from err
        return {
            "filename": plugin_path.name,
            "data": base64.b64encode(payload).decode("ascii"),
        }

    if not hass.services.has_service(DOMAIN, "download_plugin"):
        async_register_admin_service(
            hass,
            DOMAIN,
            "download_plugin",
            download_plugin,
            supports_response=SupportsResponse.ONLY,
        )
    if not hass.services.has_service(DOMAIN, "create_pairing"):
        async_register_admin_service(
            hass,
            DOMAIN,
            "create_pairing",
            create_pairing,
            supports_response=SupportsResponse.ONLY,
        )
    if not hass.services.has_service(DOMAIN, "start_browser_session"):
        async_register_admin_service(
            hass,
            DOMAIN,
            "start_browser_session",
            start_browser_session,
            schema=vol.Schema({vol.Required("request"): dict}),
            supports_response=SupportsResponse.ONLY,
        )

    await async_register_panel(
        hass,
        frontend_url_path="joulina-chromium-bridge",
        webcomponent_name="joulina-chromium-bridge",
        sidebar_title="Chromium Bridge",
        sidebar_icon="mdi:google-chrome",
        module_url="/joulina_app_store/core-ui/apps/joulina_chromium_bridge/bridge.js",
        config_panel_domain=DOMAIN,
        require_admin=True,
    )
    return True


async def async_setup_entry(hass, entry) -> bool:
    """Keep configuration in the Core-managed add-on adapter."""
    return True
