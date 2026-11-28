# SPDX-License-Identifier: Apache-2.0
"""MCP 客户端（台账 #28）：JSON-RPC 客户端 + 服务器注册表。

## 包结构

======================  ============================================================
``_types``              数据类型与四类错误（地址拒绝 / HTTP / 协议 / 传输）
``ssrf``                地址策略（回环放行，私网与重定向到私网拒绝）
``jsonrpc``             JSON-RPC 2.0 信封 + ``text/event-stream`` 解析（手写）
``http_transport``      streamable HTTP（session id、逐跳校验重定向、SSE 边读边判）
``stdio_transport``     ``Popen`` + 行分隔 JSON（stderr 单收、崩溃不重启、退出 terminate）
``tool_names``          ``mcp__<server>__<tool>`` 命名、只读启发式、结果限长
``registry``            配置读写、连接测试（服务层的"写"这一半）
``dispatch``            工具下发选择与调用（服务层的"用"这一半，含不可信声明）
======================  ============================================================

## 对外契约

- API 层（``app/api/mcp.py``）只调 :mod:`.registry`；
- 助手要把 MCP 工具交给模型时，读 :func:`.registry.tool_definitions`（**离线组装**，不联网），
  调用走 :func:`.registry.call_tool`（自带授权判定与结果限长）。

**不引 ``mcp`` SDK**：它会带进 pydantic / anyio / httpx-sse 一串依赖，而这里只需要 tools
子集。代价是协议版本要自己锁（``_types.PROTOCOL_VERSION``）。
"""

from __future__ import annotations

from ._types import (
    PROTOCOL_VERSION,
    McpBlockedUrlError,
    McpCallResult,
    McpError,
    McpHttpError,
    McpNotAllowedError,
    McpProbeResult,
    McpProtocolError,
    McpToolInfo,
    McpTransportError,
)
from .registry import (
    UNTRUSTED_NOTICE,
    ServerDraft,
    call_tool,
    create_server,
    delete_server,
    get_server,
    get_server_by_name,
    list_servers,
    probe_server,
    save_allowed_tools,
    stored_tools,
    tool_definitions,
    update_server,
    validate_draft,
    visible_tool_payloads,
)

__all__ = [
    "PROTOCOL_VERSION",
    "UNTRUSTED_NOTICE",
    "McpBlockedUrlError",
    "McpCallResult",
    "McpError",
    "McpHttpError",
    "McpNotAllowedError",
    "McpProbeResult",
    "McpProtocolError",
    "McpToolInfo",
    "McpTransportError",
    "ServerDraft",
    "call_tool",
    "create_server",
    "delete_server",
    "get_server",
    "get_server_by_name",
    "list_servers",
    "probe_server",
    "save_allowed_tools",
    "stored_tools",
    "tool_definitions",
    "update_server",
    "validate_draft",
    "visible_tool_payloads",
]
