# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心 API：触发同步、同步状态与批次详情。

同步在后台线程里按账户执行（90 天首次 + 增量 + 可信快照对账），HTTP 请求立即返回
run_id；前端轮询状态。启动同步与定时同步由 main.py 的 lifespan 调 services/mail/scheduler。
"""

from __future__ import annotations

import logging
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.mail_account import MAIL_ACCOUNT_REAUTH_REQUIRED
from ..models.mail_sync import MailSyncRun
from ..schemas.mail import (
    MailPausedAccountOut,
    MailSyncRunOut,
    MailSyncStartIn,
    MailSyncStartOut,
    MailSyncStatusOut,
)
from ..services.mail import queries as mail_queries
from .mail_common import current_dataset_key

logger = logging.getLogger(__name__)

router = APIRouter(tags=["mail"])


def _sync_module():
    from ..services.mail import sync as module

    return module


def _settings_module():
    from ..services.mail import settings as module

    return module


def _run_out(run: MailSyncRun) -> MailSyncRunOut:
    return MailSyncRunOut(
        id=run.id,
        account_id=run.account_id,
        trigger=run.trigger,  # type: ignore[arg-type]
        mode=run.mode,  # type: ignore[arg-type]
        status=run.status,  # type: ignore[arg-type]
        trusted=run.trusted,
        started_at=run.started_at,
        finished_at=run.finished_at,
        fetched_count=run.fetched_count,
        updated_count=run.updated_count,
        deleted_count=run.deleted_count,
        folder_results=list(run.folder_results or []),
        error=run.error,
    )


@router.post("/sync", response_model=MailSyncStartOut)
def start_sync(payload: MailSyncStartIn, db: Session = Depends(get_db)):
    if payload.account_ids:
        rows = mail_queries.accounts_by_ids(db, current_dataset_key(), payload.account_ids)
        if len(rows) != len(payload.account_ids):
            raise HTTPException(status_code=400, detail="同步范围包含不存在的邮箱账户")
    try:
        run_ids = _sync_module().start_sync(
            db,
            account_ids=payload.account_ids,
            trigger="manual",
            full=payload.full,
        )
    except Exception as exc:  # noqa: BLE001 - 同步启动失败要给可读原因
        logger.warning("同步启动失败：%s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="同步启动失败：邮箱授权或网络不可用") from exc
    return MailSyncStartOut(run_ids=list(run_ids), started_at=datetime.now())


@router.get("/sync/status", response_model=MailSyncStatusOut)
def sync_status(db: Session = Depends(get_db)):
    runs = mail_queries.sync_runs(db, current_dataset_key())
    running = [run for run in runs if run.status == "running"]
    last_run = next((run for run in runs if run.status != "running"), None)
    settings = _settings_module().get_mail_settings(db)
    accounts = mail_queries.accounts_for_dataset(db, current_dataset_key())
    last_sync_at = max(
        (account.last_sync_at for account in accounts if account.last_sync_at is not None),
        default=None,
    )
    # 授权失效的账户被调度器有意跳过（反复登录会触发平台风控），这里只把暂停态如实
    # 回显给前端，由界面给出重新授权入口；同步执行链路不变。
    paused_accounts = [
        MailPausedAccountOut(
            id=int(account.id),
            email_address=account.email_address,
            reason=account.status_reason or "",
        )
        for account in accounts
        if account.status == MAIL_ACCOUNT_REAUTH_REQUIRED
    ]
    return MailSyncStatusOut(
        running=bool(running),
        run_ids=[run.id for run in running],
        last_run=_run_out(last_run) if last_run is not None else None,
        interval_minutes=int(settings.get("sync_interval_minutes", 5)),
        auto_sync_enabled=bool(settings.get("auto_sync_enabled", True)),
        last_sync_at=last_sync_at,
        auto_sync_paused=bool(paused_accounts),
        paused_accounts=paused_accounts,
    )


@router.get("/sync/runs/{run_id}", response_model=MailSyncRunOut)
def read_sync_run(run_id: int, db: Session = Depends(get_db)):
    run = db.get(MailSyncRun, run_id)
    if run is None or run.dataset_key != current_dataset_key():
        raise HTTPException(status_code=404, detail="同步批次不存在")
    return _run_out(run)
