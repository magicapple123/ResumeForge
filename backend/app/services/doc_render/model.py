# SPDX-License-Identifier: Apache-2.0
"""受控文档模型（Q-30 二期）：只允许这几种语义块，不接受任意 HTML / 富文本。

受控块类型：标题 / 段落 / 列表 / 表格 / 代码块 / 引用。渲染器把它们排成 PDF，
排版原语（字体候选、断行、A4 分页）复用 ``services/pdf_exporter``，不在此另写一套。
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field


@dataclass(frozen=True)
class DocHeading:
    """标题：``level`` 1–6，越大越细。"""

    text: str
    level: int = 1


@dataclass(frozen=True)
class DocParagraph:
    """正文段落。"""

    text: str


@dataclass(frozen=True)
class DocList:
    """项目列表；``ordered`` 为真时按 1. 2. 3. 编号。"""

    items: tuple[str, ...]
    ordered: bool = False


@dataclass(frozen=True)
class DocTable:
    """表格：``headers`` 列名，``rows`` 与表头等长。"""

    headers: tuple[str, ...]
    rows: tuple[tuple[str, ...], ...]


@dataclass(frozen=True)
class DocCodeBlock:
    """代码块：等宽排版、不换行拆分语义，保留原始空白与换行。"""

    text: str


@dataclass(frozen=True)
class DocQuote:
    """引用块：缩进 + 左侧强调条。"""

    text: str


@dataclass(frozen=True)
class ControlledDocument:
    """一份受控文档：标题 + 有序块序列。"""

    title: str = ""
    blocks: tuple[object, ...] = field(default_factory=tuple)

    @classmethod
    def from_blocks(cls, blocks: Sequence[object], title: str = "") -> ControlledDocument:
        return cls(title=title, blocks=tuple(blocks))


__all__ = [
    "ControlledDocument",
    "DocCodeBlock",
    "DocHeading",
    "DocList",
    "DocParagraph",
    "DocQuote",
    "DocTable",
]
