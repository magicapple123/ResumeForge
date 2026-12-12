# SPDX-License-Identifier: Apache-2.0
"""Q-10 邮件域任务 handler（#22 邮件 AI 分类）。

模块归属：本文件**只**放邮件相关 kind，避免与面试 / 解析两路的改动并行编辑同一文件。
本文件必须保持可导入，否则 ``ai_task_registry`` 的"导入即注册"会整体失败
（表现成所有 kind 都变成"未知任务类型"）。

形状与 ``ai_task_handlers_q10.handle_mail_ai_draft`` 一致：自跑型、复用服务层函数、
不在这里复制业务判断。与起草不同的是这里**要写业务表**（识别视图），所以取消检查点
放在每批之间：已判完的批次保持已写入，取消只是不再继续下一批——这比"整批回滚"
对用户更有用（那封邮件确实已经被识别过了）。
"""

from __future__ import annotations

import logging
from typing import Any

from ..models.ai_task import AI_TASK_KIND_MAIL_AI_CLASSIFY
from ..services.mail_ai import apply as mail_apply
from ..services.mail_ai import classify as mail_classify
from .ai_task_registry import AiTaskHandlerError, handler_payload_field, register_ai_task_handler

logger = logging.getLogger(__name__)

#: 单批最多送多少封给模型（与 ``classify.MAX_CLASSIFY_BATCH`` 同一上限）。
_CLASSIFY_BATCH = mail_classify.MAX_CLASSIFY_BATCH


def _message_ids(raw: Any) -> list[int]:
    """把 payload 里的候选 id 收敛成去重正整数列表；脏值直接丢掉（不猜、不补）。"""
    if not isinstance(raw, (list, tuple)):
        return []
    ids: list[int] = []
    seen: set[int] = set()
    for value in raw:
        if isinstance(value, bool):
            continue
        try:
            message_id = int(value)
        except (TypeError, ValueError):
            continue
        if message_id <= 0 or message_id in seen:
            continue
        seen.add(message_id)
        ids.append(message_id)
    return ids


def handle_mail_ai_classify(ctx: Any) -> None:
    """批量识别选中邮件的求职分类并写回识别视图。

    payload: ``{"message_ids": [int, ...]}``。
    结果：``result_ref = {"items": [...], "skipped": int, "ai_used": bool, "error": str}``。

    分批（每批 ``_CLASSIFY_BATCH`` 封）而不是一次全发：模型单轮 prompt 有上限，
    而且批次之间正是 ``ctx.check_canceled()`` 的检查点——取消能停在"这批之后"。
    """
    ids = _message_ids(handler_payload_field(ctx.payload, "message_ids"))
    if not ids:
        raise AiTaskHandlerError("没有选择要识别的邮件")

    total = len(ids)
    batches = [ids[index : index + _CLASSIFY_BATCH] for index in range(0, total, _CLASSIFY_BATCH)]
    applied: list[dict[str, Any]] = []
    skipped = 0
    error = ""

    ctx.set_progress(5, "正在准备识别候选邮件")
    for index, batch in enumerate(batches):
        ctx.check_canceled()
        box: dict[str, Any] = {}

        async def run(batch_ids: list[int] = batch, slot: dict[str, Any] = box) -> None:
            slot["out"] = await mail_classify.classify_messages_async(ctx.session, batch_ids)

        # 经执行器的跨线程句柄驱动：取消能打断挂起的模型调用（同步 asyncio.run 不能）。
        ctx.drive(run())

        items, batch_skipped, batch_error = box.get("out") or ([], 0, "")
        skipped += int(batch_skipped or 0)
        if batch_error:
            error = str(batch_error)
            break
        if items:
            ctx.set_progress(
                int(10 + 80 * (index + 1) / len(batches)),
                f"正在写回识别结果（{index + 1}/{len(batches)} 批）",
            )
            applied.extend(mail_apply.apply_classifications(ctx.session, items))

    if error and not applied:
        # 开关未开 / 密钥未配置 / 模型不可用：没有结果要交回，让任务以可读原因失败
        # （用户要做的动作在设置页，不在这个页面）。
        raise AiTaskHandlerError(error)

    ctx.set_progress(100, "邮件识别完成")
    ctx.set_result(
        {
            "items": applied,
            "skipped": skipped,
            "ai_used": bool(applied),
            "error": error,
        }
    )


register_ai_task_handler(AI_TASK_KIND_MAIL_AI_CLASSIFY, handle_mail_ai_classify)

__all__ = ["handle_mail_ai_classify"]
