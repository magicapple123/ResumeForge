# SPDX-License-Identifier: Apache-2.0
"""邮件 AI 分类结果的落库（识别视图 + 未锁定会话的类别）。

为什么独立成模块：这段逻辑原先写在 ``api/mail_ai.py`` 的路由函数里，**任务化之后
两处要共用**——同步端点 ``POST /mail/ai/classify`` 与后台任务
``kind=mail_ai_classify`` 必须写同一份视图。把它留在路由里就只能复制一份，复制一次
就会有两份"谁能覆盖谁"的判断逐渐走样。

边界（与 ``classify.py`` 的"不写库"互补）：分类服务只出建议，**写不写**由这里决定：

1. 邮件的 ``recognition`` 永远写（这是"识别视图"，不碰求职数据）；
2. 会话的 ``category`` / ``job_related`` 只在 ``job_view == "auto"`` 且未被手动改过
   （``link_source`` / ``job_related_source`` 都不是 manual）时才写——用户的手动判断
   优先，AI 不得覆盖。
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from ...models.mail_content import MailMessage, MailThread
from ...runtime import dataset_scope


def _message_or_404(db: Session, message_id: int) -> MailMessage:
    """按当前数据集取邮件；不存在 / 跨数据集一律 404（与邮件中心其余读接口同口径）。"""
    message = db.get(MailMessage, message_id)
    if message is None or message.dataset_key != dataset_scope.current_dataset_id():
        raise HTTPException(status_code=404, detail="邮件不存在或已从服务器删除")
    return message


def apply_classification(db: Session, item: dict[str, Any]) -> dict[str, Any]:
    """把一条 AI 建议写进识别视图（不是求职数据）；手动纠正过的话一律不覆盖。"""
    if not item.get("message_id"):
        return dict(item)
    message = _message_or_404(db, int(item["message_id"]))
    message.recognition = {
        "category": item.get("category", "other"),
        "source": "ai",
        "reasons": item.get("reasons") or [],
        "evidence": item.get("evidence", ""),
        "suggested_status": item.get("suggested_status", ""),
    }
    if message.thread_id is not None:
        thread = db.get(MailThread, message.thread_id)
        if (
            thread is not None
            and thread.dataset_key == dataset_scope.current_dataset_id()
            and thread.job_view == "auto"
            and thread.link_source != "manual"
            and thread.job_related_source != "manual"
        ):
            category = str(item.get("category") or "other")
            thread.category = category
            if category != "other":
                thread.job_related = True
                thread.job_related_source = "ai"
            classification = dict(thread.classification or {})
            classification.update(
                {
                    "category": category,
                    "source": "ai",
                    "reasons": item.get("reasons") or [],
                    "evidence": item.get("evidence", ""),
                    "suggested_status": item.get("suggested_status", ""),
                }
            )
            thread.classification = classification
            if item.get("suggested_status") and not thread.suggested_status:
                thread.suggested_status = str(item["suggested_status"])
    db.commit()
    return dict(item)


def apply_classifications(db: Session, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """批量落地（逐条调用 :func:`apply_classification`，保持"每写一条就提交"的时序）。"""
    return [apply_classification(db, item) for item in items]


__all__ = ["apply_classification", "apply_classifications"]
