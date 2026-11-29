# SPDX-License-Identifier: Apache-2.0
"""技能包成员：路径校验、后缀分类、目录计划。

**这三件事只有一份实现**，zip 导入、tar.gz（GitHub 安装）与内存字节三条来路共用：
同一份"什么算合法成员名"的判定散成三份，早晚会出现"压缩包能过、tarball 能穿"的分叉。

``SkillImportError`` 也定义在这里（``skill_archive`` 再导出，对外入口不变）：路径校验要
抛它，而它若留在解析模块就会与解析模块互相 import。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import PurePosixPath

from ..schemas.skill import MAX_SKILL_FILE_PATH_CHARS, MAX_SKILL_FILES

# 可存为**知识文件**的文本后缀（#24：从 .md/.txt 扩到常见的结构化文本）。
TEXT_SUFFIXES = (".md", ".txt", ".json", ".yaml", ".yml", ".csv")
# 只存档、**永不执行**的脚本后缀。收下来是为了包完整（用户能看懂包里有什么），
# 不是为了运行：本应用没有沙箱，执行外部脚本是明确的安全红线。
SCRIPT_SUFFIXES = (
    ".py",
    ".sh",
    ".bash",
    ".zsh",
    ".js",
    ".mjs",
    ".cjs",
    ".ts",
    ".rb",
    ".pl",
    ".ps1",
    ".bat",
    ".cmd",
    ".go",
    ".rs",
    ".java",
    ".php",
    ".lua",
)
# 脚本目录：标准包用 ``scripts/`` 收纳可执行内容，界面上据此标注"不会执行"。
SCRIPTS_DIRNAME = "scripts"
# 相对路径最多四段（``references/x.md``）；``references/deep/deep/x.md`` 拒绝。
MAX_MEMBER_DEPTH = 4


class SkillImportError(Exception):
    """面向使用者的错误，消息可直接展示。

    ``status_code`` 让调用方（导入 / 安装两个端点）不必各自维护一张异常到 HTTP 码的映射：
    尺寸超限是 413、类型不认识是 415，其余是 400。
    """

    status_code = 400


class SkillSourceTooLarge(SkillImportError):
    """下载或解压超出上限（映射成 413）。"""

    status_code = 413


def is_script_path(path: str) -> bool:
    """路径是否属于"只存档不执行"的脚本（``scripts/`` 下，或后缀是脚本）。"""
    normalized = path.replace("\\", "/").lower()
    if normalized.split("/")[0] == SCRIPTS_DIRNAME:
        return True
    return normalized.endswith(SCRIPT_SUFFIXES)


def member_kind(path: str) -> str | None:
    """按后缀分成 text / script / None（None = 按二进制跳过）。"""
    lowered = path.lower()
    if lowered.endswith(TEXT_SUFFIXES):
        return "text"
    if lowered.endswith(SCRIPT_SUFFIXES):
        return "script"
    return None


def member_parts(name: str) -> tuple[str, ...]:
    """规范化成员名成路径分量；空名、目录项、绝对路径、越级路径一律拒绝。"""
    candidate = name.replace("\\", "/").strip()
    if not candidate or candidate.endswith("/"):
        raise SkillImportError("技能包里包含空文件名或目录项")
    if candidate.startswith("/") or ":" in candidate:
        raise SkillImportError(f"技能包里包含绝对路径：{name}")
    parts = tuple(part for part in PurePosixPath(candidate).parts if part not in ("", "."))
    if not parts:
        raise SkillImportError("技能包里包含空文件名或目录项")
    if ".." in parts:
        raise SkillImportError(f"技能包里包含越级路径：{name}")
    return parts


def common_prefix(all_parts: list[tuple[str, ...]]) -> str:
    """所有成员共享同一个顶层目录时返回它，否则返回空串。

    标准包的压缩形态几乎总是 ``<name>/SKILL.md``；不剥这层的话"最多两层"会把
    ``<name>/references/x.md``（三层）判成过深，连标准包都导不进来。
    """
    if not all_parts or any(len(parts) < 2 for parts in all_parts):
        return ""
    first = all_parts[0][0]
    if all(parts[0] == first for parts in all_parts):
        return first
    return ""


def relative_path(parts: tuple[str, ...], prefix: str, original: str) -> str:
    """剥掉共同的顶层目录，并校验层级与长度。"""
    relative = parts[1:] if prefix and parts[0] == prefix else parts
    if len(relative) > MAX_MEMBER_DEPTH:
        raise SkillImportError(f"技能包里的目录层级太深：{original}（最多 {MAX_MEMBER_DEPTH} 层）")
    path = "/".join(relative)
    if len(path) > MAX_SKILL_FILE_PATH_CHARS:
        raise SkillImportError(f"技能包里的文件名过长：{original}")
    return path


def display_path(parts: tuple[str, ...], prefix: str) -> str:
    """给警告用的可读路径：剥掉顶层目录，但不因为层级深而报错（二进制反正要跳过）。"""
    relative = parts[1:] if prefix and parts[0] == prefix else parts
    return "/".join(relative)


@dataclass
class MemberPlan:
    """成员分流的计划：留下哪些（按原始顺序）、跳过哪些、剥掉了哪层目录。"""

    entries: list[tuple[int, str, str]] = field(default_factory=list)  # (序号, 相对路径, 类别)
    skipped: list[str] = field(default_factory=list)
    prefix: str = ""


def plan_members(names: list[str]) -> MemberPlan:
    """校验路径、按后缀分流、算共同顶层目录，并卡住"最多 N 个文件"。"""
    all_parts = [member_parts(name) for name in names]
    prefix = common_prefix(all_parts)
    plan = MemberPlan(prefix=prefix)
    for index, (name, parts) in enumerate(zip(names, all_parts, strict=True)):
        kind = member_kind(parts[-1])
        if kind is None:
            plan.skipped.append(display_path(parts, prefix))
            continue
        plan.entries.append((index, relative_path(parts, prefix, name), kind))
    if len(plan.entries) > MAX_SKILL_FILES:
        raise SkillImportError(
            f"技能包最多包含 {MAX_SKILL_FILES} 个文件，收到 {len(plan.entries)} 个"
        )
    return plan


__all__ = [
    "MAX_MEMBER_DEPTH",
    "MemberPlan",
    "SCRIPTS_DIRNAME",
    "SCRIPT_SUFFIXES",
    "SkillImportError",
    "SkillSourceTooLarge",
    "TEXT_SUFFIXES",
    "common_prefix",
    "display_path",
    "is_script_path",
    "member_kind",
    "member_parts",
    "plan_members",
    "relative_path",
]
