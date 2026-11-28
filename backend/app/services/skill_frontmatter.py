# SPDX-License-Identifier: Apache-2.0
"""Agent Skills frontmatter 的解析：手写的 YAML 子集，**不引入 PyYAML**。

## 为什么不用 PyYAML

PyYAML 在锁文件里只是传递依赖（`requirements.lock.txt`），不是直接依赖。为一个固定、
极小、只读的 schema 新增直接依赖，要走依赖审计与锁文件流程（AGENTS.md「依赖管理」）。
标准包的 frontmatter 只会用到四种形态，写出来比引一个解析器的维护成本低得多。

## 支持的子集

- ``key: value``（引号可有可无）；
- 块标量 ``key: |``（保留换行）与 ``key: >``（折叠成空格），含 ``|-`` / ``|+`` 变体；
- 一层缩进嵌套（标准里的 ``metadata:``）；
- ``- item`` 列表（标准里的 ``allowed-tools:``）。

**未知键一律忽略**、解析失败**只记警告**：一个字段写错不该让整份技能包导不进来
（标准包来自外部，语法漂移比本地手写的概率高得多）。这也是本模块返回
:class:`Frontmatter`（scalars / lists / nested 三档）而不是扁平 dict 的原因——
嵌套与列表混进扁平字典后，``metadata.name`` 会覆盖真正的 ``name``。

已知取舍：不做锚点/别名、多文档、flow 集合（``[a, b]`` 会被当成普通字符串）、
深层嵌套（第三层起忽略）。够用即可，超出部分按"读到什么算什么"处理。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_KEY_RE = re.compile(r"^([A-Za-z0-9_.-]+)\s*:\s*(.*)$")
_LIST_ITEM_RE = re.compile(r"^-\s*(.*)$")
_BLOCK_INDICATORS = frozenset({"|", "|-", "|+", ">", ">-", ">+"})
_DELIMITERS = frozenset({"---", "..."})
# 头部行数上限：frontmatter 是元数据，几百行已经离谱；限死避免超大正文被当成头部扫描。
MAX_FRONTMATTER_LINES = 200


@dataclass
class Frontmatter:
    """frontmatter 的解析结果。三档分开存，互不覆盖。"""

    scalars: dict[str, str] = field(default_factory=dict)
    lists: dict[str, list[str]] = field(default_factory=dict)
    nested: dict[str, dict[str, str]] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    def text(self, key: str, default: str = "") -> str:
        """取标量字段（键名大小写不敏感，标准里全是小写）。"""
        return self.scalars.get(key.casefold(), default)

    def items(self, key: str) -> list[str]:
        """取列表字段；也接受 ``[a, b]`` 与 ``a, b`` 两种行内写法（标准包两种都有）。"""
        values = self.lists.get(key.casefold())
        if values is not None:
            return list(values)
        inline = self.scalars.get(key.casefold(), "").strip()
        if inline.startswith("[") and inline.endswith("]"):
            inline = inline[1:-1]
        return [item.strip().strip("\"'") for item in inline.split(",") if item.strip()]


def _clean_scalar(value: str) -> str:
    """去掉包裹引号与行尾注释。引号内的内容原样保留（不反转义转义序列）。"""
    text = value.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "'\"":
        return text[1:-1]
    # 只在**未加引号**时把 `` #`` 之后当注释：# 出现在值中间时（如 `C#`）不受影响。
    marker = text.find(" #")
    if marker >= 0:
        text = text[:marker]
    return text.strip()


def _render_block(body: list[str], indicator: str) -> str:
    """还原 ``|`` / ``>`` 块标量。缩进取块内最小缩进，空行保留为段落分隔。"""
    meaningful = [line for line in body if line.strip()]
    if not meaningful:
        return ""
    indent = min(len(line) - len(line.lstrip()) for line in meaningful)
    lines = [line[indent:] if line.strip() else "" for line in body]
    if indicator.startswith("|"):
        return "\n".join(lines).strip("\n")
    # 折叠标量：段内空格连接，空行变成段落之间的换行。
    paragraphs: list[str] = []
    buffer: list[str] = []
    for line in lines:
        if line.strip():
            buffer.append(line.strip())
        else:
            if buffer:
                paragraphs.append(" ".join(buffer))
                buffer = []
            paragraphs.append("")
    if buffer:
        paragraphs.append(" ".join(buffer))
    return "\n".join(paragraphs).strip("\n")


def _split_header(text: str) -> tuple[list[str], str, list[str]]:
    """切成（头部行, 正文, 警告）。没有头部时返回空头部与整段正文。"""
    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = normalized.split("\n")
    if not lines or lines[0].lstrip("\ufeff").strip() != "---":
        return [], text, []
    for index in range(1, min(len(lines), MAX_FRONTMATTER_LINES + 1)):
        if lines[index].strip() in _DELIMITERS:
            body = "\n".join(lines[index + 1 :]).lstrip("\n")
            return lines[1:index], body, []
    # 开头是 ``---`` 却找不到结束标记：按正文处理，文件内容一个字都不丢。
    return [], text, ["frontmatter 缺少结束标记 ---，已按正文处理"]


def _group_lines(header: list[str], warnings: list[str]) -> list[tuple[str, str, list[str]]]:
    """把头部行分成（键, 行内值, 缩进续行）三组。"""
    groups: list[tuple[str, str, list[str]]] = []
    for raw in header:
        stripped = raw.strip()
        indented = raw[:1] in (" ", "\t")
        if indented:
            if not groups:
                warnings.append(f"忽略无法归属的缩进行：{stripped[:40]}")
                continue
            groups[-1][2].append(raw)
            continue
        if not stripped or stripped.startswith("#"):
            # 块标量内部的空行是段落分隔，必须保留；普通空行直接跳过。
            if not stripped and groups and groups[-1][1] in _BLOCK_INDICATORS:
                groups[-1][2].append("")
            continue
        match = _KEY_RE.match(raw)
        if match is None:
            warnings.append(f"忽略无法解析的头部行：{stripped[:40]}")
            continue
        groups.append((match.group(1).casefold(), match.group(2).strip(), []))
    return groups


def _store_nested(target: Frontmatter, key: str, body: list[str], warnings: list[str]) -> None:
    """处理 ``key:`` 后面跟缩进块的情况：整体是列表就当列表，否则当一层嵌套映射。"""
    items: list[str] = []
    mapping: dict[str, str] = {}
    only_list = True
    for raw in body:
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        list_match = _LIST_ITEM_RE.match(stripped)
        if list_match is not None:
            items.append(_clean_scalar(list_match.group(1)))
            continue
        only_list = False
        pair = _KEY_RE.match(stripped)
        if pair is None:
            warnings.append(f"忽略 {key} 下无法解析的行：{stripped[:40]}")
            continue
        mapping[pair.group(1).casefold()] = _clean_scalar(pair.group(2))
    if items and only_list:
        target.lists[key] = items
    elif mapping:
        target.nested[key] = mapping
    elif items:
        target.lists[key] = items


def parse_frontmatter(text: str) -> tuple[Frontmatter, str]:
    """解析正文顶部的 frontmatter，返回（元数据, 去掉头部的正文）。"""
    header, body, warnings = _split_header(text)
    result = Frontmatter(warnings=list(warnings))
    if not header:
        return result, body
    for key, inline, continuation in _group_lines(header, result.warnings):
        if inline in _BLOCK_INDICATORS:
            result.scalars[key] = _render_block(continuation, inline)
            continue
        if inline:
            # ``key: value`` 后面还跟缩进行，多半是写坏了的嵌套块。**不把它折进值里**：
            # name 是技能的身份（决定"再导入一次算升级还是新建"），宁可丢一行说明也不要
            # 让一个名称变成 "demo 孤儿行"。需要多行文本时用 `|` / `>`。
            if any(line.strip() for line in continuation):
                result.warnings.append(f"忽略 {key} 之后意外缩进的内容")
            result.scalars[key] = _clean_scalar(inline)
            continue
        if continuation:
            _store_nested(result, key, continuation, result.warnings)
        else:
            result.scalars[key] = ""
    return result, body


__all__ = ["Frontmatter", "MAX_FRONTMATTER_LINES", "parse_frontmatter"]
