# SPDX-License-Identifier: Apache-2.0
"""Markdown → 受控文档（Q-30 二期）：助手侧的唯一文档入口。

为什么不收"嵌套 JSON 块数组"：模型填 `[{type:text}, …]` 的出错率明显高于写 Markdown，
而且那个 schema 光是 `blocks` 的嵌套对象就要 ~1,300 字符——`test_assistant_prompt_budget`
量的是每轮固定成本，为一个工具吃掉这么多预算不划算。Markdown 只多 ~200 字符，且模型
天生会写。

**它不是通用 Markdown 渲染器**：只认六种受控块（标题 / 段落 / 列表 / 表格 / 代码 / 引用），
认不出的行一律当段落——因为 fpdf2 不是浏览器，任意 HTML/CSS 本来就不支持。宁可退化成
"多一段文字"，也不做"看着像支持、实际乱排"。

块的合并口径：
* 连续的 `- ` / `1. ` 行并成一个列表（`ordered` 取首个条目的形态）；
* 连续的 `> ` 行并成一个引用；
* 其余**每个非空行就是一段**——中文文档一行一段是常态，强行把软换行拼回一句反而会把
  用户写的小标题、日期行粘在一起。
"""

from __future__ import annotations

import re

from .model import (
    ControlledDocument,
    DocCodeBlock,
    DocHeading,
    DocList,
    DocParagraph,
    DocQuote,
    DocTable,
)

#: 标题：`# ` 到 `###### `，井号后必须有空白（避免误伤 `C#`）。
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*)$")
#: 无序列表项。
_BULLET_RE = re.compile(r"^[-*+]\s+(.*)$")
#: 有序列表项。
_ORDERED_RE = re.compile(r"^\d+\s*[.)]\s+(.*)$")
#: 引用（允许 `>` 后面直接跟文字）。
_QUOTE_RE = re.compile(r"^>\s?(.*)$")
#: 代码围栏（可带语言标注）。
_FENCE_RE = re.compile(r"^```")
#: 表格分隔行：每个单元格只有冒号与短横线。
_TABLE_SEPARATOR_CELL = re.compile(r"^:?-{2,}:?$")

MAX_HEADING_LEVEL = 6


class MarkdownDocError(ValueError):
    """Markdown 里出现无法排成文档的结构（目前只有"表格列数不一致"）。"""


def _split_table_row(line: str) -> list[str]:
    """`| a | b |` → `["a", "b"]`；首尾的空单元格是边框，丢掉。"""
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|"):
        body = body[:-1]
    return [cell.strip() for cell in body.split("|")]


def _is_table_start(lines: list[str], index: int) -> bool:
    """当前行 + 下一行是否构成"表头 + 分隔行"。"""
    if index + 1 >= len(lines):
        return False
    if "|" not in lines[index] or "|" not in lines[index + 1]:
        return False
    cells = _split_table_row(lines[index + 1])
    return bool(cells) and all(_TABLE_SEPARATOR_CELL.match(cell) for cell in cells)


def _consume_table(lines: list[str], index: int) -> tuple[DocTable, int]:
    headers = _split_table_row(lines[index])
    cursor = index + 2
    rows: list[tuple[str, ...]] = []
    while cursor < len(lines) and "|" in lines[cursor] and lines[cursor].strip():
        cells = _split_table_row(lines[cursor])
        if len(cells) != len(headers):
            raise MarkdownDocError(
                f"第 {cursor + 1} 行的表格有 {len(cells)} 列，表头是 {len(headers)} 列"
            )
        rows.append(tuple(cells))
        cursor += 1
    if not rows:
        raise MarkdownDocError(f"第 {index + 1} 行的表格只有表头、没有数据行")
    return DocTable(headers=tuple(headers), rows=tuple(rows)), cursor


def document_from_markdown(markdown: str, title: str = "") -> ControlledDocument:
    """把 Markdown 文本转成受控文档；空文本抛 ``ValueError``。

    解析失败（表格列数不齐、只有表头）抛 :class:`MarkdownDocError`——服务层映射成
    ``invalid_input``，让调用方知道是入参问题而不是环境问题。
    """
    text = str(markdown or "")
    if not text.strip():
        raise MarkdownDocError("文档内容不能为空")
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    blocks: list[object] = []
    index = 0
    while index < len(lines):
        line = lines[index]
        stripped = line.strip()
        if not stripped:
            index += 1
            continue
        if _FENCE_RE.match(stripped):
            # 代码块：吃到闭合围栏或文末（模型经常忘记闭合，别因此丢内容）。
            cursor = index + 1
            body: list[str] = []
            while cursor < len(lines) and not _FENCE_RE.match(lines[cursor].strip()):
                body.append(lines[cursor])
                cursor += 1
            blocks.append(DocCodeBlock(text="\n".join(body)))
            index = cursor + 1
            continue
        heading = _HEADING_RE.match(stripped)
        if heading:
            level = min(len(heading.group(1)), MAX_HEADING_LEVEL)
            blocks.append(DocHeading(text=heading.group(2).strip(), level=level))
            index += 1
            continue
        if _is_table_start(lines, index):
            table, index = _consume_table(lines, index)
            blocks.append(table)
            continue
        if _BULLET_RE.match(stripped) or _ORDERED_RE.match(stripped):
            ordered = _ORDERED_RE.match(stripped) is not None
            items: list[str] = []
            while index < len(lines):
                candidate = lines[index].strip()
                pattern = _ORDERED_RE if ordered else _BULLET_RE
                match = pattern.match(candidate)
                if not match:
                    break
                items.append(match.group(1).strip())
                index += 1
            blocks.append(DocList(items=tuple(items), ordered=ordered))
            continue
        quote = _QUOTE_RE.match(stripped)
        if quote:
            parts: list[str] = []
            while index < len(lines):
                candidate = _QUOTE_RE.match(lines[index].strip())
                if not candidate:
                    break
                parts.append(candidate.group(1).strip())
                index += 1
            blocks.append(DocQuote(text=" ".join(part for part in parts if part)))
            continue
        blocks.append(DocParagraph(text=stripped))
        index += 1
    if not blocks:
        raise MarkdownDocError("文档内容不能为空")
    return ControlledDocument(title=title.strip(), blocks=tuple(blocks))


__all__ = [
    "MAX_HEADING_LEVEL",
    "MarkdownDocError",
    "document_from_markdown",
]
