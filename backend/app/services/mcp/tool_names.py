# SPDX-License-Identifier: Apache-2.0
"""MCP 工具名的构造、只读启发式与结果限长（台账 #28 §3）。

## 命名：``mcp__<server>__<tool>``

两段下划线是**刻意**的：内置工具名里没有连续下划线，所以这个前缀不会与既有工具撞名
（守卫测试断言 ``mcp__`` 前缀的名字不在 ``assistant_tools.tool_names()`` 里）。同时它
让"这次调用该发给哪台服务器"可以从名字本身解析出来，不必维护第二份映射表——进程重启
后也还在。

## 只读判定：启发式 + 白名单，两道保险

- 第一道是**名字启发式**：以 ``get`` / ``list`` / ``read`` / ``search`` 这类动词开头的
  工具视为只读。它对第三方命名风格只能做到"大概对"。
- 第二道是**用户勾选的白名单**：``read_only=True`` 时只下发"启发式判为只读 **且** 用户
  勾选过"的交集。任何一道判断有偏差，工具都不会出现在模型面前（fail-closed）。

只靠启发式会让一个叫 ``get_and_delete`` 的工具漏进只读区；只靠白名单则会让用户在
"全部勾选"时把写工具一并放出去。两道同时成立才是保守的。

## 结果限长：复用设置项，不另开一个

单次工具结果的上限沿用 ``assistant_tool_result_max_chars``（与内置工具同一个设置项）：
两处各配一个数字会让用户改完一处以为全站生效。0 = 不限。
"""

from __future__ import annotations

import re
from typing import Any

from ...models.mcp_server import MCP_TOOL_PREFIX, MCP_TOOL_SEPARATOR

#: 服务器名允许的字符：拼进工具名，必须是模型能原样复述的形态。
SERVER_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")
#: 工具名的分词符（``get_weather`` / ``get-weather`` / ``get.weather`` 都切出 ``get``）。
_WORD_SPLIT_RE = re.compile(r"[_\-.\s]+")

#: 只读动词前缀（小写比较，允许 ``get_`` / ``getXxx`` 两种风格）。
READ_ONLY_VERBS: tuple[str, ...] = (
    "get",
    "list",
    "read",
    "search",
    "query",
    "describe",
    "fetch",
    "find",
    "inspect",
    "view",
    "show",
    "count",
    "lookup",
    "resolve",
    "check",
    "validate",
    "preview",
    "export",
)
#: 写动词前缀。**优先于只读判定**：``get_or_create`` 这类复合名按写工具处理。
WRITE_VERBS: tuple[str, ...] = (
    "create",
    "write",
    "update",
    "delete",
    "remove",
    "insert",
    "put",
    "post",
    "patch",
    "send",
    "upload",
    "execute",
    "run",
    "apply",
    "set",
    "add",
    "move",
    "rename",
    "import",
    "submit",
    "publish",
    "drop",
    "clear",
    "reset",
    "enable",
    "disable",
    "install",
    "uninstall",
    "start",
    "stop",
    "cancel",
    "merge",
    "replace",
    "append",
)


def validate_server_name(name: str) -> str:
    """校验/规范化服务器名；非法时抛 ``ValueError``（服务层翻成 400）。"""
    normalized = str(name or "").strip().casefold()
    if not SERVER_NAME_RE.match(normalized):
        raise ValueError(
            "服务器名只能用 1-64 位小写字母、数字、下划线或连字符，且不能以连字符/下划线开头"
        )
    return normalized


def tool_full_name(server_name: str, tool_name: str) -> str:
    """拼出模型看到的完整工具名。"""
    return f"{MCP_TOOL_PREFIX}{str(server_name).strip()}{MCP_TOOL_SEPARATOR}{tool_name}"


def split_tool_name(full_name: str) -> tuple[str, str] | None:
    """把 ``mcp__<server>__<tool>`` 拆回 ``(server, tool)``；不是 MCP 工具名时返回 None。

    按**第一个**分隔符切分：工具名自己可以含 ``__``（第三方很常见），服务器名不允许。
    """
    text = str(full_name or "")
    if not text.startswith(MCP_TOOL_PREFIX):
        return None
    rest = text[len(MCP_TOOL_PREFIX) :]
    server, separator, tool = rest.partition(MCP_TOOL_SEPARATOR)
    if not separator or not server or not tool:
        return None
    return server, tool


def _words(name: str) -> list[str]:
    """把工具名切成词：``get_weather`` / ``getWeather`` / ``get-weather`` 都切出 ``get``。"""
    words: list[str] = []
    for part in _WORD_SPLIT_RE.split(str(name or "")):
        if not part:
            continue
        current = ""
        for char in part:
            if char.isupper() and current and not current[-1].isupper():
                words.append(current)
                current = char
            else:
                current += char
        if current:
            words.append(current)
    return words


def _is_verb(word: str, verbs: tuple[str, ...]) -> bool:
    """整词匹配动词（``getting`` 不是 ``get``，``getweather`` 也不是——认不出就当写工具）。"""
    lowered = word.casefold()
    return any(lowered == verb for verb in verbs)


def is_read_only_name(tool_name: str) -> bool:
    """按名字判定只读性。

    规则：**任一段是写动词 → 写工具**（``get_or_create`` 因此判成写），否则首段是只读动词
    才算只读。认不出的名字一律当写工具（fail-closed）——名字启发式只是第一道保险，漏判
    的代价是"模型看到一个其实会写的工具被标成只读"，所以宁可少下发。
    """
    words = _words(tool_name)
    if not words:
        return False
    if any(_is_verb(word, WRITE_VERBS) for word in words):
        return False
    return _is_verb(words[0], READ_ONLY_VERBS)


def read_only_ok(tool_read_only: bool, *, server_read_only: bool) -> bool:
    """该工具能否在"只读服务器"口径下被下发。

    ``server_read_only=False``（用户显式关掉了只读限制）时仍然只下发**声明的**只读工具？
    不——用户关掉只读限制就是要求连写工具一起用；写工具仍走提案卡（见 ``registry``）。
    """
    if not server_read_only:
        return True
    return bool(tool_read_only)


def select_tools(
    tools: list[dict[str, Any]], *, allowed_names: set[str], server_read_only: bool
) -> list[dict[str, Any]]:
    """筛出**可下发**的工具：白名单 ∩ 只读（只读模式下）。

    ``tools`` 是落库形态（``McpToolInfo.to_payload()``）；返回同形态的列表，顺序按原始
    顺序（工具清单的顺序是给模型的稳定信号，不得重排）。
    """
    selected: list[dict[str, Any]] = []
    for item in tools:
        name = str(item.get("name") or "")
        if not name or name not in allowed_names:
            continue
        declared_read_only = bool(item.get("read_only", True))
        if not read_only_ok(declared_read_only, server_read_only=server_read_only):
            continue
        selected.append(item)
    return selected


def truncate_result(text: str, limit: int) -> tuple[str, bool]:
    """按字符数截断结果；返回 ``(文本, 是否截断)``。

    ``limit <= 0`` 表示不限（设置项 0 的语义）。截断时**保留头部**：工具返回的结构化
    内容（状态、前若干条记录）几乎总在开头，保留尾部只剩半截 JSON。
    """
    body = str(text or "")
    if limit <= 0 or len(body) <= limit:
        return body, False
    return body[:limit], True


__all__ = [
    "READ_ONLY_VERBS",
    "SERVER_NAME_RE",
    "WRITE_VERBS",
    "is_read_only_name",
    "read_only_ok",
    "select_tools",
    "split_tool_name",
    "tool_full_name",
    "truncate_result",
    "validate_server_name",
]
