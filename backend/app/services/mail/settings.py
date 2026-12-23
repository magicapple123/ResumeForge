# SPDX-License-Identifier: Apache-2.0
"""邮件中心设置（AppSetting KV）。

键约定（主 Agent/前端/C 共用，不要另起名字）：

- `mail_settings`：JSON `{sync_interval_minutes, auto_sync_enabled, first_sync_days, updated_at}`
- `mail_ai_draft_preferences`：JSON `{tone, length, language, instruction}`
- `mail_ai_classify_enabled`：JSON bool
- `mail_assistant_scope`：JSON `{enabled, scope, account_ids, thread_id}`

读取永远给完整默认值（老库缺键不报错）；写入做严格校验（间隔只允许 0/1/5/15）。
"""

from __future__ import annotations

import json
import logging

from sqlalchemy.orm import Session

from ...models.setting import AppSetting

logger = logging.getLogger(__name__)

MAIL_SETTINGS_KEY = "mail_settings"
MAIL_AI_DRAFT_PREFERENCES_KEY = "mail_ai_draft_preferences"
MAIL_AI_CLASSIFY_ENABLED_KEY = "mail_ai_classify_enabled"
MAIL_ASSISTANT_SCOPE_KEY = "mail_assistant_scope"
MAIL_RECOGNITION_RULES_VERSION_KEY = "mail_recognition_rules_version"

SYNC_INTERVAL_CHOICES: tuple[int, ...] = (0, 1, 5, 15)
DEFAULT_SYNC_INTERVAL_MINUTES = 5
DEFAULT_FIRST_SYNC_DAYS = 90
ASSISTANT_SCOPE_MODES: tuple[str, ...] = ("job", "current_thread", "accounts", "all")

_DRAFT_PREF_LIMITS = {"tone": 64, "length": 64, "language": 16, "instruction": 2000}
_DEFAULT_DRAFT_PREFERENCES = {"tone": "", "length": "", "language": "", "instruction": ""}
_DEFAULT_ASSISTANT_SCOPE = {
    "enabled": False,
    "scope": "job",
    "account_ids": [],
    "thread_id": None,
}


class MailSettingsError(Exception):
    def __init__(self, message: str, *, code: str = "invalid_settings"):
        super().__init__(message)
        self.message = message
        self.code = code


def _read_json(db: Session, key: str, default):
    row = db.get(AppSetting, key)
    if row is None or not row.value:
        return default
    try:
        value = json.loads(row.value)
    except (TypeError, ValueError):
        logger.info("邮件中心设置键损坏，已回退默认值 key=%s", key)
        return default
    return value


def _write_json(db: Session, key: str, value) -> None:
    row = db.get(AppSetting, key)
    serialized = json.dumps(value, ensure_ascii=False)
    if row is None:
        db.add(AppSetting(key=key, value=serialized))
    else:
        row.value = serialized
    db.flush()


def _default_first_sync_days() -> int:
    try:
        from ...config import get_settings

        return int(get_settings().mail_first_sync_days or DEFAULT_FIRST_SYNC_DAYS)
    except Exception:  # noqa: BLE001 - 配置读取失败不影响默认值
        return DEFAULT_FIRST_SYNC_DAYS


def _normalize_interval(value: object) -> int:
    try:
        interval = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError) as exc:
        raise MailSettingsError("同步间隔只支持 0（关闭）、1、5、15 分钟") from exc
    if interval not in SYNC_INTERVAL_CHOICES:
        raise MailSettingsError("同步间隔只支持 0（关闭）、1、5、15 分钟")
    return interval


def _normalize_first_sync_days(value: object) -> int:
    try:
        days = int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError) as exc:
        raise MailSettingsError("首次同步天数必须是 1–365 的整数") from exc
    if not 1 <= days <= 365:
        raise MailSettingsError("首次同步天数必须是 1–365 的整数")
    return days


def get_mail_settings(db: Session) -> dict:
    """完整设置（缺键回落默认值；含 updated_at）。"""
    stored = _read_json(db, MAIL_SETTINGS_KEY, {})
    if not isinstance(stored, dict):
        stored = {}
    interval = stored.get("sync_interval_minutes")
    try:
        interval = (
            _normalize_interval(interval) if interval is not None else DEFAULT_SYNC_INTERVAL_MINUTES
        )
    except MailSettingsError:
        interval = DEFAULT_SYNC_INTERVAL_MINUTES
    first_sync_days = stored.get("first_sync_days")
    try:
        first_sync_days = (
            _normalize_first_sync_days(first_sync_days)
            if first_sync_days is not None
            else _default_first_sync_days()
        )
    except MailSettingsError:
        first_sync_days = _default_first_sync_days()
    auto_sync_enabled = stored.get("auto_sync_enabled")
    # 显式关闭标记：新口径保存的 explicit False 必须尊重；缺标记的历史矛盾记录才自愈。
    explicit_close = stored.get("auto_sync_explicit") is True
    if not isinstance(auto_sync_enabled, bool):
        auto_sync_enabled = interval > 0
    elif interval > 0 and auto_sync_enabled is False and not explicit_close:
        # 历史矛盾记录自愈：间隔已大于 0 却存了关闭标志，按开启处理，
        # 不再要求用户把开关手动拨一遍才恢复定时同步。
        auto_sync_enabled = True
    return {
        "sync_interval_minutes": interval,
        "auto_sync_enabled": auto_sync_enabled and interval > 0,
        "first_sync_days": first_sync_days,
        "ai_classify_enabled": get_ai_classify_enabled(db),
        "draft_preferences": get_draft_preferences(db),
        "updated_at": stored.get("updated_at")
        if isinstance(stored.get("updated_at"), str)
        else None,
    }


def save_mail_settings(db: Session, patch: dict) -> dict:
    """合并式保存；只接受已知键，其余忽略（不报错——前端版本差异不该让保存失败）。"""
    patch = patch if isinstance(patch, dict) else {}
    stored = _read_json(db, MAIL_SETTINGS_KEY, {})
    if not isinstance(stored, dict):
        stored = {}
    current = get_mail_settings(db)
    merged = {
        "sync_interval_minutes": current["sync_interval_minutes"],
        "auto_sync_enabled": current["auto_sync_enabled"],
        "auto_sync_explicit": False,
        "first_sync_days": current["first_sync_days"],
    }
    if "sync_interval_minutes" in patch and patch["sync_interval_minutes"] is not None:
        merged["sync_interval_minutes"] = _normalize_interval(patch["sync_interval_minutes"])
    if "auto_sync_enabled" in patch and patch["auto_sync_enabled"] is not None:
        if not isinstance(patch["auto_sync_enabled"], bool):
            raise MailSettingsError("自动同步开关必须是布尔值")
        merged["auto_sync_enabled"] = patch["auto_sync_enabled"]
        merged["auto_sync_explicit"] = True
    if "first_sync_days" in patch and patch["first_sync_days"] is not None:
        merged["first_sync_days"] = _normalize_first_sync_days(patch["first_sync_days"])
    if merged["sync_interval_minutes"] <= 0:
        merged["auto_sync_enabled"] = False
    elif "auto_sync_enabled" not in patch:
        # 间隔 >0 且本次没显式传开关：按开启保存（间隔与开关口径一致）。
        merged["auto_sync_enabled"] = True
        merged["auto_sync_explicit"] = False
    from ...models.profile import utcnow

    payload = {
        **merged,
        "updated_at": utcnow().isoformat(timespec="seconds"),
        "legacy": stored.get("legacy", {}),
    }
    _write_json(db, MAIL_SETTINGS_KEY, payload)
    if "ai_classify_enabled" in patch and patch["ai_classify_enabled"] is not None:
        save_ai_classify_enabled(db, bool(patch["ai_classify_enabled"]))
    if isinstance(patch.get("draft_preferences"), dict):
        save_draft_preferences(db, patch["draft_preferences"])
    db.commit()
    return get_mail_settings(db)


def get_draft_preferences(db: Session) -> dict:
    stored = _read_json(db, MAIL_AI_DRAFT_PREFERENCES_KEY, {})
    if not isinstance(stored, dict):
        stored = {}
    result = dict(_DEFAULT_DRAFT_PREFERENCES)
    for key, limit in _DRAFT_PREF_LIMITS.items():
        value = stored.get(key)
        if isinstance(value, str):
            result[key] = value.strip()[:limit]
    return result


def save_draft_preferences(db: Session, data: dict) -> dict:
    if not isinstance(data, dict):
        raise MailSettingsError("起草偏好必须是对象")
    payload = get_draft_preferences(db)
    for key, limit in _DRAFT_PREF_LIMITS.items():
        if key in data and data[key] is not None:
            if not isinstance(data[key], str):
                raise MailSettingsError("起草偏好字段必须是字符串")
            payload[key] = data[key].strip()[:limit]
    _write_json(db, MAIL_AI_DRAFT_PREFERENCES_KEY, payload)
    db.commit()
    return get_draft_preferences(db)


def get_ai_classify_enabled(db: Session) -> bool:
    stored = _read_json(db, MAIL_AI_CLASSIFY_ENABLED_KEY, False)
    return bool(stored) if isinstance(stored, bool) else False


def save_ai_classify_enabled(db: Session, enabled: bool) -> None:
    _write_json(db, MAIL_AI_CLASSIFY_ENABLED_KEY, bool(enabled))
    db.flush()


def get_recognition_rules_version(db: Session) -> int:
    """已落库的识别规则版本号；0 = 从未跑过（首次启动会补一次重识别）。"""
    stored = _read_json(db, MAIL_RECOGNITION_RULES_VERSION_KEY, 0)
    try:
        return int(stored)
    except (TypeError, ValueError):
        return 0


def save_recognition_rules_version(db: Session, version: int) -> None:
    _write_json(db, MAIL_RECOGNITION_RULES_VERSION_KEY, int(version))
    db.flush()


def get_assistant_scope(db: Session) -> dict:
    stored = _read_json(db, MAIL_ASSISTANT_SCOPE_KEY, {})
    if not isinstance(stored, dict):
        stored = {}
    scope = stored.get("scope")
    if scope not in ASSISTANT_SCOPE_MODES:
        scope = "job"
    account_ids: list[int] = []
    for item in stored.get("account_ids") or []:
        try:
            value = int(item)
        except (TypeError, ValueError):
            continue
        if value not in account_ids:
            account_ids.append(value)
    thread_id = stored.get("thread_id")
    try:
        thread_id = int(thread_id) if thread_id is not None else None
    except (TypeError, ValueError):
        thread_id = None
    return {
        "enabled": bool(stored.get("enabled", False)),
        "scope": scope,
        "account_ids": account_ids,
        "thread_id": thread_id,
    }


def save_assistant_scope(db: Session, data: dict) -> dict:
    if not isinstance(data, dict):
        raise MailSettingsError("助手邮件范围必须是对象")
    current = get_assistant_scope(db)
    scope = data.get("scope", current["scope"])
    if scope not in ASSISTANT_SCOPE_MODES:
        raise MailSettingsError("助手邮件范围只支持 求职邮件 / 当前会话 / 指定账户 / 全部")
    enabled = data.get("enabled", current["enabled"])
    if not isinstance(enabled, bool):
        raise MailSettingsError("助手邮件范围开关必须是布尔值")
    account_ids: list[int] = []
    for item in data.get("account_ids", current["account_ids"]) or []:
        try:
            value = int(item)
        except (TypeError, ValueError):
            continue
        if value not in account_ids:
            account_ids.append(value)
    thread_id = data.get("thread_id", current["thread_id"])
    try:
        thread_id = int(thread_id) if thread_id is not None else None
    except (TypeError, ValueError):
        thread_id = None
    payload = {
        "enabled": enabled,
        "scope": scope,
        "account_ids": account_ids,
        "thread_id": thread_id,
    }
    _write_json(db, MAIL_ASSISTANT_SCOPE_KEY, payload)
    db.commit()
    return get_assistant_scope(db)


__all__ = [
    "ASSISTANT_SCOPE_MODES",
    "DEFAULT_FIRST_SYNC_DAYS",
    "DEFAULT_SYNC_INTERVAL_MINUTES",
    "MAIL_AI_CLASSIFY_ENABLED_KEY",
    "MAIL_AI_DRAFT_PREFERENCES_KEY",
    "MAIL_RECOGNITION_RULES_VERSION_KEY",
    "MAIL_ASSISTANT_SCOPE_KEY",
    "MAIL_SETTINGS_KEY",
    "MailSettingsError",
    "SYNC_INTERVAL_CHOICES",
    "get_ai_classify_enabled",
    "get_assistant_scope",
    "get_draft_preferences",
    "get_mail_settings",
    "get_recognition_rules_version",
    "save_ai_classify_enabled",
    "save_assistant_scope",
    "save_draft_preferences",
    "save_mail_settings",
    "save_recognition_rules_version",
]
