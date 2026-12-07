# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：AI 起草、AI 分类建议与生成状态。

AI 只生成可编辑草稿 / 分类建议，**不自动发送、不自动改求职数据**；模型固定
deepseek-flash，密钥只从进程环境 DEEPSEEK_API_KEY 读取。未配置时接口返回可读降级信息
（HTTP 200 + degraded/error 或 409），由界面提示用户配置环境变量。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.mail_content import MailThread
from ..schemas.mail_ai import (
    MailAiClassifyIn,
    MailAiClassifyItemOut,
    MailAiClassifyOut,
    MailAiDraftIn,
    MailAiDraftOut,
    MailAiPreferencesOut,
    MailAiPreferencesUpdate,
    MailAiStatusOut,
)
from .mail_common import current_dataset_key, get_message

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])


def _drafts_module():
    from ..services.mail_ai import drafts as module

    return module


def _classify_module():
    from ..services.mail_ai import classify as module

    return module


def _llm_module():
    from ..services.mail_ai import llm as module

    return module


@router.get("/ai/status", response_model=MailAiStatusOut)
def read_ai_status(db: Session = Depends(get_db)):
    try:
        status = _llm_module().ai_status()
    except Exception:  # noqa: BLE001 - AI 模块异常不能拖垮页面
        status = {"configured": False, "model": "deepseek-flash", "reason": ""}
    classify_enabled = False
    try:
        from ..services.mail.settings import get_mail_settings

        classify_enabled = bool(get_mail_settings(db).get("ai_classify_enabled", False))
    except Exception:  # noqa: BLE001
        classify_enabled = False
    return MailAiStatusOut(
        configured=bool(status.get("configured")),
        model=str(status.get("model") or "deepseek-flash"),
        reason=str(status.get("reason") or ""),
        classify_enabled=classify_enabled,
    )


@router.post("/ai/draft", response_model=MailAiDraftOut)
def generate_draft(payload: MailAiDraftIn, db: Session = Depends(get_db)):
    if payload.message_id is not None:
        get_message(db, payload.message_id)
    try:
        return _drafts_module().generate_draft(db, payload)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001 - 模型/网络失败降级为可读信息
        logger.warning("AI 起草失败：%s", type(exc).__name__)
        return MailAiDraftOut(
            model="deepseek-flash",
            degraded=True,
            error="AI 起草暂时不可用，请检查模型配置后重试",
        )


@router.get("/ai/preferences", response_model=MailAiPreferencesOut)
def read_preferences(db: Session = Depends(get_db)):
    data = _drafts_module().get_draft_preferences(db)
    return MailAiPreferencesOut(**data)


@router.put("/ai/preferences", response_model=MailAiPreferencesOut)
def write_preferences(payload: MailAiPreferencesUpdate, db: Session = Depends(get_db)):
    data = payload.model_dump()
    clear = bool(data.pop("clear", False))
    if clear:
        data = {"tone": "", "length": "", "language": "", "instruction": ""}
    saved = _drafts_module().save_draft_preferences(db, data)
    return MailAiPreferencesOut(**saved)


@router.post("/ai/classify", response_model=MailAiClassifyOut)
def classify(payload: MailAiClassifyIn, db: Session = Depends(get_db)):
    if not payload.message_ids:
        raise HTTPException(status_code=400, detail="没有选择要识别的邮件")
    messages = [get_message(db, message_id) for message_id in payload.message_ids]
    from ..services.mail.settings import get_mail_settings

    if not bool(get_mail_settings(db).get("ai_classify_enabled", False)):
        return MailAiClassifyOut(
            items=[], skipped=len(messages), ai_used=False, error="AI 识别未开启"
        )
    try:
        items, skipped, error = _classify_module().classify_messages(
            db, [message.id for message in messages]
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("AI 分类失败：%s", type(exc).__name__)
        return MailAiClassifyOut(items=[], skipped=len(messages), error="AI 识别暂时不可用")
    applied = [_apply_classification(db, item) for item in items]
    return MailAiClassifyOut(
        items=[MailAiClassifyItemOut(**item) for item in applied],
        skipped=skipped,
        ai_used=bool(applied),
        error=str(error or ""),
    )


def _apply_classification(db: Session, item: dict) -> dict:
    """把 AI 建议写进识别视图（不是求职数据）；手动纠正过的话一律不覆盖。"""
    if not item.get("message_id"):
        return dict(item)
    message = get_message(db, int(item["message_id"]))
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
            and thread.dataset_key == current_dataset_key()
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
