# SPDX-License-Identifier: Apache-2.0
"""投投（求职助手）读取邮件的范围：默认关闭、只读、可收窄到求职邮件/会话/账户/全部。

这是**数据出网边界**，不是界面过滤：范围没开时，邮件数据一个字节都不进模型上下文。

## 两道闸门

1. **助手数据范围** mail（主 Agent 接入 data_scope/schemas）：控制"邮件"这一整类数据
   是否可见。它在升级后默认关闭，且 mail 工具归属固定为 mail（见回报里的
   TOOL_SCOPE 映射）。
2. **投投邮件读取范围**（本模块，AppSetting key = mail_assistant_scope）：
   {enabled, scope: job|current_thread|accounts|all, account_ids, thread_id}。
   默认 {enabled: false, scope: "job", account_ids: [], thread_id: null}。

两道都开才读得到。多一道不是冗余：#1 控制"这一类数据能不能给投投"，#2 控制"能给的
是哪一部分"，用户在设置页可以只授权求职邮件而无需放开整个邮箱。

## 存储与容错

设置读写**委托 A 的 services/mail/settings.py**（同一份 key、同一形状，设置页与助手
看到的是同一个开关）。A 尚未落地/导入失败时退回本模块的本地实现，保证服务层与单测
可用；两边写的都是同一个 AppSetting 键，不会出现"设置页开了、助手读不到"。

读取口径：值损坏、类型不对、scope 不认识 → 一律按**关闭**处理（fail-closed）。
这与助手其它范围"缺键全开"的口径相反是**刻意的**：邮件是升级后新增的敏感数据源，
坏一个字节绝不能变成"自动把整个收件箱开放给模型"。

## 只读

本模块只查询、绝不写邮件行：不改 is_read/is_starred，不建提醒、不推进度。唯一的写是
用户显式保存范围设置（save_assistant_scope）。
"""

from __future__ import annotations

import json
import logging
from collections.abc import Mapping
from typing import Any

from sqlalchemy import false as sql_false
from sqlalchemy import or_, select
from sqlalchemy.orm import Query, Session

from ...models.mail_content import MailMessage, MailThread
from ...models.setting import AppSetting
from ...runtime import dataset_scope

logger = logging.getLogger(__name__)

#: AppSetting 键（与 A 的 services/mail/settings.py 共用）。
SETTING_KEY = "mail_assistant_scope"

#: 范围模式（顺序即设置页展示顺序）。
SCOPE_MODES: tuple[str, ...] = ("job", "current_thread", "accounts", "all")

#: 缺键/损坏时的默认值：**关闭**，范围默认求职邮件。
DEFAULT_SCOPE: dict = {
    "enabled": False,
    "scope": "job",
    "account_ids": [],
    "thread_id": None,
}

#: 面向模型/用户的统一拒绝文案（工具与 API 共用，避免两处措辞漂移）。
DISABLED_REASON = (
    "投投的邮件读取权限尚未开启（默认关闭）。请到「设置 → 投投 → 邮件读取范围」开启后再试。"
)

SCOPE_LABELS: dict[str, str] = {
    "job": "求职邮件",
    "current_thread": "当前邮件会话",
    "accounts": "指定邮箱账户",
    "all": "全部邮件",
}


class MailReadDenied(RuntimeError):
    """邮件读取被范围门禁拒绝（message 面向模型可读，不含邮件内容）。"""


def _delegate(name: str):
    """取 A 的 services/mail/settings.py 里的同名函数；不可用时返回 None。

    函数级导入：A 的模块可能还没落地（并行开发期），模块顶层 import 会让整个邮件助手
    起不来。导入失败只意味着"用本地 fallback"，不是错误。
    """
    try:
        from ..mail import settings as service  # noqa: PLC0415 - 刻意延迟导入
    except Exception:  # noqa: BLE001 - 并行开发期 A 模块可能尚未落地
        return None
    return getattr(service, name, None)


def _as_mapping(data: object) -> Mapping[str, Any]:
    if isinstance(data, Mapping):
        return data
    for attribute in ("model_dump", "dict"):
        method = getattr(data, attribute, None)
        if callable(method):
            try:
                dumped = method()
            except Exception:  # noqa: BLE001 - 坏对象按缺省处理
                return {}
            if isinstance(dumped, Mapping):
                return dumped
    return {}


def _positive_int(value: object) -> int | None:
    try:
        number = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def normalize_assistant_scope(data: object) -> dict:
    """把任意输入规范成 {enabled, scope, account_ids, thread_id}。

    未知 scope 回落 job（默认范围），非正数账户 id/线程 id 丢弃，enabled 只认真值。
    损坏输入按默认关闭（fail-closed，见模块 docstring）。
    """
    raw = _as_mapping(data)
    scope = str(raw.get("scope") or "job").strip()
    if scope not in SCOPE_MODES:
        logger.warning("投投邮件读取范围的 scope 未知（%r），已按 job 处理", scope)
        scope = "job"
    raw_ids = raw.get("account_ids")
    account_ids: list[int] = []
    if isinstance(raw_ids, (list, tuple, set, frozenset)):
        for item in raw_ids:
            account_id = _positive_int(item)
            if account_id is not None and account_id not in account_ids:
                account_ids.append(account_id)
    thread_id = _positive_int(raw.get("thread_id"))
    return {
        "enabled": bool(raw.get("enabled", False)),
        "scope": scope,
        "account_ids": account_ids,
        "thread_id": thread_id,
    }


def _read_local(db: Session) -> dict:
    row = db.get(AppSetting, SETTING_KEY)
    if row is None:
        return dict(DEFAULT_SCOPE)
    try:
        parsed = json.loads(row.value)
    except (json.JSONDecodeError, TypeError):
        logger.warning("投投邮件读取范围设置损坏，已按关闭处理")
        return dict(DEFAULT_SCOPE)
    if not isinstance(parsed, dict):
        logger.warning("投投邮件读取范围设置不是对象，已按关闭处理")
        return dict(DEFAULT_SCOPE)
    return normalize_assistant_scope(parsed)


def get_assistant_scope(db: Session) -> dict:
    """读当前投投邮件读取范围；缺键/损坏一律关闭。

    优先委托 A 的 services/mail/settings.get_assistant_scope（设置页与助手同源），
    失败时退回本地读取同一个 AppSetting 键。
    """
    reader = _delegate("get_assistant_scope")
    if reader is not None:
        try:
            return normalize_assistant_scope(reader(db))
        except Exception:  # noqa: BLE001 - 委托失败退回本地实现，不阻断读取
            logger.warning("读取投投邮件范围（mail/settings）失败，退回本地读取")
    return _read_local(db)


def _write_local(db: Session, data: dict) -> dict:
    serialized = json.dumps(data, ensure_ascii=False)
    row = db.get(AppSetting, SETTING_KEY)
    if row is None:
        db.add(AppSetting(key=SETTING_KEY, value=serialized))
    else:
        row.value = serialized
    db.commit()
    return data


def save_assistant_scope(db: Session, data: object) -> dict:
    """保存投投邮件读取范围（用户显式动作；规范化后落库）。"""
    normalized = normalize_assistant_scope(data)
    writer = _delegate("save_assistant_scope")
    if writer is not None:
        try:
            return normalize_assistant_scope(writer(db, normalized))
        except Exception:  # noqa: BLE001 - 委托失败退回本地写入，不丢用户设置
            logger.warning("保存投投邮件范围（mail/settings）失败，退回本地写入")
    return _write_local(db, normalized)


def scope_allows_mail(db: Session) -> bool:
    """投投是否有任何邮件读取权限（enabled=True 才算）。"""
    return bool(get_assistant_scope(db).get("enabled"))


def scope_label(scope: Mapping[str, Any] | None = None) -> str:
    """范围的中文说明（工具返回里告诉用户/模型"现在能看到什么"）。"""
    data = _as_mapping(scope) if scope is not None else {}
    mode = str(data.get("scope") or "job")
    return f"{SCOPE_LABELS.get(mode, mode)}"


def _job_related_condition():
    """消息是否属于求职邮件：消息级物化标记或所属会话级标记任一为真。

    A 的识别层会同时写 mail_message.job_related 与 mail_thread.job_related；这里两者
    都认，避免"会话已被强关系判定为求职邮件、但单封消息标记还没回填"时读不到。
    """
    thread_ids = select(MailThread.id).where(MailThread.job_related.is_(True))
    return or_(MailMessage.job_related.is_(True), MailMessage.thread_id.in_(thread_ids))


def _dataset_filter():
    return dataset_scope.current_dataset_id()


def readable_thread_filter(
    db: Session, thread_query: Query, *, current_thread_id: int | None = None
) -> Query | None:
    """按投投范围收窄会话查询；未开启时返回 None（调用方据此拒绝，而不是回空列表）。

    current_thread_id 供"用户正在看某封邮件"的调用点显式传入；不传时取设置里的
    thread_id（current_thread 模式）。两种都没有 → 收窄成空集（fail-closed）。
    """
    scope = get_assistant_scope(db)
    if not scope["enabled"]:
        return None
    query = thread_query.filter(MailThread.dataset_key == _dataset_filter())
    mode = scope["scope"]
    if mode == "job":
        return query.filter(MailThread.job_related.is_(True))
    if mode == "current_thread":
        thread_id = current_thread_id if current_thread_id is not None else scope["thread_id"]
        if thread_id is None:
            return query.filter(sql_false())
        return query.filter(MailThread.id == int(thread_id))
    if mode == "accounts":
        if not scope["account_ids"]:
            return query.filter(sql_false())
        return query.filter(MailThread.account_id.in_(scope["account_ids"]))
    return query


def readable_message_filter(
    db: Session, message_query: Query, *, current_thread_id: int | None = None
) -> Query | None:
    """按投投范围收窄邮件查询；未开启时返回 None。

    永远附加 dataset_key 与"外部删除墓碑不出现"两条过滤（与邮件列表视图同一口径）。
    """
    scope = get_assistant_scope(db)
    if not scope["enabled"]:
        return None
    query = message_query.filter(
        MailMessage.dataset_key == _dataset_filter(),
        MailMessage.remote_deleted_at.is_(None),
    )
    mode = scope["scope"]
    if mode == "job":
        return query.filter(_job_related_condition())
    if mode == "current_thread":
        thread_id = current_thread_id if current_thread_id is not None else scope["thread_id"]
        if thread_id is None:
            return query.filter(sql_false())
        return query.filter(MailMessage.thread_id == int(thread_id))
    if mode == "accounts":
        if not scope["account_ids"]:
            return query.filter(sql_false())
        return query.filter(MailMessage.account_id.in_(scope["account_ids"]))
    return query


def message_readable(db: Session, message: MailMessage) -> tuple[bool, str]:
    """单封邮件是否在授权范围内；返回 (是否可读, 拒绝原因)。

    拒绝原因只说"不在范围/未开启"，绝不带主题或正文——越权调用不能变成信息泄露。
    """
    if message.dataset_key != dataset_scope.current_dataset_id():
        return False, "该邮件不属于当前数据集"
    scope = get_assistant_scope(db)
    if not scope["enabled"]:
        return False, DISABLED_REASON
    mode = scope["scope"]
    if mode == "all":
        return True, ""
    if mode == "accounts":
        if message.account_id in scope["account_ids"]:
            return True, ""
        return False, "该邮件不在投投被授权的邮箱账户范围内"
    if mode == "current_thread":
        thread_id = scope["thread_id"]
        if thread_id is not None and message.thread_id == thread_id:
            return True, ""
        return False, "该邮件不属于投投被授权的当前会话"
    # job：消息级或会话级任一为求职邮件
    if message.job_related:
        return True, ""
    thread = db.get(MailThread, message.thread_id) if message.thread_id else None
    if thread is not None and thread.job_related:
        return True, ""
    return False, "该邮件未被识别为求职邮件，不在投投被授权的求职范围内"


def readable_message_ids(db: Session, *, current_thread_id: int | None = None) -> list[int]:
    """当前范围内可读的邮件 id（分类扫描等内部用途；只读）。"""
    query = readable_message_filter(
        db, db.query(MailMessage.id), current_thread_id=current_thread_id
    )
    if query is None:
        return []
    return [int(row[0]) for row in query.all()]


__all__ = [
    "DEFAULT_SCOPE",
    "DISABLED_REASON",
    "MailReadDenied",
    "SCOPE_LABELS",
    "SCOPE_MODES",
    "SETTING_KEY",
    "get_assistant_scope",
    "message_readable",
    "normalize_assistant_scope",
    "readable_message_filter",
    "readable_message_ids",
    "readable_thread_filter",
    "save_assistant_scope",
    "scope_allows_mail",
    "scope_label",
]
