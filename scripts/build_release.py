"""Build and validate the Joulina Chromium Bridge release archive."""

from __future__ import annotations

import hashlib
import json
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components" / "joulina_chromium_bridge"
PLUGIN_SOURCES = (
    "manifest.json",
    "uuid.js",
    "background.js",
    "connect.html",
    "connect.js",
    "popup.html",
    "popup.js",
    "permission.html",
    "permission.js",
    "ha-bridge.js",
)


def validate_versions() -> str:
    """Check release versions; the plugin has its own, as users reload it by hand."""
    addon_manifest = json.loads((COMPONENT / "manifest.json").read_text(encoding="utf-8-sig"))
    app_manifest = json.loads((ROOT / "joulina-app.json").read_text(encoding="utf-8-sig"))
    versions = {
        str(addon_manifest.get("version") or ""),
        str(app_manifest.get("version") or ""),
    }
    if len(versions) != 1 or "" in versions:
        raise RuntimeError(f"Bridge version mismatch: add-on/app={sorted(versions)}")
    return versions.pop()


def build_plugin() -> None:
    validate_versions()
    plugin_manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8-sig"))
    version = str(plugin_manifest.get("version") or "")
    plugin_dir = COMPONENT / "plugin"
    plugin_dir.mkdir(parents=True, exist_ok=True)
    target = plugin_dir / "JoulinaChromiumPlugin.zip"
    target.unlink(missing_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for relative in PLUGIN_SOURCES:
            archive.write(ROOT / relative, relative)
    with zipfile.ZipFile(target) as archive:
        packaged = json.loads(archive.read("manifest.json").decode("utf-8-sig"))
    if not version or str(packaged.get("version") or "") != version:
        raise RuntimeError("Packaged plugin version does not match its source manifest")


def validate_component() -> dict:
    manifest = json.loads((COMPONENT / "manifest.json").read_text(encoding="utf-8-sig"))
    modules = manifest.get("joulina", {}).get("modules", [])
    for module in modules:
        entrypoint = COMPONENT / module["entrypoint"]
        if not entrypoint.is_file():
            raise RuntimeError(f"Missing module entrypoint: {module['entrypoint']}")
    plugin = COMPONENT / manifest["joulina"]["assets"]["plugin"]
    if not plugin.is_file():
        raise RuntimeError("Missing browser plugin archive")
    return manifest


def build_addon() -> Path:
    target = COMPONENT / "JoulinaChromiumBridge.zip"
    checksum = COMPONENT / "SHA256SUMS"
    target.unlink(missing_ok=True)
    checksum.unlink(missing_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(COMPONENT.rglob("*")):
            relative = path.relative_to(COMPONENT)
            if not path.is_file() or relative.name in {target.name, checksum.name}:
                continue
            if "__pycache__" in relative.parts or relative.suffix == ".pyc":
                continue
            archive.write(path, relative.as_posix())
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    checksum.write_text(f"{digest}  {target.name}\n", encoding="ascii")
    with zipfile.ZipFile(target) as archive:
        names = set(archive.namelist())
        manifest = json.loads(archive.read("manifest.json").decode("utf-8-sig"))
        for module in manifest["joulina"].get("modules", []):
            if module["entrypoint"] not in names:
                raise RuntimeError(f"Archive missing module entrypoint: {module['entrypoint']}")
    return target


def main() -> int:
    build_plugin()
    validate_component()
    archive = build_addon()
    print(archive)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
