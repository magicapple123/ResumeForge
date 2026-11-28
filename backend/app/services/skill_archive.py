# SPDX-License-Identifier: Apache-2.0
"""技能包的解包与解析（组装层）。

技能有三种形态：单独一份提示词（``.md``）、自制格式的压缩包（提示词 + 若干知识文件）、
以及 **Agent Skills 标准包**（``<name>/SKILL.md`` + ``references/`` ``assets/`` ``scripts/``）。

``data_backup.extract_database`` 的做法不能直接照搬：它只读**固定成员名**，一旦放开到
任意成员就必须补上它不需要的防护——成员数量、**单成员解压后的大小**（否则是 zip bomb
敞口）、压缩比、扩展名白名单、加密成员。这里把这些补齐，并保持不用 ``extractall``。

路径校验、后缀分类与"最多几层目录"在 :mod:`skill_members`（三条来路共用的唯一实现），
本模块负责读取归档、挑提示词、解析 frontmatter 并定名。

## 安全红线：``scripts/`` 只存不执行

标准包允许带脚本，而本应用没有沙箱。所以脚本**只落库存档、永远不执行**，导入时用
warning 明说（``ParsedSkill.warnings`` 会显示在界面上）。读取脚本内容也只是为了存档，
不解析、不 import、不写进系统提示。

## 二进制：跳过而不是报错

图片、字体等二进制不进数据库（``MAX_SKILL_FILE_CHARS`` 是**字符数**，二进制没有意义），
按后缀判定为"非文本"的成员**跳过并记 warning**。
"""

from __future__ import annotations

import io
import logging
import tarfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath

from ..schemas.skill import (
    MAX_SKILL_FILE_CHARS,
    MAX_SKILL_FILES,
    MAX_SKILL_PROMPT_CHARS,
    MAX_SKILL_TOTAL_FILE_CHARS,
)
from .skill_frontmatter import Frontmatter, parse_frontmatter
from .skill_members import (
    MAX_MEMBER_DEPTH,
    SCRIPT_SUFFIXES,
    TEXT_SUFFIXES,
    SkillImportError,
    is_script_path,
    plan_members,
)

logger = logging.getLogger(__name__)

# 上限**只有一份真源**：与工作台新建/编辑共用 schemas.skill 的常量（T14）。
# 导入曾经自带一套 200k/50 的上限，于是"工作台挡住的技能包，用 ZIP 又能导进来"——
# 两条入口必须受同一约束，否则收紧上限只是把旁路留下。
# 压缩比上限：正常文本压缩比在 10 倍上下，超过这个量级基本可以断定是 zip bomb。
MAX_COMPRESSION_RATIO = 120
PROMPT_MEMBER_NAMES = ("SKILL.md", "skill.md", "README.md")
MAX_NAME_CHARS = 64
MAX_DESCRIPTION_CHARS = 255
# 压缩包条目数硬上限（含被跳过的二进制）：只用来挡"几万个成员"这类撑爆内存的形态，
# 与"最多 10 个文件"是两个不同的口径。
MAX_ARCHIVE_MEMBERS = 200


@dataclass
class ParsedSkill:
    name: str
    description: str
    prompt: str
    source_name: str
    files: list[tuple[str, str]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    # 标准包 frontmatter 的 ``license``（读到就显示，没有则提示"未声明"；不阻断导入）。
    license: str = ""

    @property
    def script_paths(self) -> list[str]:
        """只存档不执行的脚本路径（界面据此标注）。"""
        return [path for path, _ in self.files if is_script_path(path)]


@dataclass
class ArchiveMembers:
    """一次解包的结果：保留的文件、脚本、跳过的二进制，以及被剥掉的顶层目录。"""

    files: list[tuple[str, str]] = field(default_factory=list)
    scripts: list[tuple[str, str]] = field(default_factory=list)
    skipped: list[str] = field(default_factory=list)
    prefix: str = ""


def _decode(raw: bytes, label: str) -> str:
    try:
        # utf-8-sig 能顺带吃掉 BOM。
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise SkillImportError(f"{label} 不是 UTF-8 文本") from exc


def _check_declared_size(path: str, declared: int) -> None:
    """先按声明的大小卡一道，避免把 zip bomb 读进内存。"""
    if declared > MAX_SKILL_FILE_CHARS * 4:
        raise SkillImportError(f"{path} 过大，单个文件不能超过 {MAX_SKILL_FILE_CHARS} 个字符")


def _read_limited(handle, path: str) -> bytes:
    """只读到上限 + 1 字节：真实的超大成员不会被整个读进内存。"""
    raw = handle.read(MAX_SKILL_FILE_CHARS * 4 + 1)
    if len(raw) > MAX_SKILL_FILE_CHARS * 4:
        raise SkillImportError(f"{path} 过大，单个文件不能超过 {MAX_SKILL_FILE_CHARS} 个字符")
    return raw


def _text_of(raw: bytes, path: str, total: int) -> tuple[str, int]:
    """解出文本并累加总长度（合计上限才是真正约束上下文/备份体积的那条）。"""
    content = _decode(raw, path)
    if len(content) > MAX_SKILL_FILE_CHARS:
        raise SkillImportError(f"{path} 过大，单个文件不能超过 {MAX_SKILL_FILE_CHARS} 个字符")
    total += len(content)
    if total > MAX_SKILL_TOTAL_FILE_CHARS:
        raise SkillImportError(
            f"技能包总长度超过 {MAX_SKILL_TOTAL_FILE_CHARS:,} 个字符，请拆分后再导入"
        )
    return content, total


def _collect_zip(archive: zipfile.ZipFile) -> ArchiveMembers:
    infos = [info for info in archive.infolist() if not info.is_dir()]
    if not infos:
        raise SkillImportError("技能包是空的")
    if len(infos) > MAX_ARCHIVE_MEMBERS:
        raise SkillImportError(f"技能包里的条目过多（{len(infos)} 个），已拒绝导入")

    plan = plan_members([info.filename for info in infos])
    members = ArchiveMembers(prefix=plan.prefix, skipped=plan.skipped)
    total = 0
    for index, path, kind in plan.entries:
        info = infos[index]
        if info.flag_bits & 0x1:
            raise SkillImportError(f"技能包里包含加密文件，无法读取：{info.filename}")
        _check_declared_size(path, info.file_size)
        ratio = info.file_size / max(info.compress_size, 1)
        if info.compress_size and ratio > MAX_COMPRESSION_RATIO:
            raise SkillImportError(f"{path} 的压缩比异常，已拒绝导入")
        with archive.open(info) as handle:
            raw = _read_limited(handle, path)
        content, total = _text_of(raw, path, total)
        target = members.scripts if kind == "script" else members.files
        target.append((path, content))
    return members


def _collect_tar(archive: tarfile.TarFile) -> ArchiveMembers:
    """读 ``.tar.gz``（GitHub tarball 的形态）：只读成员，不落盘。"""
    infos = [info for info in archive.getmembers() if info.isfile()]
    if not infos:
        raise SkillImportError("技能包里是空的")
    if len(infos) > MAX_ARCHIVE_MEMBERS:
        raise SkillImportError(f"技能包里的条目过多（{len(infos)} 个），已拒绝导入")

    plan = plan_members([info.name for info in infos])
    members = ArchiveMembers(prefix=plan.prefix, skipped=plan.skipped)
    total = 0
    for index, path, kind in plan.entries:
        info = infos[index]
        _check_declared_size(path, info.size)
        handle = archive.extractfile(info)
        if handle is None:  # 读不出内容（权限/链接成员）：跳过而不是让整包失败
            members.skipped.append(path)
            continue
        with handle:
            raw = _read_limited(handle, path)
        content, total = _text_of(raw, path, total)
        target = members.scripts if kind == "script" else members.files
        target.append((path, content))
    return members


def _short_list(items: list[str], limit: int = 3) -> str:
    """警告里最多列 3 项，其余折成"等 N 个"，避免一行警告刷屏。"""
    head = "、".join(items[:limit])
    if len(items) <= limit:
        return head
    return f"{head} 等 {len(items)} 个"


def _member_warnings(members: ArchiveMembers) -> list[str]:
    warnings: list[str] = []
    if members.skipped:
        warnings.append(
            f"已跳过 {len(members.skipped)} 个非文本文件（图片/字体等二进制不进数据库）："
            f"{_short_list(members.skipped)}"
        )
    if members.scripts:
        paths = [path for path, _ in members.scripts]
        warnings.append(
            f"scripts 里的 {len(paths)} 个脚本已保存但不会执行（本应用不运行技能里的代码）："
            f"{_short_list(paths)}"
        )
    return warnings


def _ordered(rest: list[tuple[str, str]], members: ArchiveMembers) -> list[tuple[str, str]]:
    """知识文件在前、脚本在后：界面上先看到资料，脚本永远排在末尾。"""
    scripts = {path for path, _ in members.scripts}
    head = [(p, c) for p, c in rest if p not in scripts]
    tail = [(p, c) for p, c in rest if p in scripts]
    return head + tail


def _pick_prompt(members: ArchiveMembers) -> tuple[str, list[tuple[str, str]]]:
    """选出作为提示词的那份，其余视为知识文件。"""
    files = members.files + members.scripts
    for preferred in PROMPT_MEMBER_NAMES:
        for path, content in files:
            if "/" in path:
                continue
            if path.lower() == preferred.lower():
                return content, _ordered([(p, c) for p, c in files if p != path], members)
    markdown = [(p, c) for p, c in files if p.lower().endswith(".md")]
    if len(markdown) == 1:
        path, content = markdown[0]
        return content, _ordered([(p, c) for p, c in files if p != path], members)
    raise SkillImportError(
        "技能包里需要有且只有一份提示词：请把它命名为 SKILL.md，"
        "或让包里只保留一份 .md 文件"
    )


def _resolve_name(meta: Frontmatter, dir_name: str, source_name: str, warnings: list[str]) -> str:
    """决定技能名。

    标准要求 ``name`` 是小写连字符且与目录同名。这里**在不一致时只提示、不改名、不拒绝**：
    绝大多数中文技能包的 ``name`` 是自然语言（"面试模拟官"），回退成目录名或压缩包文件名
    反而丢掉作者写下的名字，而硬拒会让这些包完全导不进来。只有真的缺名字时才回退。
    """
    name = meta.text("name").strip()
    if not name:
        fallback = dir_name or PurePosixPath(source_name).stem
        if not fallback:
            raise SkillImportError("技能缺少名称：请在提示词顶部用 frontmatter 写明 name")
        warnings.append("提示词没有 frontmatter 的 name，已用文件名作为技能名称")
        return fallback
    if dir_name and name.casefold() != dir_name.casefold():
        warnings.append(
            f"技能名称「{name}」与所在目录名「{dir_name}」不一致"
            "（Agent Skills 标准要求两者同名），本次按 frontmatter 的名称导入"
        )
    return name


def _validate_name(name: str) -> None:
    if not name.strip():
        raise SkillImportError("技能缺少名称：请在提示词顶部用 frontmatter 写明 name")
    if len(name) > MAX_NAME_CHARS:
        raise SkillImportError(f"技能名称不能超过 {MAX_NAME_CHARS} 个字符")


def _validate_prompt(prompt: str) -> None:
    if not prompt.strip():
        raise SkillImportError("技能提示词是空的")
    if len(prompt) > MAX_SKILL_PROMPT_CHARS:
        raise SkillImportError(
            f"技能提示词不能超过 {MAX_SKILL_PROMPT_CHARS:,} 个字符，请精简后再导入"
        )


def _finish(
    meta: Frontmatter,
    members: ArchiveMembers,
    *,
    source_name: str,
    prompt: str,
    rest: list[tuple[str, str]],
) -> ParsedSkill:
    """收口：拼警告、定名称、校验长度。"""
    warnings = list(meta.warnings) + _member_warnings(members)
    name = _resolve_name(meta, members.prefix, source_name, warnings)
    _validate_name(name)
    _validate_prompt(prompt)
    description = meta.text("description").strip()
    if len(description) > MAX_DESCRIPTION_CHARS:
        description = description[:MAX_DESCRIPTION_CHARS]
        warnings.append(f"description 超过 {MAX_DESCRIPTION_CHARS} 个字符，已截断")
    # ``allowed-tools`` 只存不生效：本应用的工具权限是会话级的，技能无法收窄权限。
    return ParsedSkill(
        name=name,
        description=description,
        prompt=prompt,
        source_name=source_name,
        files=list(rest),
        warnings=warnings,
        license=meta.text("license").strip(),
    )


def parse_markdown_text(text: str, *, source_name: str) -> ParsedSkill:
    """解析一份 .md 正文（本地导入与 URL 安装共用）。"""
    if len(text) > MAX_SKILL_FILE_CHARS:
        raise SkillImportError(f"技能提示词文件不能超过 {MAX_SKILL_FILE_CHARS:,} 个字符")
    meta, body = parse_frontmatter(text)
    return _finish(meta, ArchiveMembers(), source_name=source_name, prompt=body, rest=[])


def parse_markdown_skill(path: Path, source_name: str | None = None) -> ParsedSkill:
    """导入单独一份 .md：只有提示词，没有知识文件。

    ``source_name`` 是使用者看到的原始文件名。上传时请求体是裸字节，落盘的临时文件只能用
    随机名，所以名字必须由调用方传进来——否则"用文件名作为技能名称"会退化成随机 UUID。
    """
    display_name = source_name or path.name
    return parse_markdown_text(_decode(path.read_bytes(), display_name), source_name=display_name)


def parse_members(members: ArchiveMembers, source_name: str) -> ParsedSkill:
    """把已解包、已校验的成员组装成一个技能（zip / tar 共用这一条出口）。"""
    prompt_text, rest = _pick_prompt(members)
    meta, body = parse_frontmatter(prompt_text)
    return _finish(meta, members, source_name=source_name, prompt=body, rest=rest)


def build_from_members(
    pairs: list[tuple[str, bytes]],
    *,
    source_name: str,
    skipped: list[str] | None = None,
) -> ParsedSkill:
    """从已读取的成员（路径 → 原始字节）组装技能。

    与 zip 导入走**同一套**校验与组装（``plan_members`` / ``parse_members``），差别只在
    字节从哪来：本地文件、内存里的 zip，还是网络下载的 tar.gz。``skipped`` 是调用方已经
    判定并跳过的二进制（它们不会被读进内存）。
    """
    plan = plan_members([name for name, _ in pairs])
    members = ArchiveMembers(prefix=plan.prefix, skipped=list(skipped or []) + plan.skipped)
    total = 0
    for index, path, kind in plan.entries:
        content, total = _text_of(pairs[index][1], path, total)
        target = members.scripts if kind == "script" else members.files
        target.append((path, content))
    return parse_members(members, source_name)


def read_archive_members(data: bytes, *, source_name: str) -> ArchiveMembers:
    """按魔数分流读取 zip / tar.gz 的成员（安装链路复用，不落盘）。"""
    if data[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                return _collect_zip(archive)
        except zipfile.BadZipFile as exc:
            raise SkillImportError("技能包不是有效的压缩文件") from exc
    if data[:2] == b"\x1f\x8b":
        try:
            with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
                return _collect_tar(archive)
        except tarfile.TarError as exc:
            raise SkillImportError(f"{source_name} 不是有效的 tar.gz 压缩包") from exc
    raise SkillImportError("技能包不是有效的压缩文件（只支持 .zip 或 .tar.gz）")


def parse_bundle(data: bytes, *, source_name: str) -> ParsedSkill:
    """从内存里的压缩包字节直接解析（安装链路用）。"""
    return parse_members(read_archive_members(data, source_name=source_name), source_name)


def parse_zip_skill(path: Path, source_name: str | None = None) -> ParsedSkill:
    """导入一个技能包：一份提示词 + 若干知识文件。"""
    return parse_bundle(path.read_bytes(), source_name=source_name or path.name)


__all__ = [
    "MAX_ARCHIVE_MEMBERS",
    "MAX_COMPRESSION_RATIO",
    "MAX_MEMBER_DEPTH",
    "MAX_SKILL_FILES",
    "ArchiveMembers",
    "ParsedSkill",
    "SCRIPT_SUFFIXES",
    "SkillImportError",
    "TEXT_SUFFIXES",
    "build_from_members",
    "is_script_path",
    "parse_bundle",
    "parse_markdown_skill",
    "parse_markdown_text",
    "parse_members",
    "parse_zip_skill",
    "read_archive_members",
]
