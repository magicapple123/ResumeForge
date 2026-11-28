# SPDX-License-Identifier: Apache-2.0
"""长任务工具声明（18A）：task_create / task_status / task_cancel。

这三条不是"再来三个领域工具"，而是**能力轴**上的补洞：把跨轮批量活搬出对话回合
（单轮 30 轮上限不变，长活走任务卡）。注册方式与其它域一致——本文件只放声明，由
_registry.py 用 *TASK_TOOLS 追加到注册表末尾（顺序即发给模型的工具列表顺序）。
"""

from __future__ import annotations

from ..assistant_task_templates import render_kind_hint
from ._types import Tool, ToolPermission
from .task_tools import (
    TASK_KINDS,
    _preview_task_cancel,
    _preview_task_create,
    _tool_task_cancel,
    _tool_task_create,
    _tool_task_status,
)

#: 任务类型 → 参数形状。写进工具描述（模型据此知道 params 该给什么）。
#: 文案由模板目录 `assistant_task_templates.TEMPLATES` 渲染，与 enum、规划器注册表
#: 同源（#29 之前这里是三段各写一份，加模板必漏一处）。
_TASK_KIND_HINT = render_kind_hint()

TASK_TOOLS: tuple[Tool, ...] = (
    Tool(
        name="task_create",
        description=(
            "把跨轮批量活建成 Agent 任务卡（多步、可暂停/取消、重启后进度仍在）："
            "只用于预计工具调用超过 20 次的活，单轮能做完的直接做，只改一个字段不要建任务。"
            "提案卡会写明将处理 N 条、预计 M 步。" + _TASK_KIND_HINT
        ),
        parameters={
            "type": "object",
            "properties": {
                "kind": {
                    "type": "string",
                    # enum 与模板目录同源：目录里没有的 kind 模型选不到，
                    # 也不会出现"选得到但规划器没实现"的落差。
                    "enum": list(TASK_KINDS),
                    "description": "任务类型（决定 params 的形状与步骤计划）",
                },
                "params": {
                    "type": "object",
                    "description": "按 kind 提供的参数；形状见工具描述。",
                },
            },
            "required": ["kind", "params"],
        },
        handler=_tool_task_create,
        service_entry="agent_task_service.create_task",
        permission=ToolPermission.REVERSIBLE_WRITE,
        preview=_preview_task_create,
    ),
    Tool(
        name="task_status",
        description="查 Agent 任务进度：状态、已完成/总步数、当前步；不要凭记忆编进度。",
        parameters={
            "type": "object",
            "properties": {
                "task_id": {"type": "integer", "minimum": 1, "description": "任务 id"},
            },
            "required": ["task_id"],
        },
        handler=_tool_task_status,
        service_entry="agent_task_service.get_task",
        permission=ToolPermission.READ_ONLY,
    ),
    Tool(
        name="task_cancel",
        description=(
            "取消未结束的任务：已完成步骤保留，未完成不再执行；取消不可恢复。"
            "用户明确要求取消时才用。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "task_id": {"type": "integer", "minimum": 1, "description": "任务 id"},
            },
            "required": ["task_id"],
        },
        handler=_tool_task_cancel,
        service_entry="agent_task_service.cancel",
        permission=ToolPermission.REVERSIBLE_WRITE,
        preview=_preview_task_cancel,
    ),
)

__all__ = ["TASK_TOOLS"]
