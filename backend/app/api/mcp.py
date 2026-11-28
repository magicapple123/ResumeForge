# SPDX-License-Identifier: Apache-2.0
"""``/api/mcp``：MCP 服务器注册表的界面接口（台账 #28 §5）。

==============  ==================================================================
GET  /servers   列表（含已存工具清单与最近一次连接结果）
POST /servers   新建（``enabled`` 默认 false；stdio 首次启用需显式确认本地执行）
PUT  /servers/{id}  更新（改名/换传输会清空工具白名单——工具名里含服务器名）
DEL  /servers/{id}  删除
POST /servers/{id}/test  连接测试：只做 ``initialize + tools/list``，**不调用任何工具**
PUT  /servers/{id}/tools 保存工具白名单（落库含声明，离线可组装工具清单）
==============  ==================================================================

四条边界：

- **只做校验与编排**：协议、地址策略、白名单筛选都在 :mod:`app.services.mcp`；
- **不回显 env 的值**，只回键名（见 ``schemas/mcp.py`` 模块注释）；
- **``stdio`` 服务器的"我了解它会以当前用户权限在本机运行"是所有写操作的硬门槛**：
  创建/更新时要求 ``accept_local_execution=True``，且响应里始终带完整命令行，让用户在
  任何时刻都能看到自己同意了什么。**不做命令白名单**——第三方 MCP 服务器无法穷举，
  假装能列白名单只会给出虚假的安全感；
- **本页没有任何密钥回显**，因此不另加回环守卫（与紧邻的 ``/api/settings/*`` 一致，
  跨站写入由 ``LoopbackOriginGuardMiddleware`` 统一拦）。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.mcp_server import TRANSPORT_STDIO, McpServer
from ..schemas.mcp import (
    McpAllowedToolsIn,
    McpProbeOut,
    McpServerIn,
    McpServerListOut,
    McpServerOut,
    McpToolPayload,
)
from ..services.mcp import registry
from ..services.mcp._types import McpError
from ..services.mcp.stdio_transport import describe_command

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcp", tags=["mcp"])


def _to_out(server: McpServer) -> McpServerOut:
    """把一行记录翻成响应（env 只给键名，工具给落库形态）。"""
    stored = registry.stored_tools(server)
    return McpServerOut(
        id=server.id,
        name=server.name,
        transport=server.transport,
        url=server.url,
        command=server.command,
        args=registry.decode_args(server.args_json),
        env_keys=sorted(registry.decode_env(server.env_json)),
        enabled=server.enabled,
        read_only=server.read_only,
        command_line=(
            describe_command(server.command, registry.decode_args(server.args_json))
            if server.transport == TRANSPORT_STDIO
            else ""
        ),
        tools=[McpToolPayload(**item) for item in stored],
        visible_tool_count=len(registry.visible_tool_payloads(server)),
        last_ok_at=server.last_ok_at,
        last_error=server.last_error,
    )


def _draft(payload: McpServerIn) -> registry.ServerDraft:
    return registry.ServerDraft(
        name=payload.name,
        transport=payload.transport,
        url=payload.url,
        command=payload.command,
        args=list(payload.args),
        env=dict(payload.env),
        enabled=payload.enabled,
        read_only=payload.read_only,
    )


def _require_local_confirmation(payload: McpServerIn) -> None:
    """stdio 服务器被启用时，必须显式确认"它会以当前用户权限在本机运行"。"""
    if payload.transport != TRANSPORT_STDIO or not payload.enabled:
        return
    if payload.accept_local_execution:
        return
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="启用本地命令前需要确认：该命令会以当前用户权限在本机运行",
    )


def _not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="没有这台 MCP 服务器")


@router.get("/servers", response_model=McpServerListOut)
def list_servers(db: Session = Depends(get_db)) -> McpServerListOut:
    """全部服务器（按名字排序）。"""
    return McpServerListOut(servers=[_to_out(item) for item in registry.list_servers(db)])


@router.post("/servers", response_model=McpServerOut, status_code=status.HTTP_201_CREATED)
def create_server(payload: McpServerIn, db: Session = Depends(get_db)) -> McpServerOut:
    """新建一台服务器（默认禁用；``enabled=False`` 时不触发本地执行确认）。"""
    _require_local_confirmation(payload)
    try:
        server = registry.create_server(db, _draft(payload))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except McpError as exc:
        # 地址策略拒绝：把原因键留在日志里，把可读句子回给界面。
        logger.warning("MCP 地址被拒绝：%s", exc.reason)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.message) from exc
    return _to_out(server)


@router.put("/servers/{server_id}", response_model=McpServerOut)
def update_server(
    server_id: int, payload: McpServerIn, db: Session = Depends(get_db)
) -> McpServerOut:
    """更新配置（整份提交）。"""
    server = registry.get_server(db, server_id)
    if server is None:
        raise _not_found()
    _require_local_confirmation(payload)
    try:
        updated = registry.update_server(db, server, _draft(payload))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except McpError as exc:
        logger.warning("MCP 地址被拒绝：%s", exc.reason)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.message) from exc
    return _to_out(updated)


@router.delete("/servers/{server_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_server(server_id: int, db: Session = Depends(get_db)) -> None:
    """删除一台服务器（它的工具白名单一并消失；不改任何既有数据）。"""
    server = registry.get_server(db, server_id)
    if server is None:
        raise _not_found()
    registry.delete_server(db, server)


@router.post("/servers/{server_id}/test", response_model=McpProbeOut)
def test_server(server_id: int, db: Session = Depends(get_db)) -> McpProbeOut:
    """连接测试：``initialize + tools/list``，**不调用任何工具**。

    失败时把原因写进 ``last_error`` 后再回 400——界面既要显示这次为什么失败，也要留住
    "上次错误"这一行（用户排障靠它）。
    """
    server = registry.get_server(db, server_id)
    if server is None:
        raise _not_found()
    try:
        result = registry.probe_server(db, server)
    except McpError as exc:
        logger.warning("MCP 连接测试失败：%s（%s）", server.name, exc.reason)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=exc.message) from exc
    return McpProbeOut(
        server_name=result.server_name,
        protocol_version=result.protocol_version,
        server_info=result.server_info,
        tools=[McpToolPayload(**item.to_payload()) for item in result.tools],
        hidden_write_tools=result.hidden_write_tools,
    )


@router.put("/servers/{server_id}/tools", response_model=McpServerOut)
def save_tools(
    server_id: int, payload: McpAllowedToolsIn, db: Session = Depends(get_db)
) -> McpServerOut:
    """保存工具白名单。白名单里没有的工具永远不会下发给模型。"""
    server = registry.get_server(db, server_id)
    if server is None:
        raise _not_found()
    registry.save_allowed_tools(db, server, [item.model_dump() for item in payload.tools])
    db.refresh(server)
    return _to_out(server)


__all__ = ["router"]
