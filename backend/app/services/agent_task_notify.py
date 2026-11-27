# SPDX-License-Identifier: Apache-2.0
"""「需要你确认」通知的唯一出口（#27）。

为什么单独成模块：审批闸门有两个入口——用户在任务卡上点「等待审批」（API 层）与
**执行器跑到 approval 步骤自动停下**（runner）。两处各写一份 emit 必然漂移
（dedupe_key 写错就等于重复打扰或永远不提醒），所以集中在这里，两边都调用它。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..models.agent_task import AgentTask
from .notification_settings import notify_allowed
from .notifications import emit
from .reminder_task_context import reminder_card_contexts

#: inbox 行里的固定引导语（没有提醒上下文时用它）。
_DEFAULT_BODY = "有一步需要你确认后才能继续"


def notify_waiting_approval(db: Session, task: AgentTask, step_index: int) -> None:
    """任务卡停在 ``waiting_approval`` 时写一条 inbox 行。

    ``dedupe_key`` 带 step_index：同一步重复调用幂等，换一步再提醒一次。
    关掉「任务等待」开关时不写（决策类默认开）。
    """
    if not notify_allowed(db, "task_waiting"):
        return
    title = (task.title or "").strip() or "助手任务"
    context = reminder_card_contexts(db, [task]).get(int(task.id))
    body = context.title if context is not None else _DEFAULT_BODY
    emit(
        db,
        type="agent_task",
        severity="warning",
        title=f"「{title}」等你确认",
        body=body,
        deep_link="/",
        dedupe_key=f"agent-task-waiting:{int(task.id)}:{int(step_index)}",
    )
    db.commit()


__all__ = ["notify_waiting_approval"]
