# SPDX-License-Identifier: Apache-2.0
"""CI guard: desktop <-> ResumeForge Lite browser parity registry.

Companion to ``scripts/update_browser_lite_parity.py``. Fails when a desktop
change was not reviewed against the browser adaptation (fingerprint drift), when
a Lite module loses its implementation/tests, or when a removed/added route is
not explicitly accounted for. Reverse tests prove each failure mode goes red.
"""

from __future__ import annotations

import copy
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "update_browser_lite_parity.py"
REGISTRY_PATH = ROOT / "docs" / "browser-lite-parity.json"


def _load_module():
    spec = importlib.util.spec_from_file_location("browser_lite_parity", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


parity = _load_module()


def _registry() -> dict:
    return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))


def _feature(registry: dict, fid: str) -> dict:
    return next(item for item in registry["features"] if item["id"] == fid)


def test_registry_passes_and_covers_required_modules() -> None:
    registry = _registry()
    assert parity.validate(registry) == []
    ids = {item["id"] for item in registry["features"]}
    assert ids >= parity.REQUIRED_FINGERPRINT_IDS
    routes = {item["route"] for item in registry["features"] if item.get("route")}
    assert routes == set(parity.EXPECTED_NAV)


def test_cli_fails_on_desktop_fingerprint_drift_and_recovers(tmp_path: Path) -> None:
    registry = _registry()
    _feature(registry, "jobs")["desktopFingerprint"] = "0" * 64
    tampered = tmp_path / "tampered.json"
    tampered.write_text(json.dumps(registry, ensure_ascii=False), encoding="utf-8")
    assert parity.main(["--registry", str(tampered)]) == 1
    _feature(registry, "jobs")["desktopFingerprint"] = parity.compute_fingerprints(registry)["jobs"]
    tampered.write_text(json.dumps(registry, ensure_ascii=False), encoding="utf-8")
    assert parity.main(["--registry", str(tampered)]) == 0


def test_missing_browser_implementation_or_test_is_detected() -> None:
    registry = _registry()
    broken = copy.deepcopy(registry)
    _feature(broken, "interview")["browserGlobs"] = ["frontend/src/browser/does-not-exist/**"]
    errors = parity.validate(broken)
    assert any("[interview] browserGlobs" in item for item in errors)

    broken = copy.deepcopy(registry)
    _feature(broken, "settings")["testGlobs"] = ["frontend/src/browser/does-not-exist/*.test.*"]
    errors = parity.validate(broken)
    assert any("[settings] testGlobs" in item for item in errors)


def test_unregistered_desktop_route_and_removed_browser_route_are_detected() -> None:
    broken = _registry()
    broken["excludedDesktopRoutes"].pop("/mail")
    errors = parity.validate(broken)
    assert any("桌面路由未完整登记" in item and "/mail" in item for item in errors)

    broken = _registry()
    broken["browserRoutes"].append("/tracker")
    errors = parity.validate(broken)
    assert any("BrowserApp 路由与登记表不一致" in item and "/tracker" in item for item in errors)

    broken = _registry()
    broken["browserOnlyRoutes"] = ["/tracker"]
    errors = parity.validate(broken)
    assert any("browserOnlyRoutes 必须属于浏览器路由" in item for item in errors)


def test_fingerprint_covers_production_desktop_sources_only() -> None:
    registry = _registry()
    feature = _feature(registry, "home")
    production = parity.production_files(ROOT, feature["desktopGlobs"])
    every = parity.collect_files(ROOT, feature["desktopGlobs"])
    assert production
    assert all(".test." not in path.name for path in production)
    assert len(production) <= len(every)
    assert parity.hash_files(ROOT, production) == feature["desktopFingerprint"]


if __name__ == "__main__":  # pragma: no cover - manual invocation helper
    sys.exit(parity.main())
