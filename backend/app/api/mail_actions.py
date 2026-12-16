# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心写操作：把误判的垃圾邮件移回收件箱（not-spam）。

读侧列表/详情在 `mail_read.py`；本模块只放会写远端的动作端点，避免读侧文件
继续贴 500 行预算。错误码沿用 flags 端点风格：404 邮件不存在，409 状态不合法
或当前邮箱不支持移动，detail 为服务层中文文案。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..services.mail.move import MailMoveError, mark_message_not_spam
from .mail_common import get_message

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])


@router.post("/messages/{message_id}/not-spam", status_code=204)
def mark_not_spam(message_id: int, db: Session = Depends(get_db)):
    message = get_message(db, message_id)
    try:
        mark_message_not_spam(db, message)
    except MailMoveError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return None
