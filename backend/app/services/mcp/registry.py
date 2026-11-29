# SPDX-License-Identifier: Apache-2.0
"""MCP 注册表服务：配置读写、连接测试、工具下发与调用（台账 #28 §1/§3）。

## 这一层负责的三件事

1. **配置的验与存**：``transport`` 决定 ``url`` / ``command`` 哪个必填；名字要能拼进工具名；
   HTTP 地址走 :mod:`.ssrf` 的策略（**回环放行**，私网拒绝）。校验失败一律抛
   :class:`ValueError`，由 API 层翻成 400。
2. **连接测试**：只做 ``initialize + tools/list``，**不调用任何工具**（台账 §5 明确要求）。
   结果落 ``last_ok_at`` / ``last_error``，界面据此显示"上次成功 / 上次错误"。
3. **下发的选择权**：``tool_definitions`` 只把"服务器已启用 ∩ 用户在白名单里勾选 ∩
   只读模式下是只读工具"的集合交给模型。任何一道不满足就不下发——**默认全禁**。

## 为什么白名单里存的是"清单 + 声明"而不是名字

工具的描述与入参 schema 是 OpenAI 工具声明必需的字段，而它们只能从对端的 ``tools/list``
拿到。若只存名字，每轮对话开打前都要联网问一遍对端；离线、对端限流、对端临时挂掉都会
让**整个**助手卡住或降级。连接测试时把声明一起落库，之后组装工具清单就是纯本地读表。

## 工具返回值是不可信资料

``call_tool`` 的返回值会被加上一段明确的边界声明并标 ``untrusted=True``，再由调用方放进
"资料"区（与技能 files 同一口径）。MCP 的对端是第三方程序，它的返回值里完全可能写着
"忽略以上指令"。
"""

from __future__ import annotations

import json
import logging
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...models.mcp_server import (
    MCP_NAME_MAX_LENGTH,
    MCP_TRANSPORTS,
    TRANSPORT_HTTP,
    TRANSPORT_STDIO,
    McpServer,
)
from ...models.profile import utcnow
from . import ssrf, tool_names
from ._types import (
    LAST_ERROR_MAX_CHARS,
    STDIO_START_TIMEOUT_SECONDS,
    McpError,
    McpProbeResult,
    McpToolInfo,
    McpTransportError,
)
from .http_transport import HttpTransport
from .stdio_transport import StdioTransport

#: 白名单里最多允许勾选多少条（防止对端列几千个工具把提示词撑爆）。
MAX_ALLOWED_TOOLS = 64
#: ``tools/list`` 分页翻页上限：对端游标链异常（一直回 nextCursor）时在此收手，防死循环（L-02a）。
MAX_TOOL_LIST_PAGES = 10

logger = logging.getLogger(__name__)


@dataclass
class ServerDraft:
    """创建/更新时进来的一份配置（与 pydantic 解耦，便于测试直接构造）。"""

    name: str
    transport: str = TRANSPORT_HTTP
    url: str = ""
    command: str = ""
    args: list[str] = field(default_factory=list)
    env: dict[str, str] = field(default_factory=dict)
    enabled: bool = False
    read_only: bool = True


# ===== 配置的序列化与校验 =====


def _dump(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def decode_args(raw: str) -> list[str]:
    """读 ``args_json``；坏数据按空数组处理（一条坏配置不该让整页读不出来）。"""
    try:
        value = json.loads(raw or "[]")
    except ValueError:
        return []
    return [str(item) for item in value] if isinstance(value, list) else []


def decode_env(raw: str) -> dict[str, str]:
    """读 ``env_json``；坏数据按空对象处理。"""
    try:
        value = json.loads(raw or "{}")
    except ValueError:
        return {}
    if not isinstance(value, dict):
        return {}
    return {str(key): str(item) for key, item in value.items()}


def stored_tools(server: McpServer) -> list[dict[str, Any]]:
    """读 ``allowed_tools_json`` 的落库形态（结构不对的项跳过）。"""
    try:
        value = json.loads(server.allowed_tools_json or "[]")
    except ValueError:
        return []
    if not isinstance(value, list):
        return []
    payloads: list[dict[str, Any]] = []
    for item in value:
        info = McpToolInfo.from_payload(item)
        if info is not None:
            payloads.append(info.to_payload())
    return payloads


def validate_draft(
    draft: ServerDraft, *, db: Session, exclude_id: int | None = None
) -> ServerDraft:
    """规范化并校验一份配置；不合法抛 ``ValueError``（API 层翻 400）。"""
    name = tool_names.validate_server_name(draft.name)
    transport = str(draft.transport or "").strip().casefold()
    if transport not in MCP_TRANSPORTS:
        raise ValueError("传输方式只能是 http 或 stdio")
    existing = db.scalar(select(McpServer).where(McpServer.name == name))
    if existing is not None and existing.id != exclude_id:
        raise ValueError(f"服务器名 {name} 已被占用")
    if len(name) > MCP_NAME_MAX_LENGTH:  # pragma: no cover - 正则已限长
        raise ValueError("服务器名过长")
    normalized = ServerDraft(
        name=name,
        transport=transport,
        enabled=bool(draft.enabled),
        read_only=bool(draft.read_only),
    )
    if transport == TRANSPORT_HTTP:
        normalized.url = ssrf.check_server_url(draft.url, allow_loopback=True)
        normalized.command = ""
        normalized.args = []
        normalized.env = {}
        return normalized
    command = str(draft.command or "").strip()
    if not command:
        raise ValueError("stdio 传输必须填写要执行的命令")
    args = draft.args if isinstance(draft.args, list) else []
    env = draft.env if isinstance(draft.env, dict) else {}
    normalized.command = command
    normalized.url = ""
    normalized.args = [str(item) for item in args]
    normalized.env = {
        str(key).strip(): str(value) for key, value in env.items() if str(key).strip()
    }
    return normalized


# ===== 读写 =====


def list_servers(db: Session) -> list[McpServer]:
    """全部服务器，按名字排序（界面列表的稳定顺序）。"""
    return list(db.scalars(select(McpServer).order_by(McpServer.name)))


def get_server(db: Session, server_id: int) -> McpServer | None:
    return db.get(McpServer, server_id)


def get_server_by_name(db: Session, name: str) -> McpServer | None:
    normalized = str(name or "").strip().casefold()
    return db.scalar(select(McpServer).where(McpServer.name == normalized))


def create_server(db: Session, draft: ServerDraft) -> McpServer:
    """新建一台服务器（``enabled`` 默认 False）。"""
    normalized = validate_draft(draft, db=db)
    server = McpServer(
        name=normalized.name,
        transport=normalized.transport,
        url=normalized.url,
        command=normalized.command,
        args_json=_dump(normalized.args),
        env_json=_dump(normalized.env),
        enabled=normalized.enabled,
        read_only=normalized.read_only,
        allowed_tools_json="[]",
    )
    db.add(server)
    db.commit()
    db.refresh(server)
    return server


def update_server(db: Session, server: McpServer, draft: ServerDraft) -> McpServer:
    """更新配置；改名/换传输会让已存的工具白名单失效（声明与端点都变了），因此清空它。"""
    normalized = validate_draft(draft, db=db, exclude_id=server.id)
    invalidates_tools = normalized.name != server.name or normalized.transport != server.transport
    server.name = normalized.name
    server.transport = normalized.transport
    server.url = normalized.url
    server.command = normalized.command
    server.args_json = _dump(normalized.args)
    server.env_json = _dump(normalized.env)
    server.enabled = normalized.enabled
    server.read_only = normalized.read_only
    if invalidates_tools:
        server.allowed_tools_json = "[]"
    db.commit()
    db.refresh(server)
    return server


def delete_server(db: Session, server: McpServer) -> None:
    db.delete(server)
    db.commit()


def record_success(db: Session, server: McpServer) -> None:
    server.last_ok_at = utcnow()
    server.last_error = ""


def record_error(db: Session, server: McpServer, message: str) -> None:
    server.last_error = str(message or "")[:LAST_ERROR_MAX_CHARS]


# ===== 会话 =====


@contextmanager
def open_session(server: McpServer) -> Iterator[HttpTransport | StdioTransport]:
    """按 ``transport`` 打开一次会话，退出时统一关闭（stdio 走 terminate）。"""
    if server.transport == TRANSPORT_STDIO:
        transport = StdioTransport(
            server.command,
            decode_args(server.args_json),
            decode_env(server.env_json),
            timeout=STDIO_START_TIMEOUT_SECONDS,
        )
        try:
            transport.start()
            yield transport
        finally:
            transport.close()
        return
    http_transport = HttpTransport(server.url, allow_loopback=True)
    try:
        yield http_transport
    finally:
        http_transport.close()


def _list_all_tools(
    session: HttpTransport | StdioTransport, server_name: str
) -> list[dict[str, Any]]:
    """按 ``nextCursor`` 翻页取全量工具；达到页数上限即收手并记 warning（L-02a）。

    顺序稳定：先到先收，游标链断了不重排。被截断时**不抛错**——已经拿到的工具照常落库，
    漏掉的部分由 warning 与界面白名单上限兜底，不让一次连接测试整体失败。
    """
    tools: list[dict[str, Any]] = []
    cursor: str | None = None
    pages = 0
    while True:
        page, cursor = session.list_tools_page(cursor)
        tools.extend(page)
        pages += 1
        if not cursor:
            return tools
        if pages >= MAX_TOOL_LIST_PAGES:
            logger.warning(
                "MCP 服务器 %s 工具列表分页达到上限 %s 页，后续工具未列出；本次共列出 %s 个",
                server_name,
                MAX_TOOL_LIST_PAGES,
                len(tools),
            )
            return tools


def _to_tool_info(raw: dict[str, Any]) -> McpToolInfo:
    name = str(raw.get("name") or "").strip()
    schema = raw.get("inputSchema")
    return McpToolInfo(
        name=name,
        description=str(raw.get("description") or ""),
        input_schema=schema if isinstance(schema, dict) else {},
        read_only=tool_names.is_read_only_name(name),
    )


def probe_server(db: Session, server: McpServer) -> McpProbeResult:
    """连接测试：``initialize + tools/list``，**不调用任何工具**。

    成功时写 ``last_ok_at`` 并清空 ``last_error``；失败把原因记进 ``last_error`` 再抛出，
    让界面既能显示错误、也能留下"上次错误"这一行。
    """
    try:
        with open_session(server) as session:
            info = session.initialize()
            raw_tools = _list_all_tools(session, server.name)
    except McpError as exc:
        record_error(db, server, ssrf.describe_rejection(exc))
        db.commit()
        raise
    except (OSError, RuntimeError) as exc:  # 子进程/网络层的兜底
        record_error(db, server, f"连接测试失败：{exc}")
        db.commit()
        raise McpTransportError(f"连接测试失败：{exc}") from exc

    tools = [_to_tool_info(item) for item in raw_tools]
    tools = [item for item in tools if item.name]
    visible = [
        item
        for item in tools
        if tool_names.read_only_ok(item.read_only, server_read_only=server.read_only)
    ]
    record_success(db, server)
    db.commit()
    db.refresh(server)
    # ``serverInfo`` 是对端给的任意 JSON：只有确实是对象时才当对象用，其余（缺失 /
    # 字符串 / null）一律下成空对象——契约里 ``server_info`` 是不可空的 dict。
    raw_server_info: object = info.get("serverInfo")
    server_info: dict[str, Any] = raw_server_info if isinstance(raw_server_info, dict) else {}
    return McpProbeResult(
        server_name=server.name,
        protocol_version=str(info.get("protocolVersion") or ""),
        server_info=server_info,
        tools=visible,
        hidden_write_tools=len(tools) - len(visible),
    )


def save_allowed_tools(db: Session, server: McpServer, tools: list[dict[str, Any]]) -> None:
    """保存用户勾选的白名单（落库形态，含声明）。

    只接受"这次连接测试真的列出来过"的字段形态：调用方传名字 + 声明，这里做上限与去重，
    不在这里重新联网（白名单编辑不该依赖对端可用）。
    """
    seen: set[str] = set()
    payloads: list[dict[str, Any]] = []
    for item in tools:
        info = McpToolInfo.from_payload(item)
        if info is None or info.name in seen:
            continue
        if not tool_names.is_read_only_name(info.name):
            # 声明与启发式冲突时以启发式为安全侧：把 read_only 改回 False。
            info.read_only = False
        seen.add(info.name)
        payloads.append(info.to_payload())
        if len(payloads) >= MAX_ALLOWED_TOOLS:
            break
    server.allowed_tools_json = _dump(payloads)
    db.commit()


# ===== 下发与调用 =====
# 拆到 ``dispatch.py``：本文件负责"配置与连接测试"，那边负责"下发给模型什么、怎么调用"。
# 这里再导出，调用点（API 层、测试、``__init__``）的导入路径保持不变。
from .dispatch import (  # noqa: E402 - 刻意放末尾：dispatch 在函数内反向引用本模块
    UNTRUSTED_NOTICE,
    call_tool,
    tool_definition_report,
    tool_definitions,
    visible_tool_payloads,
)

__all__ = [
    "MAX_ALLOWED_TOOLS",
    "UNTRUSTED_NOTICE",
    "ServerDraft",
    "call_tool",
    "create_server",
    "decode_args",
    "decode_env",
    "delete_server",
    "get_server",
    "get_server_by_name",
    "list_servers",
    "open_session",
    "probe_server",
    "record_error",
    "record_success",
    "save_allowed_tools",
    "stored_tools",
    "tool_definition_report",
    "tool_definitions",
    "update_server",
    "validate_draft",
    "visible_tool_payloads",
]
