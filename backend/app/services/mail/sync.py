# SPDX-License-Identifier: Apache-2.0
"""同步编排：建批次 → 列文件夹 → 逐页拉取 → 删除对账 → 正文落库。

契约第 3 节的入口都在这一个模块：

- `start_sync`：为每个账户建 `mail_sync_run` 并交给后台线程（可注入 runner）；
- `run_sync_run`：后台线程入口，自己建 Session；
- `sync_account_now`：同步执行（测试/手动接口用），返回计数摘要；
- `reconcile_message_flags`：本地标志 → 远端 STORE（委托 flags 模块）；
- `ensure_body`：详情页按需补正文/附件（BODY.PEEK，不改已读）。

可信快照判定：只有"本批次对该文件夹做了完整整夹遍历（first/full 或
UIDVALIDITY 重建）且没有分页错误"才 `trusted=True`，只有它允许设置/清除墓碑。
增量批次、分页中断、认证/网络失败一律不删本地数据。

日志只记计数、角色与错误码：不记正文、地址、授权码或令牌。
"""

from __future__ import annotations

import logging
import os
import threading
from datetime import timedelta

from sqlalchemy.orm import Session

from ...models.mail_account import (
    MAIL_ACCOUNT_ACTIVE,
    MAIL_ACCOUNT_REAUTH_REQUIRED,
    MAIL_FOLDER_ARCHIVE,
    MAIL_FOLDER_DRAFTS,
    MAIL_FOLDER_INBOX,
    MAIL_FOLDER_SENT,
    MAIL_FOLDER_SPAM,
    MAIL_SYNCED_FOLDER_ROLES,
    MailAccount,
    MailFolder,
)
from ...models.mail_sync import (
    MAIL_SYNC_MODE_FULL,
    MAIL_SYNC_MODE_INCREMENTAL,
    MAIL_SYNC_STATUS_FAILED,
    MAIL_SYNC_STATUS_PARTIAL,
    MAIL_SYNC_STATUS_RUNNING,
    MAIL_SYNC_STATUS_SUCCEEDED,
    MAIL_SYNC_TRIGGER_MANUAL,
    MailSyncRun,
)
from ...models.profile import utcnow
from . import sync_store
from .body import MailBodyUnavailable, ensure_body
from .common import dataset_key
from .flags import set_message_flags
from .provider.base import MailProvider, MailProviderError

logger = logging.getLogger(__name__)

DEFAULT_FIRST_SYNC_DAYS = 90
DEFAULT_PAGE_SIZE = 200
MAX_PAGES_PER_FOLDER = 1000
#: 每轮同步补正文的条数上限（超出的由详情页 ensure_body 按需补）。
DEFAULT_BODY_LIMIT = 50
#: 文件夹同步顺序：收件箱优先（列表页最常看），草稿/垃圾邮件排在后面。
_FOLDER_ORDER = {
    MAIL_FOLDER_INBOX: 0,
    MAIL_FOLDER_SENT: 1,
    MAIL_FOLDER_ARCHIVE: 2,
    MAIL_FOLDER_DRAFTS: 3,
    MAIL_FOLDER_SPAM: 4,
}


class MailSyncError(Exception):
    def __init__(self, message: str, *, code: str = "sync_failed", retryable: bool = True):
        super().__init__(message)
        self.message = message
        self.code = code
        self.retryable = retryable


def _safe_error(value: str) -> str:
    """错误进库前截断并压成一行（事件/日志不落正文与地址）。"""
    return " ".join(str(value or "").split())[:300]


def _provider_for(db: Session, account: MailAccount, provider_factory=None) -> MailProvider:
    if provider_factory is not None:
        return provider_factory(account)
    from .accounts import build_provider_for_account

    return build_provider_for_account(db, account)


def _body_limit() -> int:
    raw = os.environ.get("MAIL_SYNC_BODY_LIMIT", "")
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return DEFAULT_BODY_LIMIT
    return max(0, min(value, 500))


# ===== 公开入口 =====


def start_sync(
    db: Session,
    *,
    account_ids: list[int] | None = None,
    trigger: str = MAIL_SYNC_TRIGGER_MANUAL,
    full: bool = False,
    runner=None,
) -> list[int]:
    """为账户建同步批次并启动执行；返回 run_id 列表。"""
    query = db.query(MailAccount).filter(
        MailAccount.dataset_key == dataset_key(),
        MailAccount.status == MAIL_ACCOUNT_ACTIVE,
    )
    if account_ids:
        query = query.filter(MailAccount.id.in_([int(item) for item in account_ids]))
    accounts = query.order_by(MailAccount.id.asc()).all()
    run_ids: list[int] = []
    for account in accounts:
        run = MailSyncRun(
            dataset_key=dataset_key(),
            account_id=account.id,
            trigger=trigger,
            mode=MAIL_SYNC_MODE_FULL
            if (full or account.last_sync_at is None)
            else MAIL_SYNC_MODE_INCREMENTAL,
            status=MAIL_SYNC_STATUS_RUNNING,
            started_at=utcnow(),
        )
        db.add(run)
        db.flush()
        run_ids.append(int(run.id))
    db.commit()
    for run_id in run_ids:
        if runner is not None:
            runner(run_id)
        else:
            threading.Thread(
                target=run_sync_run,
                args=(run_id,),
                name=f"resumeforge-mail-sync-{run_id}",
                daemon=True,
            ).start()
    logger.info("邮件同步批次已创建 trigger=%s runs=%s", trigger, len(run_ids))
    return run_ids


def run_sync_run(run_id: int) -> None:
    """后台线程入口：自建 Session；任何异常都收在批次状态里，绝不外抛。"""
    from ... import database as app_database

    with app_database.SessionLocal() as db:
        run = db.get(MailSyncRun, int(run_id))
        if run is None:
            return
        try:
            _execute_run(db, run)
        except Exception:  # noqa: BLE001 - 后台线程必须收尾
            logger.exception("邮件同步线程异常退出 run_id=%s", run_id)
            db.rollback()
            _fail_run(db, run, "同步过程中发生内部错误，请稍后重试")


def sync_account_now(
    db: Session,
    account_id: int,
    *,
    trigger: str,
    full: bool,
    provider_factory=None,
) -> dict:
    """同步执行一个账户（测试入口 / 手动接口），返回本次批次摘要。"""
    account = db.get(MailAccount, int(account_id))
    if account is None or account.dataset_key != dataset_key():
        raise MailSyncError("邮箱账户不存在", code="not_found", retryable=False)
    run = MailSyncRun(
        dataset_key=dataset_key(),
        account_id=account.id,
        trigger=trigger,
        mode=MAIL_SYNC_MODE_FULL
        if (full or account.last_sync_at is None)
        else MAIL_SYNC_MODE_INCREMENTAL,
        status=MAIL_SYNC_STATUS_RUNNING,
        started_at=utcnow(),
    )
    db.add(run)
    db.flush()
    db.commit()
    _execute_run(db, run, provider_factory=provider_factory)
    db.refresh(run)
    return {
        "run_id": int(run.id),
        "account_id": int(account.id),
        "status": run.status,
        "trusted": bool(run.trusted),
        "mode": run.mode,
        "fetched_count": int(run.fetched_count or 0),
        "updated_count": int(run.updated_count or 0),
        "deleted_count": int(run.deleted_count or 0),
        "folder_results": list(run.folder_results or []),
        "error": run.error or "",
    }


def reconcile_message_flags(
    db: Session,
    message_id: int,
    *,
    is_read: bool | None,
    is_starred: bool | None,
    provider_factory=None,
) -> None:
    """本地标志改动的唯一入口（远端 STORE 成功才落库；失败抛 MailFlagError）。

    `provider_factory` 只给测试/离线环境注入；生产默认按账户构建真实 Provider。
    """
    set_message_flags(
        db,
        message_id,
        is_read=is_read,
        is_starred=is_starred,
        provider_factory=provider_factory,
    )


# ===== 编排 =====


def _execute_run(db: Session, run: MailSyncRun, *, provider_factory=None) -> None:
    run_id = int(run.id)
    account = db.get(MailAccount, run.account_id)
    if account is None:
        _fail_run(db, run, "邮箱账户不存在")
        return
    try:
        provider = _provider_for(db, account, provider_factory)
    except MailProviderError as exc:
        _handle_provider_failure(db, run, account, exc)
        return
    try:
        outcomes = _sync_account(db, run, account, provider)
    except MailProviderError as exc:
        _handle_provider_failure(db, run, account, exc)
        return
    except Exception:  # noqa: BLE001 - 批次失败要落库，不能留 running 幽灵
        logger.exception("邮件同步失败 run_id=%s", run_id)
        db.rollback()
        _fail_run(db, run, "同步过程中发生内部错误，请稍后重试")
        return
    finally:
        provider.close()
    _finish_run(db, run, account, outcomes)


def _handle_provider_failure(
    db: Session, run: MailSyncRun, account: MailAccount, exc: MailProviderError
) -> None:
    db.rollback()
    run = db.get(MailSyncRun, run.id) or run
    run.status = MAIL_SYNC_STATUS_FAILED
    run.finished_at = utcnow()
    run.trusted = False
    run.error = _safe_error(exc.message)
    account = db.get(MailAccount, account.id) or account
    if exc.code == "auth_failed":
        account.status = MAIL_ACCOUNT_REAUTH_REQUIRED
        account.status_reason = "邮箱授权已失效，请重新授权该邮箱"
    account.last_sync_error = _safe_error(exc.message)
    db.commit()
    logger.info("邮件同步失败 run_id=%s code=%s", run.id, exc.code)


def _fail_run(db: Session, run: MailSyncRun, message: str) -> None:
    db.rollback()
    run = db.get(MailSyncRun, run.id) or run
    run.status = MAIL_SYNC_STATUS_FAILED
    run.finished_at = utcnow()
    run.trusted = False
    run.error = _safe_error(message)
    db.commit()


def _sync_account(
    db: Session, run: MailSyncRun, account: MailAccount, provider: MailProvider
) -> list[sync_store.FolderOutcome]:
    remote_folders = provider.list_folders()
    mapping = sync_store.upsert_folders(db, account, remote_folders)
    db.flush()
    first_sync = run.mode == MAIL_SYNC_MODE_FULL
    first_sync_days = _first_sync_days(account)
    window_start = utcnow() - timedelta(days=first_sync_days)
    outcomes: list[sync_store.FolderOutcome] = []
    ordered = sorted(
        (
            (remote, mapping[remote.name])
            for remote in remote_folders
            if remote.name in mapping and mapping[remote.name].role in MAIL_SYNCED_FOLDER_ROLES
        ),
        key=lambda pair: _FOLDER_ORDER.get(pair[1].role, 9),
    )
    for remote, folder in ordered:
        outcome = _sync_folder(
            db,
            run=run,
            account=account,
            provider=provider,
            remote=remote,
            folder=folder,
            first_sync=first_sync,
            window_start=window_start,
        )
        if outcome is not None:
            outcomes.append(outcome)
        db.commit()
    _fetch_bodies(db, run=run, account=account, provider=provider, outcomes=outcomes)
    _apply_recognition(db, outcomes)
    return outcomes


def _apply_recognition(db: Session, outcomes: list[sync_store.FolderOutcome]) -> None:
    from . import recognition

    recognition.refresh_envelope_recognition(db, [outcome.folder_id for outcome in outcomes])


def _first_sync_days(account: MailAccount) -> int:
    options = account.sync_options or {}
    value = options.get("first_sync_days")
    if value is None:
        try:
            from ...config import get_settings

            value = get_settings().mail_first_sync_days
        except Exception:  # noqa: BLE001 - 配置不可用时用默认值
            value = DEFAULT_FIRST_SYNC_DAYS
    try:
        days = int(value)
    except (TypeError, ValueError):
        return DEFAULT_FIRST_SYNC_DAYS
    return max(1, min(days, 365))


def _sync_folder(
    db: Session,
    *,
    run: MailSyncRun,
    account: MailAccount,
    provider: MailProvider,
    remote,
    folder: MailFolder,
    first_sync: bool,
    window_start,
) -> sync_store.FolderOutcome | None:
    uidvalidity_changed = bool(
        folder.uidvalidity
        and remote.uidvalidity
        and int(remote.uidvalidity) != int(folder.uidvalidity)
    )
    if uidvalidity_changed:
        sync_store.reset_folder_uid_space(db, folder, int(remote.uidvalidity))
        db.flush()
    folder.uidvalidity = int(remote.uidvalidity or folder.uidvalidity or 0)
    folder.uidnext = int(remote.uidnext or 0)
    outcome = sync_store.FolderOutcome(
        folder_id=int(folder.id),
        role=folder.role,
        uidvalidity=int(folder.uidvalidity or 0),
        effective_full=bool(first_sync or uidvalidity_changed),
    )
    since_uid = 0 if outcome.effective_full else int(folder.last_uid or 0)
    # UIDVALIDITY 重建 = 整个文件夹重扫（不能用 90 天窗口，否则旧窗口外的行会被误判删除）；
    # 首次/手动完整同步按 90 天窗口（收件箱与已发送同窗口，取宽的那一边）。
    since_date = window_start if (outcome.effective_full and not uidvalidity_changed) else None
    pages = 0
    try:
        while True:
            pages += 1
            if pages > MAX_PAGES_PER_FOLDER:
                outcome.error = "分页过多，本次未完成完整遍历"
                outcome.complete = False
                break
            page = provider.fetch_page(
                remote,
                since_uid=since_uid,
                since_date=since_date if since_uid == 0 else None,
                limit=DEFAULT_PAGE_SIZE,
            )
            if page.uidvalidity:
                folder.uidvalidity = int(page.uidvalidity)
                outcome.uidvalidity = int(page.uidvalidity)
            if page.uidnext:
                folder.uidnext = int(page.uidnext)
            for summary in page.messages:
                _row, created = sync_store.apply_summary(
                    db, account=account, folder=folder, summary=summary, run=run
                )
                outcome.seen_uids.add(int(summary.uid))
                outcome.fetched += 1
                if not created:
                    outcome.updated += 1
            db.flush()
            next_cursor = max([int(page.highest_uid or 0), *outcome.seen_uids, since_uid])
            if next_cursor <= since_uid and page.messages:
                # 游标没推进 = 服务器返回重复页；不能当作"完整"去做删除对账。
                outcome.error = "分页游标未推进，本次未完成完整遍历"
                outcome.complete = False
                break
            since_uid = next_cursor
            if page.complete:
                outcome.complete = True
                break
    except MailProviderError as exc:
        outcome.error = _safe_error(exc.message)
        outcome.complete = False
        logger.info("邮件文件夹同步失败 folder_id=%s code=%s", folder.id, exc.code)
    outcome.last_uid = int(since_uid or 0)
    # 收尾（游标/删除对账）的数据库错误必须让整轮失败：一旦 rollback 掉本事务，
    # 前面 upsert 的文件夹行会一起消失，后续文件夹再写消息就会撞外键。宁可整轮
    # failed 由用户重试，也不要在"文件夹行已不存在"的状态下继续写。
    sync_store.finish_folder(db, folder=folder, outcome=outcome, run=run)
    return outcome


def _fetch_bodies(
    db: Session,
    *,
    run: MailSyncRun,
    account: MailAccount,
    provider: MailProvider,
    outcomes: list[sync_store.FolderOutcome],
) -> None:
    """同步窗口内补正文（条数有上限；超出的由详情页 ensure_body 按需拉）。"""
    from .body import fetch_pending_bodies

    fetch_pending_bodies(
        db,
        account=account,
        provider=provider,
        folder_ids=[outcome.folder_id for outcome in outcomes],
        limit=_body_limit(),
    )
    _ = run


def _finish_run(
    db: Session,
    run: MailSyncRun,
    account: MailAccount,
    outcomes: list[sync_store.FolderOutcome],
) -> None:
    run = db.get(MailSyncRun, run.id) or run
    account = db.get(MailAccount, account.id) or account
    run.folder_results = [outcome.result_dict() for outcome in outcomes]
    run.fetched_count = sum(outcome.fetched for outcome in outcomes)
    run.updated_count = sum(outcome.updated for outcome in outcomes)
    run.deleted_count = sum(outcome.deleted for outcome in outcomes)
    errors = [outcome.error for outcome in outcomes if outcome.error]
    complete_snapshot = bool(outcomes) and all(
        outcome.complete and not outcome.error and outcome.effective_full for outcome in outcomes
    )
    run.trusted = complete_snapshot
    run.finished_at = utcnow()
    if not errors:
        run.status = MAIL_SYNC_STATUS_SUCCEEDED
    elif run.fetched_count or any(outcome.complete for outcome in outcomes):
        run.status = MAIL_SYNC_STATUS_PARTIAL
    else:
        run.status = MAIL_SYNC_STATUS_FAILED
    run.error = _safe_error(errors[0]) if errors else ""
    account.last_sync_at = utcnow()
    account.last_sync_error = run.error
    db.commit()
    logger.info(
        "邮件同步完成 account_id=%s status=%s trusted=%d fetched=%s deleted=%s",
        account.id,
        run.status,
        int(complete_snapshot),
        run.fetched_count,
        run.deleted_count,
    )


__all__ = [
    "DEFAULT_BODY_LIMIT",
    "DEFAULT_FIRST_SYNC_DAYS",
    "DEFAULT_PAGE_SIZE",
    "MAX_PAGES_PER_FOLDER",
    "MailBodyUnavailable",
    "MailSyncError",
    "ensure_body",
    "reconcile_message_flags",
    "run_sync_run",
    "start_sync",
    "sync_account_now",
]
