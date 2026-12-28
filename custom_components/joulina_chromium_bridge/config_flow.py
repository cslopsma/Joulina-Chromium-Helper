"""Zero-input config flow for the Joulina Chromium Bridge add-on."""

from __future__ import annotations

from homeassistant import config_entries

from . import DOMAIN


class JoulinaChromiumBridgeConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Create one Bridge add-on entry without additional user input."""

    VERSION = 1

    async def async_step_user(self, user_input=None):
        """Create the single add-on entry."""
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        return self.async_create_entry(title="Joulina Chromium Bridge", data={})
