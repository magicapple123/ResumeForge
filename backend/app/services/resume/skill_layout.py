# SPDX-License-Identifier: Apache-2.0
"""技能标签的统一分组口径：HTML / PDF / Word 三处共用一套判定与装箱规则。

## 为什么单独成模块

此前三处各自为政：HTML 用 `max-width` 冒充「每行 N 个」（对流式模板限制不了个数，
对 scholar 网格把标签压到单元格 1/N）；PDF 的 scholar 分支提前 return，`skill_columns`
永不生效；Word 完全不消费列数。整句 / 整段写进技能「名称」的长条目又被当成窄标签压扁。

本模块把「什么算长条目」「每行几个」「如何分组」收敛到一处**纯函数**：不依赖渲染器
字体测量，HTML 规划层、PDF 绘制、Word 导出读同一份结果，三处口径一致。

## 判定口径

* 显示宽度：CJK / 全角 / 全角标点按 2，ASCII / 半角按 1（`unicodedata.east_asian_width`
  的 `F` / `W` 视为全角，其余按半角）；
* 阈值 `LONG_SKILL_DISPLAY_WIDTH = 40`（半角单位，≈ 20 个全角字）：20 个全角字仍算短，
  超过 40 才判长；含 `\\n` / `\\r` 直接判长；空串不算长；
* 每行标签数：用户合法值（1–4）优先；未设时 scholar 默认 3，其余模板为 `None`（自然
  流式，不按每行 N 个分组）；
* 分组：长条目先结束当前标签行、单独成组（不占 N 配额）；短条目按每行最多 `columns`
  个组成标签组；`columns is None` 时短条目全部归入一个标签组；跨长条目后重新计数；
  保持原顺序。
"""

from __future__ import annotations

import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Literal

#: 长条目显示宽度阈值（半角单位）。取 40 是因为 20 个全角字（=40 半角）仍属正常标签，
#: 再长才是「整句 / 整段」；阈值过小会把「Python（熟练掌握）」这类短标签误判成长条目。
LONG_SKILL_DISPLAY_WIDTH = 40

#: 生效列数的合法区间（与前端分段控件 1/2/3/4、`FORMAT_FIELDS.skill_columns` 的 min/max
#: 逐项一致）。
_MIN_COLUMNS = 1
_MAX_COLUMNS = 4


def display_width(text: str) -> int:
    """按显示宽度计字符数：全角 / 宽字符计 2，其余计 1。"""
    total = 0
    for ch in text:
        total += 2 if unicodedata.east_asian_width(ch) in ("F", "W") else 1
    return total


def is_long_skill_entry(text: str) -> bool:
    """条目是否为长条目（独占整行、不套标签框）。

    含换行直接判长；去首尾空白后显示宽度超过阈值判长；空串不算长。
    """
    if not text:
        return False
    if "\n" in text or "\r" in text:
        return True
    return display_width(text.strip()) > LONG_SKILL_DISPLAY_WIDTH


def effective_skill_columns(skill_columns: int | None, *, template: str) -> int | None:
    """生效的每行标签数。

    用户合法值（1–4）原样返回；未设 / 非法时：scholar 默认 3，其余模板返回 `None`
    （保持自然流式，不按每行 N 个分组）。
    """
    if isinstance(skill_columns, int) and _MIN_COLUMNS <= skill_columns <= _MAX_COLUMNS:
        return skill_columns
    if str(template or "") == "scholar":
        return 3
    return None


@dataclass(frozen=True)
class SkillRowGroup:
    """技能板块的一个行组。

    * ``kind == "tags"``：标签行，组内条目最多 ``columns`` 个；
    * ``kind == "long"``：长条目整行，单独成组、不参与每行 N 个计数。
    """

    kind: Literal["tags", "long"]
    entries: tuple[Any, ...]


def group_skill_rows(
    entries: Sequence[Any],
    *,
    columns: int | None,
    text_of: Callable[[Any], str],
) -> list[SkillRowGroup]:
    """按原顺序把条目分组成标签行 / 长条目行（纯函数）。

    :param entries: 条目序列（现有 inline row 结构，如 `list[list[CellPlan]]` 的一行）。
    :param columns: 每行最多标签数；`None` 表示不限制（短条目归入一个标签组）。
    :param text_of: 取条目纯文本的回调（用于长条目判定；不参与渲染）。
    :returns: 分组结果，保持原顺序；空条目跳过（与规划层丢弃空行的既有行为一致）。
    """
    groups: list[SkillRowGroup] = []
    current_tags: list[Any] = []

    def flush_tags() -> None:
        if current_tags:
            groups.append(SkillRowGroup(kind="tags", entries=tuple(current_tags)))
            current_tags.clear()

    for entry in entries:
        raw = str(text_of(entry) or "")
        if not raw.strip():
            continue
        if is_long_skill_entry(raw):
            flush_tags()
            groups.append(SkillRowGroup(kind="long", entries=(entry,)))
            continue
        if columns is not None and len(current_tags) >= columns:
            flush_tags()
        current_tags.append(entry)
    flush_tags()
    return groups
