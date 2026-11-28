# SPDX-License-Identifier: Apache-2.0
"""Agent 任务的「需要你确认」与「到终态」两类通知的唯一出口（#27 / #32）。

为什么单独成模块：审批闸门有两个入口——用户在任务卡上点「等待审批」（API 层）与
**执行器跑到 approval 步骤自动停下**（runner）。两处各写一份 emit 必然漂移
（dedupe_key 写错就等于重复打扰或永远不提醒），所以集中在这里，两边都调用它。
#32 的终态通知同理：完成可能发生在执行器线程里（``advance_step``）、也可能发生在
API 的「完成这一步」（同一个函数）、失败则发生在 ``fail``，调用点看着有两个，但其实
只有"状态真的落到终态"这一个时刻值得说一句话。

两条口径（NOT 可互相替代）：

- **等待确认（#27）**：决策类，用户不处理任务就卡住，``dedupe_key`` 带 step_index，
  关掉「需要你确认」开关时**连 inbox 行都不写**（这条是 #27 已定的语义，不改）。
- **终态（#32）**：结果类，``dedupe_key = agent_task:{id}:{status}``。**只对终态发、
  取消不发、重复扫描不重复发**。inbox 行**不看开关**——开关（``notify_task_done``）
  是**通道级**的（要不要弹窗/出声，前端 ``interruptAllowed`` 判定），inbox 是记录，
  关掉开关只该让"别打断我"，不该让"这件事从历史里消失"（CR-29 口径：
  「关掉开关时只记 inbox，不弹、不响」）。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ..models.agent_task import (
    AGENT_TASK_STATUS_DONE,
    AGENT_TASK_STATUS_FAILED,
    AGENT_TASK_STEP_STATUS_DONE,
    AgentTask,
)
from ..models.notification import (
    NOTIFICATION_SEVERITY_INFO,
    NOTIFICATION_SEVERITY_WARNING,
    NOTIFICATION_TYPE_AGENT_TASK,
    Notification,
)
from .notification_settings import notify_allowed
from .notifications import emit
from .reminder_task_context import reminder_card_contexts

logger = logging.getLogger(__name__)

#: inbox 行里的固定引导语（没有提醒上下文时用它）。
_DEFAULT_BODY = "有一步需要你确认后才能继续"

#: 终态文案（只有这两种进 ``notify_task_terminal``；取消由用户自己点的，不通知）。
_TERMINAL_TEXTS: dict[str, str] = {
    AGENT_TASK_STATUS_DONE: "已完成",
    AGENT_TASK_STATUS_FAILED: "失败",
}

#: 任务类型（``params.kind``，见 ``assistant_tools/task_tools.py``）→ 人话名词。
#:
#: 为什么不用 ``task.title`` 当主语：标题是**计划**的措辞（"从链接导入岗位（最多 10 条）"），
#: 通知里要的是"哪一类事结束了"。表里没有的类型（提醒卡、手动卡、未来的新 kind）
#: 退回标题——不猜、也不给用户看 ``resume_pipeline`` 这种内部名。
KIND_NOUNS: dict[str, str] = {
    "job_import": "岗位导入",
    "match_batch": "批量匹配",
    "greeting_batch": "打招呼语生成",
    "resume_batch_edit": "简历批量改写",
    "resume_pipeline": "简历流水线",
    "panel_review": "多助手评审",
    # #29 的另外两个模板：通知标题用「公司调研 / 面试复盘」，与任务卡、模板目录同一套叫法。
    "company_research": "公司调研",
    "interview_review": "面试复盘",
}
#: 任务卡在首页「任务」区（与 ``task_tools.TASK_LINK`` 逐字一致）：通知点进去就是那张卡。
TERMINAL_DEEP_LINK = "/"
#: 正文是"一行结果摘要"，超长就截断（任务行/通知行都不是日志）。
_MAX_BODY_CHARS = 120


def _task_kind(task: AgentTask) -> str:
    """任务类型标签；``params`` 是自由 JSON，脏数据按"没有类型"处理。"""
    params = task.params if isinstance(task.params, dict) else {}
    return str(params.get("kind") or "").strip()


def _subject(task: AgentTask) -> str:
    """通知标题里"哪件事"：优先类型名词，退回任务标题，最后才是兜底。"""
    noun = KIND_NOUNS.get(_task_kind(task))
    if noun:
        return noun
    return (task.title or "").strip() or "助手任务"


def _ordered_steps(task: AgentTask) -> list:
    """步骤按 ``step_index`` 排序（关系集合不保证顺序，正文取"最后一步"要稳定）。"""
    return sorted(list(task.steps or []), key=lambda step: int(step.step_index or 0))


def _summary_line(task: AgentTask) -> str:
    """一行结果摘要：完成说"共几步、最后一步干了什么"，失败说第一行错误。"""
    if task.status == AGENT_TASK_STATUS_FAILED:
        first_line = (
            (task.error or "").strip().splitlines()[0] if (task.error or "").strip() else ""
        )
        return (first_line or "任务执行失败")[:_MAX_BODY_CHARS]
    steps = _ordered_steps(task)
    if not steps:
        return "任务已完成"
    finished = [step for step in steps if step.status == AGENT_TASK_STEP_STATUS_DONE]
    last_title = (finished[-1].title or "").strip() if finished else ""
    head = f"共 {len(steps)} 步已完成"
    return f"{head}：{last_title}"[:_MAX_BODY_CHARS] if last_title else head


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
        type=NOTIFICATION_TYPE_AGENT_TASK,
        severity=NOTIFICATION_SEVERITY_WARNING,
        title=f"「{title}」等你确认",
        body=body,
        deep_link=TERMINAL_DEEP_LINK,
        dedupe_key=f"agent-task-waiting:{int(task.id)}:{int(step_index)}",
    )
    db.commit()


def notify_task_terminal(db: Session, task: AgentTask) -> Notification | None:
    """任务进入终态（done / failed）时写一条 inbox 行；非终态什么都不做。

    幂等口径是 ``dedupe_key = agent_task:{id}:{status}``：重复推进（条件写的幂等返回、
    执行器与 API 都走到同一步）只留第一行，**不会因为扫了两次就提醒两次**。取消不发
    （``cancelled`` 是用户自己点的，不需要再告诉他自己点了）。

    **不吞异常**：通知是旁路，但"吞掉"会让失败静默；调用方按既有模式包 try/except
    （与 ``runner`` 对等待审批通知的处理一致，见 ``assistant_task_runner``）。
    """
    status = (task.status or "").strip()
    text = _TERMINAL_TEXTS.get(status)
    if text is None:
        return None
    severity = (
        NOTIFICATION_SEVERITY_WARNING
        if status == AGENT_TASK_STATUS_FAILED
        else NOTIFICATION_SEVERITY_INFO
    )
    return emit(
        db,
        type=NOTIFICATION_TYPE_AGENT_TASK,
        severity=severity,
        title=f"{_subject(task)}{text}",
        body=_summary_line(task),
        deep_link=TERMINAL_DEEP_LINK,
        dedupe_key=f"agent_task:{int(task.id)}:{status}",
    )


def notify_task_terminal_safely(db: Session, task: AgentTask) -> None:
    """``notify_task_terminal`` 的旁路包装：写库/提交失败只记日志，不改变任务终态。

    终态本身已经提交过了——这里失败最多是"少一条通知"，绝不能反过来把一次成功的
    任务完成变成 500。
    """
    try:
        notify_task_terminal(db, task)
        db.commit()
    except Exception:  # noqa: BLE001 - 通知是旁路，绝不回滚已提交的终态
        logger.warning("任务终态通知写入失败 task_id=%s", getattr(task, "id", "?"), exc_info=True)
        db.rollback()


__all__ = [
    "KIND_NOUNS",
    "TERMINAL_DEEP_LINK",
    "notify_task_terminal",
    "notify_task_terminal_safely",
    "notify_waiting_approval",
]
