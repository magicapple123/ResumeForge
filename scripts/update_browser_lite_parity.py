#!/usr/bin/env python3
# SPDX-License-Identifier: Apache-2.0
"""Browser Lite <-> desktop parity registry guard.

The registry at ``docs/browser-lite-parity.json`` records, for each Lite module,
which desktop source areas it adapts, which browser sources implement it, which
tests prove the mapping, and a fingerprint of the desktop sources reviewed.

Run ``--write`` after reviewing a desktop change and updating the browser side.
CI / pytest run with ``--check`` (default). A desktop edit without a refreshed
fingerprint fails the guard so a missing browser adaptation cannot slip in.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT / "docs" / "browser-lite-parity.json"
NAV = "frontend/src/browser/v3/shell/nav.ts"
BROWSER_APP = "frontend/src/browser/BrowserApp.tsx"
DESKTOP_ROUTES = "frontend/src/appRoutes.tsx"
EXPECTED_NAV = ["/", "/jobs", "/resumes", "/profile", "/interview", "/ai", "/settings"]
REQUIRED_FINGERPRINT_IDS = {
    "shell",
    "home",
    "jobs",
    "resumes",
    "profile",
    "interview",
    "ai",
    "settings",
    "data-core",
    "mobile-pwa",
}
_IGNORED_PARTS = {"__pycache__", ".pytest_cache", "node_modules", "dist", "dist-browser"}
_IGNORED_SUFFIXES = (".pyc", ".pyo", ".snap")


def _glob_files(root: Path, pattern: str) -> list[Path]:
    """Expand a repo-relative glob (supports ``**``), returning sorted files only."""
    base = root / pattern
    candidates: list[Path] = []
    if any(char in pattern for char in "*?["):
        try:
            # ``dir/**`` semantics differ across Python versions; always ask for files.
            glob_pattern = f"{pattern}/*" if pattern.endswith("/**") else pattern
            candidates = [path for path in root.glob(glob_pattern) if path.is_file()]
        except (ValueError, IndexError):
            # Path.glob raises for absolute patterns; fall back to direct check.
            candidates = [base] if base.is_file() else []
    elif base.is_file():
        candidates = [base]
    result = []
    for path in candidates:
        rel_parts = path.relative_to(root).parts
        if any(part in _IGNORED_PARTS for part in rel_parts):
            continue
        if path.name.endswith(_IGNORED_SUFFIXES):
            continue
        result.append(path)
    return sorted(set(result))


def collect_files(root: Path, patterns: list[str]) -> list[Path]:
    files: set[Path] = set()
    for pattern in patterns:
        files.update(_glob_files(root, pattern))
    # Explicit POSIX-codepoint ordering: Path ordering is case-folded on Windows and
    # case-sensitive on Linux, so mixed-case filenames (RemindersCard.tsx vs
    # reminderPopupSurface.css) produced a different digest on CI than locally.
    return sorted(files, key=lambda path: path.relative_to(root).as_posix())


def hash_files(root: Path, files: list[Path]) -> str:
    digest = hashlib.sha256()
    for path in files:
        rel = path.relative_to(root).as_posix().encode("utf-8")
        digest.update(rel)
        digest.update(b"\0")
        # Normalize line endings so the reviewed fingerprint is identical on a Windows
        # working tree (core.autocrlf=true) and a Linux/macOS LF checkout.
        digest.update(path.read_bytes().replace(b"\r\n", b"\n"))
        digest.update(b"\0")
    return digest.hexdigest()


def production_files(root: Path, patterns: list[str]) -> list[Path]:
    """Desktop fingerprint ignores test files and generated snapshots."""
    return [
        path
        for path in collect_files(root, patterns)
        if ".test." not in path.name and "__tests__" not in path.parts
    ]


def compute_fingerprints(registry: dict, root: Path = ROOT) -> dict[str, str]:
    result: dict[str, str] = {}
    for feature in registry.get("features", []):
        result[feature["id"]] = hash_files(
            root, production_files(root, feature.get("desktopGlobs", []))
        )
    return result


def _nav_routes(root: Path) -> list[str]:
    text = (root / NAV).read_text(encoding="utf-8")
    marker = "export const NAV: V3NavItem[] = ["
    if marker not in text:
        raise ValueError("NAV declaration not found in nav.ts")
    block = text.split(marker, 1)[1].split("];", 1)[0]
    routes: list[str] = []
    for line in block.splitlines():
        if 'item("' in line:
            routes.append(line.split('item("', 1)[1].split('"', 1)[0])
    return routes


def _browser_routes(root: Path) -> set[str]:
    text = (root / BROWSER_APP).read_text(encoding="utf-8")
    routes: set[str] = set()
    if re.search(r"<Route\s+index\b", text):
        routes.add("/")
    for match in re.finditer(r'<Route\s+path="([^"]+)"', text):
        path = match.group(1)
        routes.add("/" if path == "/" else (path if path == "*" else f"/{path}"))
    return routes


def _desktop_routes(root: Path) -> set[str]:
    text = (root / DESKTOP_ROUTES).read_text(encoding="utf-8")
    return set(re.findall(r'<Route\s+path="([^"]+)"', text))


def validate(registry: dict, root: Path = ROOT) -> list[str]:
    """Return human-readable violations; an empty list means the mapping is in sync."""
    errors: list[str] = []
    if registry.get("schema") != 1:
        errors.append("registry schema 必须是 1")
    features = registry.get("features", [])
    ids = [item.get("id") for item in features]
    if len(ids) != len(set(ids)):
        errors.append("features 存在重复 id")
    missing_ids = REQUIRED_FINGERPRINT_IDS - set(ids)
    if missing_ids:
        errors.append(f"缺少必备功能登记：{sorted(missing_ids)}")

    try:
        nav = _nav_routes(root)
    except ValueError as exc:
        errors.append(str(exc))
        nav = []
    if nav != EXPECTED_NAV:
        errors.append(f"nav.ts 一级导航必须严格等于 {EXPECTED_NAV}，实际 {nav}")
    nav_text = (root / NAV).read_text(encoding="utf-8")
    if (
        "export const DESKTOP_ONLY: Record<string, [string, string, string, string, string]> = {};"
        not in nav_text
    ):
        errors.append("DESKTOP_ONLY 必须为空，轻量版不得保留仅桌面版占位按钮")

    expected_browser_routes = set(registry.get("browserRoutes", []))
    actual_browser_routes = _browser_routes(root)
    if actual_browser_routes != expected_browser_routes:
        errors.append(
            f"BrowserApp 路由与登记表不一致：多 {sorted(actual_browser_routes - expected_browser_routes)}，"
            f"少 {sorted(expected_browser_routes - actual_browser_routes)}"
        )

    route_entries = [item for item in features if item.get("route")]
    registered_routes = [item["route"] for item in route_entries]
    if sorted(registered_routes) != sorted(EXPECTED_NAV):
        errors.append(f"登记表 route 条目必须一一覆盖七个一级模块，实际 {registered_routes}")

    declared_desktop = set(registry.get("excludedDesktopRoutes", {}))
    for item in route_entries:
        declared_desktop.update(item.get("desktopRoutes", []))
    actual_desktop = _desktop_routes(root)
    if actual_desktop != declared_desktop:
        errors.append(
            "桌面路由未完整登记：未登记 "
            f"{sorted(actual_desktop - declared_desktop)}，陈旧登记 {sorted(declared_desktop - actual_desktop)}"
        )
    browser_only = set(registry.get("browserOnlyRoutes", []))
    if not browser_only.issubset(expected_browser_routes):
        errors.append(
            f"browserOnlyRoutes 必须属于浏览器路由：{sorted(browser_only - expected_browser_routes)}"
        )
    if browser_only & actual_desktop:
        errors.append(
            f"browserOnlyRoutes 不应与桌面路由重叠：{sorted(browser_only & actual_desktop)}"
        )
    for item in route_entries:
        if item.get("route") in browser_only and item.get("desktopRoutes"):
            errors.append(f"[{item.get('id')}] 浏览器特有路由不应声明 desktopRoutes")
        if item.get("route") not in browser_only and item.get("desktopRoutes") != [
            item.get("route")
        ]:
            errors.append(f"[{item.get('id')}] 桌面对应路由必须是且仅是 {item.get('route')}")
    for route in EXPECTED_NAV:
        if route not in browser_only and route not in actual_desktop:
            errors.append(f"桌面路由中不存在对应模块 {route} 却未在 browserOnlyRoutes 说明")

    fingerprints = compute_fingerprints(registry, root)
    for feature in features:
        fid = feature.get("id", "<unknown>")
        desktop_files = production_files(root, feature.get("desktopGlobs", []))
        browser_files = collect_files(root, feature.get("browserGlobs", []))
        test_files = collect_files(root, feature.get("testGlobs", []))
        if not desktop_files:
            errors.append(f"[{fid}] desktopGlobs 未匹配到任何桌面源码")
        if not browser_files:
            errors.append(f"[{fid}] browserGlobs 未匹配到任何浏览器实现")
        if not test_files:
            errors.append(f"[{fid}] testGlobs 未匹配到任何兼容性/回归测试")
        recorded = feature.get("desktopFingerprint", "")
        actual = fingerprints.get(fid, "")
        if not recorded:
            errors.append(f"[{fid}] 缺少 desktopFingerprint，请审核后运行 --write")
        elif recorded != actual:
            errors.append(
                f"[{fid}] 桌面源码已变化且浏览器适配尚未重新审核："
                "请更新对应浏览器实现/测试，再运行 scripts/update_browser_lite_parity.py --write"
            )
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="刷新登记表中的桌面源码指纹")
    parser.add_argument("--check", action="store_true", help="校验登记表（默认行为）")
    parser.add_argument("--registry", type=Path, default=REGISTRY)
    args = parser.parse_args(argv)
    registry = json.loads(args.registry.read_text(encoding="utf-8"))
    if args.write:
        fingerprints = compute_fingerprints(registry)
        for feature in registry["features"]:
            feature["desktopFingerprint"] = fingerprints.get(feature["id"], "")
        args.registry.write_text(
            json.dumps(registry, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
        print(f"updated {len(fingerprints)} desktop fingerprints")
    errors = validate(registry)
    if errors:
        print("browser-lite-parity FAILED:")
        for error in errors:
            print(f"  - {error}")
        return 1
    print(
        f"browser-lite-parity OK：{len(registry['features'])} 个功能映射，"
        f"{len(registry['excludedDesktopRoutes'])} 个桌面独占路由已登记"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
