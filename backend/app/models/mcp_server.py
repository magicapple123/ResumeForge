# SPDX-License-Identifier: Apache-2.0
"""MCP 服务器注册表（台账 #28）：一台用户显式配置过的 MCP 服务器 = 一行。

**为什么是表而不是 ``global_settings.json`` 里的一个数组**：每台服务器都要存"上次连上
是什么时候 / 上次报的什么错"，这是一条会被覆盖写的状态，放进全局设置会让整份设置文件
在每次连接测试时被重写（那份文件同时装着密钥，写坏的代价远高于一条 UPDATE）。

结构上的四条取舍：

1. **``name`` 唯一且是工具名的组成部分**（``mcp__<server>__<tool>``）：重名会让"把调用
   路由到哪台服务器"变成随机行为，所以唯一性由数据库兜底，服务层只做提前报错。
2. **``url`` / ``command`` 互斥**：``transport`` 决定读哪一列，另一列留空字符串而不是
   NULL——本仓库既有的可空列都带语义（``last_ok_at`` = 从没连上），混合两种"空"会让读侧
   每处都要判两次。
3. **``env_json`` 只存用户显式填的键值**，启动子进程时**不继承**本进程环境里的密钥
   （见 ``services/mcp/stdio_transport.py``）：stdio 服务器的环境变量是这个应用能给出的
   最敏感输入之一，默认继承等于把模型 Key、代理口令一起交给第三方命令。
4. **``allowed_tools_json`` 存的是"清单 + 声明"，不只存名字**：工具描述与入参 schema 必须
   在**不联网**的前提下就能组装成 OpenAI 工具声明（``services/mcp/registry.py``），否则
   每轮对话都要打一次远端的 ``tools/list``，离线或被对方限流时整个助手都会卡住。
   形态：``[{"name": str, "description": str, "input_schema": dict, "read_only": bool}]``。

``enabled`` 默认 **False**：新增即禁用，与"工具默认全禁"的口径一致——注册一台服务器
不等于允许模型使用它。
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow

#: 传输方式（开放标签：新增一种只加常量 + 一支传输实现）。
TRANSPORT_HTTP = "http"
TRANSPORT_STDIO = "stdio"
MCP_TRANSPORTS: tuple[str, ...] = (TRANSPORT_HTTP, TRANSPORT_STDIO)

#: 工具名的前缀（``mcp__<server>__<tool>``）。与内置工具撞名的可能性靠它排除。
MCP_TOOL_PREFIX = "mcp__"
MCP_TOOL_SEPARATOR = "__"

#: ``name`` 的合法字符集：它会被拼进工具名，而工具名要能安全地出现在 JSON 里、
#: 也要能被模型原样复述。因此只允许小写字母、数字、下划线与连字符。
MCP_NAME_MAX_LENGTH = 64


class McpServer(Base):
    """一台 MCP 服务器的配置与最近一次连接结果。"""

    __tablename__ = "mcp_server"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    #: 展示名，同时是工具名的中段（``mcp__<name>__<tool>``）。
    name: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    #: ``http`` | ``stdio``。
    transport: Mapped[str] = mapped_column(String(8), nullable=False, default=TRANSPORT_HTTP)
    #: HTTP 传输的 endpoint（streamable HTTP，单个 URL）。
    url: Mapped[str] = mapped_column(String(512), nullable=False, default="")
    #: stdio 传输的可执行文件（用户显式填写，不做白名单）。
    command: Mapped[str] = mapped_column(String(256), nullable=False, default="")
    #: stdio 传输的参数字符串数组（JSON 文本）。
    args_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    #: 用户显式填写的环境变量（JSON 对象文本），不继承本进程环境。
    env_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
    #: 是否允许模型使用这台服务器；默认**禁用**。
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    #: 只下发只读工具（名字启发式 + 白名单双保险），默认 True（fail-closed）。
    read_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    #: 用户勾选允许的工具清单（含声明），JSON 数组文本。
    allowed_tools_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, default=utcnow)
    #: 最近一次 ``initialize + tools/list`` 成功的时间；NULL = 从没连上过。
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    #: 最近一次失败原因（面向用户，截断后写库）；成功时清空。
    last_error: Mapped[str] = mapped_column(Text, nullable=False, default="")
