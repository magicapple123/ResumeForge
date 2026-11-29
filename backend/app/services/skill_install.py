# SPDX-License-Identifier: Apache-2.0
"""从链接 / GitHub 安装技能包（#25）。

## 为什么单独成模块

下载、SSRF 校验、归档分流与候选扫描是**出网**逻辑，而 `skill_archive` 是纯粹的字节
解析。分开之后，档案层可以被本地导入与网络安装共用，出网层的安全策略也只有一处。

## 安全边界（照抄 `page_reader` 的口径，不新开绕行通道）

- 只允许 ``http``/``https``；**每一跳**（含首跳与每一次重定向）都过
  :func:`app.services.search.page_reader.is_public_http_url`——回环、私网、链路本地、
  CGNAT、IPv4-mapped 与非常规端口在发出请求**之前**就被拒绝。地址段判定只有一份实现
  （`services/net_policy.py`），本模块不写第二套。
- **不自动跟随重定向**（``follow_redirects=False``），手动跟 **≤3 跳**，每跳重新判定：
  公网地址 302 到内网时，第二个请求根本不会发出。
- 上限：响应体 **20 MB**（超了立即中止，不读满）；连接/读取各 **10 s**。所有请求走
  `services/net_client.build_client`（尊重用户的代理设置），不直接构造 ``httpx.Client``。
- GitHub 只支持**公开**仓库：本应用没有凭据存储，``codeload`` 对私有仓库返回 404，
  这里如实报错而不是假装能装。
- 已知边界与 `page_reader` 完全一致：**不做 DNS 绑定校验**，校验那一刻解析到的地址与
  httpx 建连时再解析的地址之间存在时间窗（DNS rebinding / TOCTOU）。彻底收口需要自建
  传输层，对"本地单用户、安装是显式动作"的场景收益不成比例。

## 安装的是不可信内容

技能正文进系统提示（与"用户主动导入"同一信任级别），``files`` 视为资料，``scripts``
**永远只存不执行**（见 `skill_archive` 的模块说明）。
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable
from dataclasses import dataclass
from time import monotonic
from urllib.parse import quote, urlsplit

import httpx

from .net_client import build_client
from .search.page_reader import is_public_http_url
from .skill_archive import (
    ParsedSkill,
    SkillImportError,
    build_from_members,
    parse_markdown_text,
)
from .skill_install_members import read_members
from .skill_members import SkillSourceTooLarge

logger = logging.getLogger(__name__)

# 下载上限：标准技能包是纯文本，几百 KB 已经很大；20 MB 给带资源的大包留足余量，
# 同时把"一个链接吃掉整台机器的内存/磁盘"挡在外面。
MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024
# 连接与读取各 10 s；写与连接池复用同量级即可（本模块只发 GET）。
DOWNLOAD_TIMEOUT = httpx.Timeout(connect=10.0, read=10.0, write=10.0, pool=10.0)
# 单次下载的总截止时限（秒）：线程池里的请求取消不掉，逐 chunk 检查这个截止时间；
# 与上面的分段超时不冲突——分段超时防单段卡死，这个兜底整包不会无限挂着。
DOWNLOAD_DEADLINE_SECONDS = 90
# 手动重定向上限：首跳 + 至多 3 次跟随（与 page_reader 同一数字）。
MAX_REDIRECTS = 3
# 一个仓库里最多列多少个候选技能；超出时提示"先精简仓库"，避免一次渲染上百行。
MAX_CANDIDATES = 20
# 候选技能的 SKILL.md 最多在一层目录里找几层（标准包是 <name>/SKILL.md，两层封顶）。
MAX_SKILL_DEPTH = 3
GITHUB_TARBALL_HOST = "codeload.github.com"
_HEADERS = {
    "User-Agent": "ResumeForge/0.8 (+local career assistant; skill install)",
    "Accept": "*/*",
}
_REPO_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")
_REF_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$")
_ZIP_TYPES = frozenset(
    {"application/zip", "application/x-zip-compressed", "application/octet-stream"}
)
_MARKDOWN_TYPES = frozenset({"text/markdown", "text/x-markdown", "text/plain"})


class UnsupportedSkillSource(SkillImportError):
    """内容类型不认识（映射成 415）。"""

    status_code = 415


class SkillSourceUnavailable(SkillImportError):
    """下载阶段网络不可用（超时 / 连接被拒 / 代理故障，映射成 502）。"""

    status_code = 502


class SkillSourceTimeout(SkillImportError):
    """下载超过总截止时限（映射成 504）。"""

    status_code = 504


@dataclass
class DownloadedBundle:
    """一次下载的结果：字节、判定出的归档形态，以及给人看的来源标签。"""

    data: bytes
    kind: str  # "zip" | "tar" | "markdown"
    label: str


@dataclass
class SkillCandidate:
    """仓库/压缩包里的一个候选技能（用户勾选后才导入）。"""

    path: str
    name: str
    description: str
    license: str
    file_count: int
    # 只读展示：让用户知道这个候选里带了脚本（会更醒目地提示"不会执行"）。
    scripts: int = 0
    # 主文件被跳过或解析失败：置灰不可装，``blocked_reason`` 说明原因。
    blocked: bool = False
    blocked_reason: str = ""


def default_client_factory(url: str) -> httpx.Client:
    """按目标地址建客户端（走代理设置、禁自动重定向）。测试注入自己的工厂。"""
    return build_client(url=url, follow_redirects=False, timeout=DOWNLOAD_TIMEOUT, headers=_HEADERS)


def _ensure_public(url: str) -> None:
    """每一跳都调一次的公网校验。判定实现不在本模块（见模块 docstring）。"""
    if is_public_http_url(url):
        return
    raise SkillImportError("只能从公网地址安装技能：本机、内网、云元数据地址与非常规端口一律拒绝")


def _read_body(response: httpx.Response, deadline: float | None = None) -> bytes:
    """读响应体并卡住 20 MB 上限（超了立即中止，不把整个流读进内存）。

    ``deadline`` 是本次下载的总截止时刻（``monotonic`` 时钟）：线程池里的请求取消不掉，
    只能在每个 chunk 之间主动检查，超时按 504 中止。
    """
    declared = response.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_DOWNLOAD_BYTES:
        raise SkillSourceTooLarge(
            f"技能包超过 {MAX_DOWNLOAD_BYTES // (1024 * 1024)} MB 上限，已拒绝下载"
        )
    chunks: list[bytes] = []
    total = 0
    for chunk in response.iter_bytes():
        if deadline is not None and monotonic() >= deadline:
            raise SkillSourceTimeout(
                f"下载超过 {DOWNLOAD_DEADLINE_SECONDS} 秒时限，已中止；可稍后重试或检查代理设置"
            )
        total += len(chunk)
        if total > MAX_DOWNLOAD_BYTES:
            raise SkillSourceTooLarge(
                f"技能包超过 {MAX_DOWNLOAD_BYTES // (1024 * 1024)} MB 上限，已拒绝下载"
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _network_error(exc: httpx.HTTPError) -> SkillImportError:
    """把 httpx 出网异常翻成带指引的 502；按类型给不同的下一步提示。"""
    if isinstance(exc, httpx.TimeoutException):
        return SkillSourceUnavailable(
            "下载超时：连接或读取响应过慢，请稍后重试；若系统代理不稳定可检查代理设置"
        )
    if isinstance(exc, httpx.ProxyError):
        return SkillSourceUnavailable("代理不可用：请检查系统代理设置后再试")
    if isinstance(exc, httpx.ConnectError):
        return SkillSourceUnavailable("无法连接到下载地址：请确认链接可公开访问，或检查网络与代理设置")
    return SkillSourceUnavailable("下载失败：网络异常，请稍后重试")


def _kind_from_response(url: str, content_type: str, data: bytes) -> str:
    """按魔数 → content-type → 扩展名分流；都不认识就是 415。"""
    if data[:4] == b"PK\x03\x04":
        return "zip"
    if data[:2] == b"\x1f\x8b":
        return "tar"
    lowered = content_type.split(";")[0].strip().lower()
    path = urlsplit(url).path.lower()
    if lowered in _MARKDOWN_TYPES or path.endswith(".md"):
        return "markdown"
    if lowered in _ZIP_TYPES and path.endswith(".zip"):
        return "zip"
    raise UnsupportedSkillSource("只支持 .md 提示词、.zip 或 .tar.gz 技能包")


def download(
    url: str,
    *,
    client_factory: Callable[[str], httpx.Client] = default_client_factory,
    deadline: float | None = None,
):
    """下载一个技能来源；手动跟随重定向且**每一跳**重新做公网校验。"""
    current = url.strip()
    if not current:
        raise SkillImportError("请填写技能包的下载地址")
    if deadline is None:
        deadline = monotonic() + DOWNLOAD_DEADLINE_SECONDS
    for _hop in range(MAX_REDIRECTS + 1):
        if monotonic() >= deadline:
            raise SkillSourceTimeout(
                f"下载超过 {DOWNLOAD_DEADLINE_SECONDS} 秒时限，已中止；可稍后重试或检查代理设置"
            )
        _ensure_public(current)
        try:
            with client_factory(current) as client, client.stream("GET", current) as response:
                if response.is_redirect:
                    location = response.headers.get("location", "")
                    if not location:
                        raise SkillImportError("下载地址返回了空的重定向，已中止")
                    # 相对地址按当前 URL 解析；下一跳会重新判定是不是公网。
                    current = str(response.url.join(location))
                    continue
                if response.status_code == 404:
                    raise SkillImportError("下载地址不存在（404）；请确认链接可公开访问")
                if response.status_code != 200:
                    raise SkillImportError(f"下载失败：服务返回 {response.status_code}")
                data = _read_body(response, deadline)
                content_type = response.headers.get("content-type", "")
        except httpx.HTTPError as exc:
            raise _network_error(exc) from exc
        if not data:
            raise SkillImportError("下载到的内容是空的")
        kind = _kind_from_response(current, content_type, data)
        logger.info("技能包下载完成 kind=%s bytes=%s", kind, len(data))
        return DownloadedBundle(data=data, kind=kind, label=current)
    raise SkillImportError(f"重定向超过 {MAX_REDIRECTS} 跳上限，已中止")


def github_tarball_url(repo: str, ref: str | None = None) -> str:
    """把 ``owner/repo[@ref]`` 翻成 codeload 的 tarball 地址（主机固定，无 SSRF 面）。"""
    cleaned_repo = (repo or "").strip().strip("/")
    if not _REPO_RE.match(cleaned_repo):
        raise SkillImportError("仓库要写成 owner/repo 的形式")
    target_ref = (ref or "").strip() or "HEAD"
    if not _REF_RE.match(target_ref) or ".." in target_ref:
        raise SkillImportError("分支/标签名不合法")
    # ref 里的 / 是合法的（feature/x），只编码危险字符。
    return f"https://{GITHUB_TARBALL_HOST}/{cleaned_repo}/tar.gz/{quote(target_ref, safe='/._-')}"


def download_github(
    repo: str,
    ref: str | None = None,
    *,
    client_factory: Callable[[str], httpx.Client] = default_client_factory,
) -> DownloadedBundle:
    """下载 GitHub 仓库的 tarball。**只支持公开仓库**（没有凭据存储）。"""
    url = github_tarball_url(repo, ref)
    try:
        return download(url, client_factory=client_factory)
    except SkillImportError as exc:
        # codeload 对私有/不存在的仓库统一回 404：如实说明"只支持公开仓库"。
        if "404" in str(exc):
            raise SkillImportError(
                "下载失败（404）：仓库不存在，或者是私有仓库——本应用只支持公开仓库"
            ) from exc
        raise


def _skill_dirs(names: list[str]) -> list[str]:
    """找出所有 ``SKILL.md`` 所在的目录（深度 ≤ ``MAX_SKILL_DEPTH``）。"""
    found: list[str] = []
    for name in names:
        parts = [part for part in name.split("/") if part]
        if not parts or parts[-1].lower() != "skill.md":
            continue
        directory = "/".join(parts[:-1])
        if len(parts) - 1 > MAX_SKILL_DEPTH:
            continue
        if directory not in found:
            found.append(directory)
    return found


def _short_list(paths: list[str], limit: int = 3) -> str:
    """警告里最多列 3 项，其余折成"等 N 个"，避免一行警告刷屏。"""
    head = "、".join(paths[:limit])
    if len(paths) <= limit:
        return head
    return f"{head} 等 {len(paths)} 个"


def _skipped_warnings(skipped: list[tuple[str, str]]) -> list[str]:
    """被跳过成员的边界提示（随候选清单一起回给界面）。"""
    if not skipped:
        return []
    return [f"已跳过 {len(skipped)} 个无法读取的成员：{_short_list([p for p, _ in skipped])}"]


def list_candidates(bundle: DownloadedBundle) -> tuple[list[SkillCandidate], list[str]]:
    """列出压缩包里的候选技能；返回 ``(候选, 边界警告)``。

    一个仓库常有多个技能，不无脑全导。主文件被跳过（超限 / 读不出）的候选标 ``blocked``，
    不连坐其余候选。
    """
    if bundle.kind == "markdown":
        parsed = parse_markdown_text(_decode(bundle.data), source_name=_label_name(bundle.label))
        return [
            SkillCandidate(
                path="",
                name=parsed.name,
                description=parsed.description,
                license=parsed.license,
                file_count=0,
            )
        ], []
    kept, skipped = read_members(bundle.data, bundle.kind)
    skipped_map = {path.lower(): reason for path, reason in skipped}
    all_names = [name for name, _ in kept] + [path for path, _ in skipped]
    dirs = _skill_dirs(all_names)
    if not dirs:
        if skipped:
            raise SkillImportError("这个包里的 SKILL.md 都因超限或文件类型不被接受而被跳过，请精简后再试")
        raise SkillImportError(
            f"这个包里没有找到 SKILL.md：已查找根目录与最深 {MAX_SKILL_DEPTH} 层的 */SKILL.md"
        )
    # 边界警告只统计最终入选候选目录下被跳过的成员；包根目录或其他目录里的二进制不连坐。
    selected_skipped = [
        (path, reason)
        for path, reason in skipped
        if any(path.startswith(f"{directory}/") for directory in dirs)
    ]
    warnings = _skipped_warnings(selected_skipped)
    candidates: list[SkillCandidate] = []
    for directory in dirs[:MAX_CANDIDATES]:
        main_file = f"{directory}/SKILL.md"
        blocked_reason = skipped_map.get(main_file.lower())
        if blocked_reason is not None:
            # 主文件被跳过：候选置灰，其余成员不纳入可装范围。
            candidates.append(
                SkillCandidate(
                    path=directory,
                    name=directory.rsplit("/", 1)[-1] or _label_name(bundle.label),
                    description="",
                    license="",
                    file_count=0,
                    blocked=True,
                    blocked_reason=blocked_reason,
                )
            )
            continue
        members = _select(kept, directory)
        if not members:
            continue
        try:
            parsed = build_from_members(members, source_name=_label_name(bundle.label))
        except SkillImportError as exc:
            # 单个候选坏掉不该让整次安装失败：说明原因，其余候选照常可选。
            logger.info("候选技能解析失败 path=%s 原因=%s", directory, exc)
            candidates.append(
                SkillCandidate(
                    path=directory,
                    name=directory.rsplit("/", 1)[-1] or _label_name(bundle.label),
                    description="",
                    license="",
                    file_count=len(members),
                    blocked=True,
                    blocked_reason=str(exc),
                )
            )
            continue
        candidates.append(
            SkillCandidate(
                path=directory,
                name=parsed.name,
                description=parsed.description,
                license=parsed.license,
                file_count=len(parsed.files),
                scripts=len(parsed.script_paths),
            )
        )
    if not candidates:
        raise SkillImportError("压缩包里的 SKILL.md 都解析不出可用技能")
    return candidates, warnings


def _select(kept: list[tuple[str, bytes]], directory: str) -> list[tuple[str, bytes]]:
    """取出某个候选目录下的成员，并把目录前缀剥掉（后续按相对路径校验）。"""
    prefix = f"{directory}/" if directory else ""
    selected: list[tuple[str, bytes]] = []
    for name, raw in kept:
        if not name.startswith(prefix):
            continue
        selected.append((name[len(prefix) :], raw))
    return selected


def _decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise SkillImportError("技能包不是 UTF-8 文本") from exc


def _label_name(label: str) -> str:
    """从 URL / tarball 地址里取一个可读名字（``.../x.md`` → ``x.md``）。"""
    tail = urlsplit(label).path.rstrip("/").rsplit("/", 1)[-1]
    return tail or "downloaded-skill"


def install_candidate(bundle: DownloadedBundle, path: str) -> ParsedSkill:
    """导入用户选中的候选；``path`` 必须是候选列表里出现过的目录。"""
    source_name = _label_name(bundle.label)
    if bundle.kind == "markdown":
        if path:
            raise SkillImportError("单个 .md 文件没有可选的子技能")
        return parse_markdown_text(_decode(bundle.data), source_name=source_name)
    kept, skipped = read_members(bundle.data, bundle.kind)
    dirs = _skill_dirs([name for name, _ in kept])
    if path not in dirs:
        raise SkillImportError("选的技能不在这个包里，请重新列出候选")
    members = _select(kept, path)
    # 边界警告同样只统计选中目录下被跳过的成员，包根目录的二进制不连坐。
    selected_skipped = [
        item_path for item_path, _ in skipped if item_path.startswith(f"{path}/")
    ]
    return build_from_members(
        members, source_name=source_name, skipped=selected_skipped
    )


def license_warning(license_text: str) -> str | None:
    """许可证提示（不阻断导入）：读到就显示，没有则提醒自行确认授权。"""
    if license_text.strip():
        return None
    return "这个技能包未声明许可证，请自行确认授权后再使用"


__all__ = [
    "DOWNLOAD_DEADLINE_SECONDS",
    "DOWNLOAD_TIMEOUT",
    "DownloadedBundle",
    "MAX_CANDIDATES",
    "MAX_DOWNLOAD_BYTES",
    "MAX_REDIRECTS",
    "MAX_SKILL_DEPTH",
    "SkillCandidate",
    "SkillImportError",
    "SkillSourceTimeout",
    "SkillSourceTooLarge",
    "SkillSourceUnavailable",
    "UnsupportedSkillSource",
    "default_client_factory",
    "download",
    "download_github",
    "github_tarball_url",
    "install_candidate",
    "license_warning",
    "list_candidates",
    "read_members",
]
