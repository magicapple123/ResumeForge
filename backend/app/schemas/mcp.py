# SPDX-License-Identifier: Apache-2.0
"""``/api/mcp`` 的请求/响应模型（台账 #28 §5）。

响应里**不回显 env 的具体值**，只回键名（``env_keys``）：stdio 服务器的环境变量常装的是
第三方服务的令牌，设置页没有"查看"它的需求，回显只会让它出现在浏览器缓存、日志和截图里。
"""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


#: 单个工具声明（落库形态，界面原样展示与勾选）。
class McpToolPayload(BaseModel):
    name: str
    description: str = ""
    input_schema: dict = Field(default_factory=dict)
    read_only: bool = True


class McpServerIn(BaseModel):
    """创建/更新（PUT 语义：整份提交，未传的字段取默认值）。"""

    name: str
    transport: str = "http"
    url: str = ""
    command: str = ""
    args: list[str] = Field(default_factory=list)
    env: dict[str, str] = Field(default_factory=dict)
    enabled: bool = False
    read_only: bool = True
    #: 首次启用 stdio 服务器时必须为 True：界面已勾选「我了解该命令会以当前用户权限在
    #: 本机运行」并展示了完整命令行。HTTP 服务器不需要这个确认。
    accept_local_execution: bool = False


class McpServerOut(BaseModel):
    id: int
    name: str
    transport: str
    url: str
    command: str
    args: list[str]
    env_keys: list[str]
    enabled: bool
    read_only: bool
    #: 完整命令行（stdio 专用）：界面要原样展示给用户，让"我同意它在本机运行"这句话有依据。
    command_line: str
    tools: list[McpToolPayload]
    visible_tool_count: int
    last_ok_at: datetime | None
    last_error: str


class McpServerListOut(BaseModel):
    servers: list[McpServerOut]


class McpProbeOut(BaseModel):
    server_name: str
    protocol_version: str
    server_info: dict
    tools: list[McpToolPayload]
    hidden_write_tools: int


class McpAllowedToolsIn(BaseModel):
    tools: list[McpToolPayload] = Field(default_factory=list)


__all__ = [
    "McpAllowedToolsIn",
    "McpProbeOut",
    "McpServerIn",
    "McpServerListOut",
    "McpServerOut",
    "McpToolPayload",
]
