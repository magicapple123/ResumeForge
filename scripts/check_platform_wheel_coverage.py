#!/usr/bin/env python3
"""平台 wheel 覆盖守卫：锁里每个包都必须在全部发行平台上提供预编译 wheel。

发行平台矩阵（5 个）与解释器窗口（3.11–3.13）写死在 `TARGETS` /
`DEFAULT_PYTHON_VERSIONS` 里，是本仓库的发行契约，不是这台机器的实际环境。

判定顺序（顺序错了就会假绿，不要重排）：

  (a) 解析 lock：`name==version ; marker` + `--hash` + `# via` 块，一律交给
      `packaging.requirements.Requirement`，**marker 必须保留**。
  (b) 清单/锁同步断言（纯离线）：清单每个 pin 都要在锁里同版本；锁里
      `# via -r requirements.txt` 声称的直达集合必须是清单的子集。不满足就 exit 1
      并提示「清单与锁不同步，请重跑 uv pip compile」。
  (c) 按**目标平台显式构造** marker 环境再求值（5 平台 × 3 版本各求一遍）；
      marker 为假 → 该平台本来就不要求覆盖。
  (d) 取包元数据（PyPI JSON 可缓存；离线单测用 `--metadata-source dir:<path>`）。
  (e) 判定"存在本目标可用的 wheel"：interpreter/abi 与 platform tag 都要过；
      只有 sdist 不算。

退出码：`0` 全绿 / `1` 依赖真不满足 / `2` 基础设施失败（网络、解析、包查不到）。
`2` 与 `1` 的文案严格区分：`1` 是"人要改依赖"，`2` 是"守卫自己没跑成"。后者既不能
当成通过，也不能当成依赖问题上报。

## 八条假绿陷阱（工程师必须知道，否则下次会误改）

1. **宿主求值**：在 Windows 上跑 `--targets macos-*` 时 `sys_platform` 仍是 `win32`。
   只有按目标显式构造 marker 环境才对；否则 `uvloop` 那种 `sys_platform != 'win32'`
   的 marker 会被整条跳过，macOS 缺 wheel 也看不出来。
2. **漏写 `--only-binary=:all:`**：pip 允许回落源码包，"能装"被误认为"有 wheel"。
3. **只看"有 wheel"不看 tag**：`cryptography` 的 macOS 产物只有 `arm64`，
   "有 wheel"不等于"有 x86_64 wheel"——这正是 Intel macOS 停发的根因。
4. **macOS uplevel 判 `<= (14, 0)`，不是越新越好**：`macosx_15_0_*` 在 macOS 14 上
   装不了；`macosx_11_0_arm64` / `macosx_10_13_x86_64` 才是可用。
5. **manylinux 有 glibc 上限**：`manylinux_2_34_*` 在 glibc 2.31 上装不了；
   `musllinux_*` 和裸 `linux_*` 都不是 glibc 产物。
6. **marker 必须按目标求值**：全当真会把 Windows 拖红，全当假会把 macOS 放过。
7. **改了清单没重锁会假绿**：锁没动、清单加了个新 pin，闭包变了守卫没看见——
   所以 (b) 是硬断言。
8. **不许 grep 全仓找证据**：`desktop/payload/**` 是生成目录，里面有陈旧副本，
   grep 到的不等于发行包里真正装的那份。

真实 macOS x64 的最终证明只有 CI 的 `macos-15-intel` 作业
（`.github/workflows/platform-wheels-native.yml`）；本脚本证明的是"标签推理正确"。
"""

from __future__ import annotations

import argparse
import dataclasses
import datetime as dt
import json
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

try:
    from packaging.markers import Marker
    from packaging.requirements import InvalidRequirement, Requirement
    from packaging.utils import InvalidWheelFilename, canonicalize_name, parse_wheel_filename
except ImportError:  # pragma: no cover - 依赖齐全时不走这里
    # 保命：裸 traceback 的退出码是 1，会被读成"依赖真不满足"。缺依赖是守卫
    # 自己没跑成（退出码 2），必须在这里就地把它变成可区分的那种失败。
    sys.stderr.write(
        "[platform-wheels] 守卫自身没跑成（不是依赖问题）：当前解释器没有 packaging。\n"
        "[platform-wheels] 换一个装了 packaging 的解释器，或先跑 "
        "`python -m pip install packaging`。退出码 2。\n"
    )
    raise SystemExit(2) from None

EXIT_OK, EXIT_UNSATISFIED, EXIT_INFRA = 0, 1, 2
PROG = "platform-wheels"

DEFAULT_PYTHON_VERSIONS = ("3.11", "3.12", "3.13")
PYPI_JSON_URL = "https://pypi.org/pypi/{name}/{version}/json"
GLIBC_CEILING = (2, 31)
MACOS_UPLEVEL_CEILING = (14, 0)
REPO_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_LOCK = REPO_ROOT / "backend" / "requirements.runtime.lock.txt"
DEFAULT_MANIFEST = REPO_ROOT / "backend" / "requirements.txt"


class GuardInfrastructureError(RuntimeError):
    """守卫自身没跑成（网络、解析、包查不到）。对应退出码 2，不是依赖问题。"""


@dataclasses.dataclass(frozen=True)
class Target:
    """一个发行平台。marker 环境与 wheel tag 判定都以它为准。"""

    key: str
    label: str
    platform_system: str
    sys_platform: str
    os_name: str
    platform_machine: str
    macos_arch: tuple[str, ...] = ()
    linux_arch: tuple[str, ...] = ()


TARGETS: tuple[Target, ...] = (
    Target("windows-x64", "Windows 10/11 x64", "Windows", "win32", "nt", "AMD64"),
    Target(
        "macos-arm64",
        "macOS 14+ arm64",
        "Darwin",
        "darwin",
        "posix",
        "arm64",
        macos_arch=("arm64", "universal2"),
    ),
    Target(
        "macos-x86_64",
        "macOS 14+ x86_64",
        "Darwin",
        "darwin",
        "posix",
        "x86_64",
        macos_arch=("x86_64", "intel", "universal2"),
    ),
    Target(
        "linux-x86_64",
        "Linux x86_64 (glibc>=2.31)",
        "Linux",
        "linux",
        "posix",
        "x86_64",
        linux_arch=("x86_64",),
    ),
    Target(
        "linux-aarch64",
        "Linux aarch64 (glibc>=2.31)",
        "Linux",
        "linux",
        "posix",
        "aarch64",
        linux_arch=("aarch64",),
    ),
)
TARGETS_BY_KEY = {target.key: target for target in TARGETS}


@dataclasses.dataclass(frozen=True)
class LockedPackage:
    """锁里的一条 pin。`marker` 保留原始文本，求值在 (c) 步按目标做。"""

    name: str
    version: str
    marker: str
    via: tuple[str, ...]
    hash_count: int

    @property
    def is_direct(self) -> bool:
        return any(via.strip() == "-r requirements.txt" for via in self.via)


_CP_INTERPRETER_RE = re.compile(r"cp(\d)(\d+)")
_MACOS_PLATFORM_RE = re.compile(r"macosx_(\d+)_(\d+)_([a-z0-9_]+)")
_MANYLINUX_PLATFORM_RE = re.compile(r"manylinux_(\d+)_(\d+)_(.+)")
_MANYLINUX_ALIASES = {"manylinux1": (2, 5), "manylinux2010": (2, 12), "manylinux2014": (2, 17)}


# --------------------------------------------------------------------------
# (a) 解析 lock / 清单
# --------------------------------------------------------------------------


def _parse_pin_line(header: str, line_no: int) -> tuple[Requirement, str]:
    """把 `name==version ; marker` 解析成 Requirement，并取出精确版本。"""
    try:
        requirement = Requirement(header)
    except InvalidRequirement as exc:
        raise GuardInfrastructureError(
            f"锁文件第 {line_no} 行无法解析：{header!r}（{exc}）"
        ) from exc
    pins = [spec for spec in requirement.specifier if spec.operator in ("==", "===")]
    if len(pins) != 1:
        raise GuardInfrastructureError(
            f"锁文件第 {line_no} 行不是单条精确 pin（要求 name==version）：{header!r}"
        )
    return requirement, pins[0].version


def parse_lock(lock_path: Path) -> list[LockedPackage]:
    """解析 uv 生成的锁文件。marker 与 `# via` 都保留下来，不丢信息。"""
    try:
        text = lock_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise GuardInfrastructureError(f"锁文件读取失败：{lock_path}（{exc}）") from exc

    packages: list[LockedPackage] = []
    header = ""
    version = ""
    marker = ""
    via: list[str] = []
    hash_count = 0
    in_via_block = False

    def flush() -> None:
        if not header:
            return
        packages.append(
            LockedPackage(
                name=canonicalize_name(header),
                version=version,
                marker=marker,
                via=tuple(via),
                hash_count=hash_count,
            )
        )

    for line_no, raw in enumerate(text.splitlines(), start=1):
        line = raw.rstrip()
        stripped = line.strip()
        if not stripped:
            in_via_block = False
            continue
        if line[0] not in " \t" and not stripped.startswith("#"):
            flush()
            # uv 把 marker 留在首行，尾随 `\` 只是续行标记，不是需求的一部分。
            logical = line[:-1].rstrip() if line.endswith("\\") else line
            requirement, version = _parse_pin_line(logical, line_no)
            header = requirement.name
            marker = str(requirement.marker) if requirement.marker else ""
            via, hash_count, in_via_block = [], 0, False
            continue
        if not stripped.startswith("#"):
            in_via_block = False
            if stripped.startswith("--hash"):
                hash_count += 1
            continue
        body = stripped.lstrip("#").strip()
        if body.startswith("via"):
            in_via_block = True
            tail = body[len("via") :].strip()
            if tail:
                via.append(tail)
        elif in_via_block and body:
            via.append(body)
        else:
            in_via_block = False

    flush()
    if not packages:
        raise GuardInfrastructureError(f"锁文件里没有任何 pin：{lock_path}")
    return packages


def parse_manifest(manifest_path: Path) -> list[Requirement]:
    """解析顶层清单（`requirements.txt`）。注释、空行与 `-r` 之类选项跳过。"""
    try:
        raw_lines = manifest_path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        raise GuardInfrastructureError(f"清单读取失败：{manifest_path}（{exc}）") from exc
    requirements: list[Requirement] = []
    for line_no, raw in enumerate(raw_lines, start=1):
        stripped = raw.strip()
        if not stripped or stripped.startswith(("#", "-")):
            continue
        try:
            requirements.append(Requirement(stripped))
        except InvalidRequirement as exc:
            raise GuardInfrastructureError(
                f"清单第 {line_no} 行无法解析：{stripped!r}（{exc}）"
            ) from exc
    return requirements


# --------------------------------------------------------------------------
# (b) 清单 / 锁同步断言（离线）
# --------------------------------------------------------------------------


def check_manifest_lock_sync(
    packages: list[LockedPackage], manifest: list[Requirement]
) -> tuple[list[str], list[str]]:
    """返回 (problems, notices)。problems 非空 → exit 1（清单与锁不同步）。

    两侧互为子集就等价于集合相等。唯一的放宽：清单 pin 了、锁却把它标注成纯传递
    （`# via fastapi` 而不是 `# via -r requirements.txt`）时，因为解析出的版本一致、
    落盘的包集合不变，只记 NOTICE 不判红——那是注记陈旧，不是安装结果不同。
    两个真正有害的方向都会红：清单多 pin（锁里没有）、锁声称直达但清单没 pin。
    """
    problems: list[str] = []
    notices: list[str] = []
    locked = {package.name: package for package in packages}

    for requirement in manifest:
        name = canonicalize_name(requirement.name)
        spec = next((s for s in requirement.specifier if s.operator in ("==", "===")), None)
        if spec is None:
            problems.append(f"清单里的 {name} 不是精确 pin（需要 ==version）")
            continue
        package = locked.get(name)
        if package is None:
            problems.append(f"清单 pin 了 {name}=={spec.version}，锁里根本没有这个包")
            continue
        if package.version != spec.version:
            problems.append(
                f"清单 {name}=={spec.version} 与锁 {name}=={package.version} 版本不一致"
            )
        if not package.is_direct:
            notices.append(
                f"{name}=={spec.version} 在清单里是直达依赖，锁标注成纯传递"
                f"（# via {', '.join(package.via) or '未标注'}）；版本一致，安装结果不变"
            )

    manifest_names = {canonicalize_name(requirement.name) for requirement in manifest}
    for package in packages:
        if package.is_direct and package.name not in manifest_names:
            problems.append(
                f"锁声称 {package.name}=={package.version} 来自 -r requirements.txt，"
                "清单里却没有这个 pin"
            )
    return problems, notices


# --------------------------------------------------------------------------
# (c) 按目标平台求值 marker
# --------------------------------------------------------------------------


def build_marker_environment(target: Target, python_version: str) -> dict[str, str]:
    """按**目标平台**构造 marker 环境，绝不回落到宿主（陷阱 1）。"""
    major, minor = (int(part) for part in python_version.split("."))
    return {
        "implementation_name": "cpython",
        "implementation_version": f"{major}.{minor}.0",
        "os_name": target.os_name,
        "platform_machine": target.platform_machine,
        "platform_release": "",
        "platform_system": target.platform_system,
        "platform_version": "",
        "platform_python_implementation": "CPython",
        "python_full_version": f"{major}.{minor}.0",
        "python_version": f"{major}.{minor}",
        "sys_platform": target.sys_platform,
    }


def marker_applies(package: LockedPackage, target: Target, python_version: str) -> bool:
    """marker 为真才要求该平台有 wheel；没有 marker 就是无条件要求。"""
    if not package.marker:
        return True
    return Marker(package.marker).evaluate(build_marker_environment(target, python_version))


# --------------------------------------------------------------------------
# (e) wheel tag 判定
# --------------------------------------------------------------------------


def _interpreter_matches(interpreter: str, abi: str, major: int, minor: int) -> bool:
    """interpreter/abi 是否适配目标 CPython。`pp3*` 一律不算（只发 CPython）。"""
    if interpreter.startswith("pp"):
        return False
    if interpreter == "py3":
        return True
    match = _CP_INTERPRETER_RE.fullmatch(interpreter)
    if match is None:
        return False
    tag_version = (int(match.group(1)), int(match.group(2)))
    if abi == "abi3":
        return tag_version <= (major, minor)  # abi3 向前兼容
    if abi in ("none", interpreter):
        return tag_version == (major, minor)
    return False


def _platform_matches(target: Target, platform: str) -> bool:
    """platform tag → 该目标能不能装。"""
    if platform == "any":
        # py3-none-any 这类纯 Python wheel 在任何发行平台都能装。
        return True
    if target.key == "windows-x64":
        return platform == "win_amd64"
    if target.macos_arch:
        match = _MACOS_PLATFORM_RE.fullmatch(platform)
        if match is None:
            return False
        uplevel = (int(match.group(1)), int(match.group(2)))
        return match.group(3) in target.macos_arch and uplevel <= MACOS_UPLEVEL_CEILING
    if target.linux_arch:
        alias = next((n for n in _MANYLINUX_ALIASES if platform.startswith(f"{n}_")), None)
        if alias is not None:
            arch = platform[len(alias) + 1 :]
            glibc = _MANYLINUX_ALIASES[alias]
            return arch in target.linux_arch and glibc <= GLIBC_CEILING
        match = _MANYLINUX_PLATFORM_RE.fullmatch(platform)
        if match is None:
            return False  # musllinux_* 与裸 linux_* 都不是 glibc 产物
        glibc = (int(match.group(1)), int(match.group(2)))
        return match.group(3) in target.linux_arch and glibc <= GLIBC_CEILING
    return False


def find_usable_wheel(filenames: list[str], target: Target, python_version: str) -> str | None:
    """返回第一个本目标可用的 wheel 文件名；没有就 None。"""
    major, minor = (int(part) for part in python_version.split("."))
    for filename in filenames:
        if not filename.endswith(".whl"):
            continue
        try:
            tags = parse_wheel_filename(filename)[-1]
        except (InvalidWheelFilename, ValueError) as exc:
            raise GuardInfrastructureError(f"wheel 文件名无法解析：{filename}（{exc}）") from exc
        for tag in tags:
            if _interpreter_matches(tag.interpreter, tag.abi, major, minor) and _platform_matches(
                target, tag.platform
            ):
                return filename
    return None


# --------------------------------------------------------------------------
# (d) 元数据
# --------------------------------------------------------------------------


def _read_json(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise GuardInfrastructureError(f"元数据文件读取失败：{path}（{exc}）") from exc


def _payload_filenames(payload: object, name: str, version: str) -> list[str]:
    """PyPI JSON → 发行文件名。被 yank 的文件 pip 不会装，先剔掉。"""
    if not isinstance(payload, dict):
        raise GuardInfrastructureError(f"元数据形状不对（期望 JSON 对象）：{name}=={version}")
    urls = payload.get("urls")
    if not isinstance(urls, list):
        raise GuardInfrastructureError(f"元数据缺少 urls 列表：{name}=={version}")
    return [
        entry["filename"]
        for entry in urls
        if isinstance(entry, dict)
        and isinstance(entry.get("filename"), str)
        and not entry.get("yanked")
    ]


def _fetch_pypi(url: str) -> bytes:
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            return response.read()
    except urllib.error.HTTPError as exc:
        raise GuardInfrastructureError(f"PyPI 查不到该版本（HTTP {exc.code}）：{url}") from exc
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise GuardInfrastructureError(f"PyPI 请求失败：{url}（{exc}）") from exc


def load_dist_filenames(name: str, version: str, source: str, cache_dir: Path | None) -> list[str]:
    """取某个 (name, version) 的发行文件名列表。`dir:<path>` 供离线单测使用。"""
    canonical = canonicalize_name(name)
    if source.startswith("dir:"):
        directory = Path(source[len("dir:") :])
        path = directory / f"{canonical}-{version}.json"
        if not path.is_file():
            raise GuardInfrastructureError(
                f"元数据目录里没有 {canonical}-{version}.json（--metadata-source dir:{directory}）"
            )
        return _payload_filenames(_read_json(path), name, version)
    if source != "pypi":
        raise GuardInfrastructureError(
            f"未知的 --metadata-source：{source}（只支持 pypi / dir:<path>）"
        )

    url = PYPI_JSON_URL.format(name=canonical, version=version)
    cache_path = (cache_dir / f"{canonical}-{version}.json") if cache_dir else None
    if cache_path is not None and cache_path.is_file():
        return _payload_filenames(_read_json(cache_path), name, version)

    raw = _fetch_pypi(url)
    if cache_path is not None:
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_bytes(raw)
        return _payload_filenames(_read_json(cache_path), name, version)
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise GuardInfrastructureError(f"PyPI 返回的不是合法 JSON：{url}（{exc}）") from exc
    return _payload_filenames(payload, name, version)


# --------------------------------------------------------------------------
# 汇总与报告
# --------------------------------------------------------------------------


@dataclasses.dataclass
class Failure:
    name: str
    version: str
    target: str
    python_versions: list[str]
    reason: str

    def render(self) -> str:
        return (
            f"RED {self.name}=={self.version} <- {self.target}"
            f"（python {','.join(self.python_versions)}）：{self.reason}"
        )


def _gap_reason(filenames: list[str], name: str, version: str) -> str:
    if not filenames:
        raise GuardInfrastructureError(f"{name}=={version} 的元数据里没有任何发行文件")
    wheels = [filename for filename in filenames if filename.endswith(".whl")]
    if not wheels:
        return "只有源码包，首次运行要编译器"
    return f"有 wheel 但本平台标签一个都不匹配（前 3 个：{', '.join(wheels[:3])}）"


def select_packages(
    packages: list[LockedPackage], changed_from: str | None, lock_path: Path
) -> list[LockedPackage]:
    """`--all` 全查；`--changed-from <ref>` 只查本次 diff 动到的包。"""
    if changed_from is None:
        return packages
    changed = _git_diff_names(changed_from, lock_path)
    return [package for package in packages if package.name in changed]


def _git_diff_names(git_ref: str, lock_path: Path) -> set[str]:
    try:
        result = subprocess.run(
            ["git", "diff", "--unified=0", git_ref, "--", str(lock_path)],
            capture_output=True,
            text=True,
            check=False,
            cwd=REPO_ROOT,
        )
    except OSError as exc:
        raise GuardInfrastructureError(
            f"git diff 无法执行（--changed-from {git_ref}）：{exc}"
        ) from exc
    if result.returncode != 0:
        raise GuardInfrastructureError(
            f"git diff --changed-from {git_ref} 失败：{result.stderr.strip() or result.returncode}"
        )
    changed: set[str] = set()
    for line in result.stdout.splitlines():
        if not line.startswith(("+", "-")) or line.startswith(("+++", "---")):
            continue
        match = re.match(r"^[+-]\s*(?P<name>[A-Za-z0-9][A-Za-z0-9._-]*)==", line)
        if match:
            changed.add(canonicalize_name(match.group("name")))
    return changed


def evaluate(
    packages: list[LockedPackage],
    targets: list[Target],
    python_versions: list[str],
    source: str,
    cache_dir: Path | None,
) -> tuple[list[Failure], dict[str, dict[str, int]]]:
    """逐包 × 目标 × 解释器求值。返回 (failures, 每格缺失包数矩阵)。"""
    matrix = {t.key: dict.fromkeys(python_versions, 0) for t in targets}
    gaps: dict[tuple[str, str], list[tuple[str, str]]] = {}

    for package in packages:
        cells = [
            (target, python_version)
            for target in targets
            for python_version in python_versions
            if marker_applies(package, target, python_version)
        ]
        if not cells:
            continue
        # 元数据每个包只取一次（原来放在解释器循环里会按 ×3 重复读盘）。
        filenames = load_dist_filenames(package.name, package.version, source, cache_dir)
        for target, python_version in cells:
            if find_usable_wheel(filenames, target, python_version) is not None:
                continue
            matrix[target.key][python_version] += 1
            gaps.setdefault((package.name, target.key), []).append(
                (python_version, _gap_reason(filenames, package.name, package.version))
            )

    failures = [
        Failure(
            name=name,
            version=next(p.version for p in packages if p.name == name),
            target=target_key,
            python_versions=[version for version, _ in entries],
            reason=entries[0][1],
        )
        for (name, target_key), entries in sorted(gaps.items())
    ]
    return failures, matrix


def render_matrix(matrix: dict[str, dict[str, int]], python_versions: list[str]) -> list[str]:
    lines = [
        f"[{PROG}] 发行平台矩阵（行=平台，列=Python；数字=该格缺 wheel 的包数）",
        f"{'平台':<26}" + "".join(f"{version:>8}" for version in python_versions),
    ]
    for target in TARGETS:
        if target.key in matrix:
            cells = "".join(f"{matrix[target.key][version]:>8}" for version in python_versions)
            lines.append(f"{target.label:<26}{cells}")
    return lines


def _write_report(
    json_path: Path,
    selected: list[LockedPackage],
    packages: list[LockedPackage],
    failures: list[Failure],
    matrix: dict[str, dict[str, int]],
    python_versions: list[str],
    targets: list[Target],
) -> None:
    report = {
        "generated_at": dt.datetime.now(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "python_versions": python_versions,
        "targets": [{"key": t.key, "label": t.label} for t in targets],
        "packages_in_lock": len(packages),
        "packages_checked": len(selected),
        "status": "fail" if failures else "pass",
        "failure_count": len(failures),
        "failures": [
            {
                "package": failure.name,
                "version": failure.version,
                "target": failure.target,
                "python_versions": failure.python_versions,
                "reason": failure.reason,
            }
            for failure in failures
        ],
        "matrix": matrix,
    }
    try:
        json_path.parent.mkdir(parents=True, exist_ok=True)
        json_path.write_text(
            json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
        )
    except OSError as exc:
        raise GuardInfrastructureError(f"报告写入失败：{json_path}（{exc}）") from exc


def _resolve_targets(spec: str) -> list[Target]:
    if spec == "all":
        return list(TARGETS)
    keys = [key.strip() for key in spec.split(",") if key.strip()]
    unknown = [key for key in keys if key not in TARGETS_BY_KEY]
    if unknown:
        raise GuardInfrastructureError(f"未知目标平台：{', '.join(unknown)}")
    return [TARGETS_BY_KEY[key] for key in keys]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog=PROG, description="发行平台 wheel 覆盖守卫")
    parser.add_argument("--lock", type=Path, help="锁文件（--print-matrix 之外必填）")
    parser.add_argument("--requirements", type=Path, help="顶层清单（--print-matrix 之外必填）")
    parser.add_argument(
        "--python-versions",
        default=",".join(DEFAULT_PYTHON_VERSIONS),
        help="解释器窗口，逗号分隔（默认 3.11,3.12,3.13）",
    )
    parser.add_argument(
        "--targets", default="all", help=f"目标平台，逗号分隔；all = 全部 {len(TARGETS)} 个"
    )
    parser.add_argument("--metadata-source", default="pypi", help="pypi 或 dir:<path>（离线单测）")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--all", action="store_true", help="检查锁里全部包")
    mode.add_argument("--changed-from", metavar="GIT_REF", help="只检查相对该 ref 变动过的包")
    parser.add_argument("--cache-dir", type=Path, default=None, help="PyPI JSON 缓存目录")
    parser.add_argument("--json", type=Path, default=None, help="把报告写到该路径")
    parser.add_argument("--print-matrix", action="store_true", help="打印 5 平台 × 3 版本矩阵")
    args = parser.parse_args(argv)

    try:
        python_versions = [v.strip() for v in args.python_versions.split(",") if v.strip()]
        if not python_versions:
            raise GuardInfrastructureError("--python-versions 为空")
        targets = _resolve_targets(args.targets)

        lock_path = args.lock or (DEFAULT_LOCK if args.print_matrix else None)
        manifest_path = args.requirements or (DEFAULT_MANIFEST if args.print_matrix else None)
        if lock_path is None or manifest_path is None:
            parser.error("--lock 与 --requirements 都是必需的（--print-matrix 除外）")
        if not args.all and args.changed_from is None and not args.print_matrix:
            parser.error("请指定 --all 或 --changed-from <git-ref>")

        cache_dir = args.cache_dir
        if cache_dir is None and args.metadata_source == "pypi":
            cache_dir = Path.home() / ".cache" / "rf-wheel-coverage"

        packages = parse_lock(lock_path)
        problems, notices = check_manifest_lock_sync(packages, parse_manifest(manifest_path))
        if problems:
            for problem in problems:
                print(f"[{PROG}] 清单与锁不同步：{problem}", file=sys.stderr)
            print(
                f"[{PROG}] 清单与锁不同步，请重跑 uv pip compile（退出码 {EXIT_UNSATISFIED}）",
                file=sys.stderr,
            )
            return EXIT_UNSATISFIED
        for notice in notices:
            print(f"[{PROG}] NOTICE {notice}", file=sys.stderr)

        selected = select_packages(packages, args.changed_from, lock_path)
        if not selected:
            print(f"[{PROG}] 本次变动没有触及任何 pin，跳过覆盖检查")
            return EXIT_OK

        failures, matrix = evaluate(
            selected, targets, python_versions, args.metadata_source, cache_dir
        )
        if args.print_matrix:
            for line in render_matrix(matrix, python_versions):
                print(line)

        print(
            f"[{PROG}] 检查 {len(selected)}/{len(packages)} 个包 × {len(targets)} 平台 "
            f"× {len(python_versions)} 个解释器（{','.join(python_versions)}）",
            flush=True,
        )
        if args.json is not None:
            _write_report(args.json, selected, packages, failures, matrix, python_versions, targets)

        if failures:
            for failure in failures:
                print(f"[{PROG}] {failure.render()}", file=sys.stderr, flush=True)
            print(
                f"[{PROG}] 失败 {len(failures)} 条：依赖真不满足，发行平台矩阵要求每个平台都有"
                f"预编译 wheel（退出码 {EXIT_UNSATISFIED}）",
                file=sys.stderr,
            )
            print(
                f"[{PROG}] 处置顺序：换版本 → 换等价实现 → 登记 allowlist（书面理由 + 到期日）",
                file=sys.stderr,
            )
            return EXIT_UNSATISFIED
        print(f"[{PROG}] 全绿：{len(targets)} 个发行平台都有预编译 wheel")
        return EXIT_OK
    except GuardInfrastructureError as exc:
        print(f"[{PROG}] 守卫自身没跑成（不是依赖问题）：{exc}", file=sys.stderr)
        print(
            f"[{PROG}] 基础设施失败，退出码 {EXIT_INFRA}；不要当成'通过'或'依赖不满足'",
            file=sys.stderr,
        )
        return EXIT_INFRA


if __name__ == "__main__":
    sys.exit(main())
