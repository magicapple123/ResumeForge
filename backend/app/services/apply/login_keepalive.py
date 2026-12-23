# SPDX-License-Identifier: Apache-2.0
"""Q10：投递台「登录保持」——把已有的 L1（会话 Cookie 续期）与 K2（BOSS 保活）暴露成
可读写、可手动触发、可后台自动拉起的状态面。

## 它**不做**什么（用户已确认的边界）

- **不抽取 / 不另存 / 不导出** BOSS 的 Cookie 或 token。登录态只留在专用浏览器 profile 里；
  这里只读 Cookie 的 ``expires`` 元数据，算出一个"还剩几天"。
- **不破解验证码**：遇到 ``captcha`` 只记录并退避 3 天（沿用 ``boss_keepalive``）。
- **不关闭用户自己打开的浏览器**：只有本次调用亲手拉起的实例（``started_by_us=True``）才会
  在结束后关闭；复用已有实例时一个 ``stop`` 都不发。
- **不在应用完全退出后保活**：没有常驻服务，调度器只活在本进程里。

## 两个容易做坏的点

1. **单实例 + 锁**：同一个 ``user-data-dir`` 不能开第二个 Chrome。手动保活、保存 Cookie、
   用户点「启动浏览器」共用一把模块级**非阻塞**锁——抢不到就回 409「正在保活，请稍候」，
   而不是排队把用户的动作卡住。
2. **历史不是新表**：写 ``AppSetting apply.boss_keepalive.history``（JSON 列表），最多 50 条，
   接口只回最近 20 条。没有迁移、没有新表。
"""

from __future__ import annotations

import contextlib
import json
import logging
import math
import threading
import time
from collections.abc import Iterator, Mapping
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy.orm import Session

from ...models.setting import AppSetting
from ...schemas.apply.login_keepalive import (
    BossKeepaliveOut,
    CookieKeepaliveOut,
    CookieSaveOut,
    CredentialExpiryOut,
    KeepaliveHistoryItemOut,
    KeepaliveResult,
    LoginKeepaliveOut,
)
from ..browser import boss_keepalive, session_cookie_keepalive
from ._base import ApplyConflict, ApplyServiceError

logger = logging.getLogger(__name__)

#: 到期自动拉起（后台）的开关；默认开，与「BOSS 保活」是两个独立开关。
KEY_AUTO_LAUNCH = "apply.boss_keepalive.auto_launch"
#: 保活历史（JSON 列表，最旧在前）。
KEY_HISTORY = "apply.boss_keepalive.history"
#: 后台拉起失败退避截止时刻（ISO 秒）：退避期内调度器跳过，不再反复拉起（ISSUE-007 C）。
KEY_LAUNCH_BACKOFF_UNTIL = "apply.boss_keepalive.launch_backoff_until"
#: 退避窗口 45 分钟：介于"下一次 6h 检查"与"30–60 分钟"之间。
LAUNCH_BACKOFF_SECONDS = 45 * 60
#: 最多保留 / 最多下发多少条。
MAX_HISTORY = 50
RETURN_HISTORY = 20

#: BOSS 的四个登录令牌 Cookie（只用来找 ``expires``，名字本身就是公开的）。
BOSS_CREDENTIAL_COOKIES = ("bst", "zp_at", "wt2", "wbg")

#: 手动动作与调度器共用的**非阻塞**锁：同一时刻只允许一次"拉起/复用浏览器并访问 BOSS"。
#: 普通 ``Lock`` 即可——持锁的调用链（``keepalive_now`` / ``save_cookies_now``）不会再
#: 重入；``ensure_browser_for_keepalive`` 本身不碰锁。
_LOCK = threading.Lock()

_RESULT_CODES = {
    boss_keepalive.RESULT_OK,
    boss_keepalive.RESULT_LOGIN_REQUIRED,
    boss_keepalive.RESULT_CAPTCHA,
    boss_keepalive.RESULT_ERROR,
    boss_keepalive.RESULT_UNKNOWN,
}

BUSY_MESSAGE = "正在后台保活，请稍候"


def keepalive_in_progress() -> bool:
    """后台保活（或手动保活）是否正在跑。浏览器启动/打开入口据此回 409。"""
    return _LOCK.locked()


@contextlib.contextmanager
def _exclusive() -> Iterator[None]:
    if not _LOCK.acquire(blocking=False):
        raise ApplyConflict(BUSY_MESSAGE)
    try:
        yield
    finally:
        _LOCK.release()


# ===== AppSetting 读写（与 L1 / K2 同一套 KV，不建表）=====


def _read_json(db: Session, key: str, fallback: Any) -> Any:
    row = db.get(AppSetting, key)
    if row is None:
        return fallback
    try:
        return json.loads(row.value)
    except (TypeError, ValueError):
        return fallback


def _write(db: Session, key: str, value: str) -> None:
    row = db.get(AppSetting, key)
    if row is None:
        db.add(AppSetting(key=key, value=value))
    else:
        row.value = value


def read_auto_launch(db: Session) -> bool:
    """「到期自动拉起浏览器保活」是否开启（缺行 = 默认开）。"""
    return _read_json(db, KEY_AUTO_LAUNCH, True) is not False


def _read_backoff_until(db: Session) -> datetime | None:
    row = db.get(AppSetting, KEY_LAUNCH_BACKOFF_UNTIL)
    raw = str(row.value if row is not None else "")
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw)
    except ValueError:
        return None


def launch_backoff_active(db: Session, *, now: datetime | None = None) -> bool:
    """后台拉起失败的退避期内是否仍未到期（ISSUE-007 C）。"""
    until = _read_backoff_until(db)
    return until is not None and (now or datetime.now()) < until


def _set_launch_backoff(db: Session, *, now: datetime | None = None) -> None:
    stamp = (now or datetime.now()) + timedelta(seconds=LAUNCH_BACKOFF_SECONDS)
    _write(db, KEY_LAUNCH_BACKOFF_UNTIL, stamp.isoformat(timespec="seconds"))
    db.commit()


def _clear_launch_backoff(db: Session) -> None:
    row = db.get(AppSetting, KEY_LAUNCH_BACKOFF_UNTIL)
    if row is not None:
        db.delete(row)
        db.commit()


def _read_history(db: Session) -> list[dict[str, Any]]:
    raw = _read_json(db, KEY_HISTORY, [])
    if not isinstance(raw, list):
        return []
    items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, Mapping):
            continue
        result = str(entry.get("result") or "")
        trigger = str(entry.get("trigger") or "manual")
        days = entry.get("days_left")
        duration = entry.get("duration_ms")
        reason = str(entry.get("reason") or "").strip()[:boss_keepalive.MAX_REASON_LENGTH]
        items.append(
            {
                "at": str(entry.get("at") or ""),
                "result": result if result in _RESULT_CODES else boss_keepalive.RESULT_ERROR,
                "trigger": trigger if trigger in {"auto", "manual"} else "manual",
                "duration_ms": int(duration) if isinstance(duration, int) else 0,
                "days_left": int(days)
                if isinstance(days, int) and not isinstance(days, bool)
                else None,
                "reason": reason,
            }
        )
    return items


def _append_history(db: Session, entry: dict[str, Any]) -> None:
    """追加一条记录并裁到 50 条（最旧的先丢）。"""
    items = _read_history(db)
    items.append(entry)
    del items[:-MAX_HISTORY]
    _write(db, KEY_HISTORY, json.dumps(items, ensure_ascii=False))
    db.commit()


def _next_due(state: boss_keepalive.BossKeepaliveState, *, now: datetime) -> str | None:
    """下次到期时刻；关闭、或从未执行过时为 null（界面据此显示"还没执行过"）。"""
    if not state.enabled:
        return None
    last = state.last_at_dt()
    if last is None:
        return None
    interval = (
        boss_keepalive.CAPTCHA_BACKOFF
        if state.last_result == boss_keepalive.RESULT_CAPTCHA
        else boss_keepalive.MIN_VISIT_INTERVAL
    )
    return (last + interval).isoformat(timespec="seconds")


# ===== 凭据剩余有效期（只读元数据）=====


def _as_float(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def credential_expiry_days(manager: Any, *, now: float | None = None) -> int | None:
    """BOSS 登录凭据还剩几天：``bst/zp_at/wt2/wbg`` 的最小 ``expires`` 距今天数。

    **只读 ``expires``**：返回值、日志、异常里都不出现 Cookie 值。浏览器没运行、读不到
    或没有这几条 Cookie 时返回 ``None``。
    """
    if manager is None or not manager.is_running():
        return None
    client: Any = None
    try:
        client = manager.client()
        result = client.send("Storage.getCookies", {})
    except Exception:  # noqa: BLE001 - 读不到就是"不知道"，不能阻断保活
        logger.debug("读取 BOSS 凭据有效期失败", exc_info=True)
        return None
    finally:
        if client is not None:
            with contextlib.suppress(Exception):
                client.close()
    cookies = result.get("cookies") if isinstance(result, Mapping) else None
    if not isinstance(cookies, list):
        return None
    current = time.time() if now is None else now
    expiries: list[float] = []
    for cookie in cookies:
        if not isinstance(cookie, Mapping):
            continue
        if str(cookie.get("name") or "") not in BOSS_CREDENTIAL_COOKIES:
            continue
        if "zhipin.com" not in str(cookie.get("domain") or ""):
            continue
        expires = _as_float(cookie.get("expires"))
        if expires > 0:
            expiries.append(expires)
    if not expiries:
        return None
    days = math.ceil((min(expiries) - current) / 86400.0)
    return max(0, int(days))


# ===== 状态读 / 写 =====


def read_state(
    db: Session,
    *,
    manager: Any | None = None,
    now: datetime | None = None,
) -> LoginKeepaliveOut:
    """固定响应形状的状态快照。**绝不返回 Cookie / token 值。**"""
    current = now or datetime.now()
    policy = session_cookie_keepalive.read_policy(db)
    boss = boss_keepalive.read_state(db)
    history = _read_history(db)

    if manager is None:
        from ._site_browser import get_browser_manager

        manager = get_browser_manager(db)
    running = bool(manager.is_running())

    credential = CredentialExpiryOut()
    if running:
        days_left = credential_expiry_days(manager)
        if days_left is not None:
            credential = CredentialExpiryOut(
                days_left=days_left,
                as_of=current.isoformat(timespec="seconds"),
                live=True,
            )
    if not credential.live:
        # 浏览器没开（或实时读失败）时退回最近一条带天数的记录，并标 live=false。
        with_days = [item for item in history if item.get("days_left") is not None]
        if with_days:
            latest = with_days[-1]
            credential = CredentialExpiryOut(
                days_left=latest["days_left"],
                as_of=latest["at"],
                live=False,
            )

    recent = [KeepaliveHistoryItemOut(**item) for item in reversed(history[-RETURN_HISTORY:])]
    return LoginKeepaliveOut(
        cookie=CookieKeepaliveOut(
            enabled=policy.enabled,
            days=policy.normalized_days(),
            first_effective_at=session_cookie_keepalive.read_notice(db),
        ),
        boss=BossKeepaliveOut(
            enabled=boss.enabled,
            auto_launch=read_auto_launch(db),
            last_at=boss.last_at,
            last_result=cast(
                KeepaliveResult,
                boss.last_result if boss.last_result in _RESULT_CODES else "",
            ),
            last_reason=boss.last_reason,
            due=_next_due(boss, now=current),
            browser_running=running,
            credential=credential,
        ),
        history=recent,
    )


def write_state(
    db: Session,
    *,
    cookie_enabled: bool | None = None,
    cookie_days: int | None = None,
    boss_enabled: bool | None = None,
    auto_launch: bool | None = None,
) -> LoginKeepaliveOut:
    """部分更新四个开关。天数只接受 30/90/365（schema 层已经 422，这里再兜一层）。"""
    if cookie_enabled is not None or cookie_days is not None:
        if (
            cookie_days is not None
            and cookie_days not in session_cookie_keepalive.ALLOWED_SESSION_COOKIE_DAYS
        ):
            raise ApplyServiceError(
                f"保持登录天数只能是 {'/'.join(str(d) for d in session_cookie_keepalive.ALLOWED_SESSION_COOKIE_DAYS)} 之一",
                status_code=422,
            )
        session_cookie_keepalive.write_policy(db, enabled=cookie_enabled, days=cookie_days)
    if boss_enabled is not None:
        boss_keepalive.write_enabled(db, boss_enabled)
    if auto_launch is not None:
        _write(db, KEY_AUTO_LAUNCH, json.dumps(bool(auto_launch)))
        db.commit()
    return read_state(db)


# ===== 浏览器：复用 or 后台拉起 =====


def ensure_browser_for_keepalive(db: Session, *, manager: Any | None = None) -> tuple[Any, bool]:
    """确保投递浏览器可用，返回 ``(manager, started_by_us)``。

    已在运行 → 直接复用（``started_by_us=False``，**绝不关闭**）；没运行 → 以
    ``background=True`` 拉起隐藏实例（``started_by_us=True``，调用方负责收尾时关闭）。
    端口解析 / 占用检查 / 互斥锁复用手动路径（:func:`start_browser_background`）。
    """
    from ._background_browser import start_browser_background

    return start_browser_background(db, manager=manager)


def _entry(
    *,
    result: str,
    trigger: str,
    duration_ms: int,
    days_left: int | None,
    at: datetime,
    reason: str = "",
) -> dict[str, Any]:
    return {
        "at": at.isoformat(timespec="seconds"),
        "result": result if result in _RESULT_CODES else boss_keepalive.RESULT_ERROR,
        "trigger": trigger if trigger in {"auto", "manual"} else "manual",
        "duration_ms": max(0, int(duration_ms)),
        "days_left": days_left,
        "reason": str(reason or "").strip()[:boss_keepalive.MAX_REASON_LENGTH],
    }


def keepalive_now(
    db: Session, *, trigger: str = "manual", manager: Any | None = None
) -> LoginKeepaliveOut:
    """立即保活一次：复用/拉起浏览器 → 后台标签访问一次 BOSS 首页 → 记录并返回最新状态。

    - BOSS 保活关闭 → 409；
    - 抢不到锁 → 409「正在保活，请稍候」；
    - 访问结果（成功 / 需登录 / 验证码 / 失败）**都写历史**；
    - 只有 ``started_by_us`` 时才关闭浏览器。
    """
    state = boss_keepalive.read_state(db)
    if not state.enabled:
        raise ApplyConflict("BOSS 保活已关闭，请先开启再立即保活")
    stamp = datetime.now()
    active: Any = None
    with _exclusive():
        try:
            active, started_by_us = ensure_browser_for_keepalive(db, manager=manager)
        except ApplyServiceError as exc:
            reason = boss_keepalive.sanitize_error_reason(exc)
            # 仅自动拉起失败进退避；手动调用如实报错、不进退避（ISSUE-007 C）。
            if trigger == "auto":
                _set_launch_backoff(db, now=stamp)
            _append_history(
                db,
                _entry(
                    result=boss_keepalive.RESULT_ERROR,
                    trigger=trigger,
                    duration_ms=0,
                    days_left=None,
                    at=stamp,
                    reason=reason,
                ),
            )
            raise
        started = time.monotonic()
        try:
            result, reason = boss_keepalive.visit_once(active)
            days_left = credential_expiry_days(active)
        finally:
            duration_ms = int((time.monotonic() - started) * 1000)
            if started_by_us:
                try:
                    active.stop()
                except Exception:  # noqa: BLE001 - 关闭失败只记日志
                    logger.warning("关闭后台保活浏览器失败", exc_info=True)
        # 浏览器成功拉起并访问过：清掉之前的拉起失败退避。
        _clear_launch_backoff(db)
        boss_keepalive.write_result(db, result, reason, now=stamp)
        _append_history(
            db,
            _entry(
                result=result,
                trigger=trigger,
                duration_ms=duration_ms,
                days_left=days_left,
                at=stamp,
                reason=reason,
            ),
        )
    return read_state(db, manager=active)


def save_cookies_now(db: Session, *, manager: Any | None = None) -> CookieSaveOut:
    """立即把当前登录里的会话 Cookie 续期（浏览器没开时后台拉起、完成后关闭）。"""
    policy = session_cookie_keepalive.read_policy(db)
    with _exclusive():
        try:
            active, started_by_us = ensure_browser_for_keepalive(db, manager=manager)
        except ApplyServiceError:
            raise
        client: Any | None = None
        try:
            client = active.client()
            report = session_cookie_keepalive.promote_session_cookies(
                client, policy.normalized_days()
            )
        except Exception as exc:  # noqa: BLE001 - 统一转成可展示的 409 提示
            raise ApplyConflict(f"保存登录失败：{exc}") from exc
        finally:
            if client is not None:
                with contextlib.suppress(Exception):
                    client.close()
            if started_by_us:
                with contextlib.suppress(Exception):
                    active.stop()
    return CookieSaveOut(
        scanned=report.scanned,
        promoted=report.promoted,
        skipped=report.skipped_seen,
        failed=report.failed,
        names=list(report.names),
        state=read_state(db, manager=active),
    )


__all__ = [
    "BOSS_CREDENTIAL_COOKIES",
    "BUSY_MESSAGE",
    "KEY_AUTO_LAUNCH",
    "KEY_HISTORY",
    "MAX_HISTORY",
    "RETURN_HISTORY",
    "credential_expiry_days",
    "ensure_browser_for_keepalive",
    "keepalive_in_progress",
    "keepalive_now",
    "read_auto_launch",
    "read_state",
    "save_cookies_now",
    "write_state",
]
