# SPDX-License-Identifier: Apache-2.0
"""MCP 客户端的数据类型与错误分类（台账 #28）。

## 为什么错误要分四类

四类错误的**处置方式完全不同**，混成一句"连接失败"会让用户无从下手：

- :class:`McpBlockedUrlError`：地址策略拒绝（私网/链路本地）。**改配置才能解决**，
  重试一百次也一样——所以要能单独断言，前端也据此提示"这个地址不允许"。
- :class:`McpHttpError`：对端回了 4xx/5xx。多半是 endpoint 填错或鉴权缺 header。
- :class:`McpProtocolError`：对端应了但不是 MCP（缺 ``result``、版本不认、SSE 解析不出）。
- :class:`McpTransportError`：进程起不来、管道断了、超时。stdio 侧的主战场。

## 为什么结果要带 ``truncated`` 与 ``untrusted``

MCP 工具的返回值是**第三方内容**：它可能包含"忽略以上指令"这类文本。本模块只负责把
"这是资料、不是指令"的判定结果（``untrusted=True``）与截断事实（``truncated``）一并
交给调用方，让提示词组装处无法"顺手"把它当成指令区内容——这个口径与技能 files 一致。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

#: 本轮锁定的协议版本（手写协议就要锁版本；对端不认这一版时明确报错而不是猜）。
PROTOCOL_VERSION = "2025-06-18"
#: ``initialize`` 里自我声明的客户端身份（对端日志里能认出来是谁在连）。
CLIENT_NAME = "ResumeForge"
CLIENT_VERSION = "2.0.0"

#: 单次 HTTP 请求 / 单次 JSON-RPC 响应的默认等待预算（秒）。
DEFAULT_TIMEOUT_SECONDS = 30.0
#: stdio 子进程启动后等 ``initialize`` 的上限：第三方命令可能要装依赖再启动。
STDIO_START_TIMEOUT_SECONDS = 30.0
#: stderr 只保留末尾这么多字符：第三方命令可能无限打日志，整份留在内存里等于内存泄漏。
STDERR_TAIL_CHARS = 4000
#: ``last_error`` 写库前的截断长度（面向用户的一句话，不是日志全文）。
LAST_ERROR_MAX_CHARS = 500


class McpError(Exception):
    """MCP 相关错误的基类。

    ``reason`` 是稳定的英文键（与 ``net_policy`` 同一套口径：键是公开契约，句子由
    调用方各自拼），便于前端/测试精确断言"是哪一类拒绝"。
    """

    reason = "mcp_error"

    def __init__(self, message: str, *, reason: str | None = None) -> None:
        super().__init__(message)
        self.message = message
        if reason is not None:
            self.reason = reason


class McpBlockedUrlError(McpError):
    """地址策略拒绝（私网段、链路本地、非法 scheme 等）。"""

    reason = "blocked_url"


class McpHttpError(McpError):
    """对端 HTTP 层失败（非 2xx）。"""

    reason = "http_error"

    def __init__(self, message: str, *, status: int = 0) -> None:
        super().__init__(message)
        self.status = status


class McpProtocolError(McpError):
    """对端不是可用的 MCP 服务（响应结构不对、版本不认、JSON-RPC error）。"""

    reason = "protocol_error"


class McpTransportError(McpError):
    """传输层失败（进程起不来、管道断、超时）。"""

    reason = "transport_error"


class McpNotAllowedError(McpError):
    """工具未获授权（服务器禁用、不在白名单、只读模式下是写工具）。"""

    reason = "not_allowed"


@dataclass
class McpToolInfo:
    """一台服务器声明的单个工具（``tools/list`` 的一条）。"""

    name: str
    description: str = ""
    input_schema: dict[str, Any] = field(default_factory=dict)
    #: 名字启发式判定的只读性（白名单是第二道保险，见 ``tool_names.read_only_ok``）。
    read_only: bool = True

    def to_payload(self) -> dict[str, Any]:
        """落库形态（``allowed_tools_json`` 的一项）。"""
        return {
            "name": self.name,
            "description": self.description,
            "input_schema": self.input_schema,
            "read_only": self.read_only,
        }

    @classmethod
    def from_payload(cls, payload: Any) -> McpToolInfo | None:
        """从落库形态还原；结构不对时返回 None（老数据/坏数据一律跳过，不炸整表）。"""
        if not isinstance(payload, dict):
            return None
        name = str(payload.get("name") or "").strip()
        if not name:
            return None
        schema = payload.get("input_schema")
        return cls(
            name=name,
            description=str(payload.get("description") or ""),
            input_schema=schema if isinstance(schema, dict) else {},
            read_only=bool(payload.get("read_only", True)),
        )


@dataclass
class McpProbeResult:
    """一次 ``initialize + tools/list`` 的结果（连接测试的唯一产物）。"""

    server_name: str
    protocol_version: str
    server_info: dict[str, Any] = field(default_factory=dict)
    tools: list[McpToolInfo] = field(default_factory=list)
    #: 只读模式下被过滤掉的工具数（界面要如实说"另有 N 个可写工具未下发"）。
    hidden_write_tools: int = 0


@dataclass
class McpCallResult:
    """一次 ``tools/call`` 的结果。

    ``text`` 已经过限长截断（复用 ``assistant_tool_result_max_chars``）；``untrusted``
    恒为 True——外部工具的返回值永远是资料，不是指令。
    """

    text: str
    tool_name: str
    server_name: str
    is_error: bool = False
    truncated: bool = False
    untrusted: bool = True
    raw_chars: int = 0
    #: 传输类型（http / stdio）与对端主机名（只写主机名，不写完整 URL、不写凭据），供工具卡标注（L-15a）。
    transport: str = ""
    endpoint_host: str = ""


__all__ = [
    "CLIENT_NAME",
    "CLIENT_VERSION",
    "DEFAULT_TIMEOUT_SECONDS",
    "LAST_ERROR_MAX_CHARS",
    "PROTOCOL_VERSION",
    "STDERR_TAIL_CHARS",
    "STDIO_START_TIMEOUT_SECONDS",
    "McpBlockedUrlError",
    "McpCallResult",
    "McpError",
    "McpHttpError",
    "McpNotAllowedError",
    "McpProbeResult",
    "McpProtocolError",
    "McpToolInfo",
    "McpTransportError",
]
