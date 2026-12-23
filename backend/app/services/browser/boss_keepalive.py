# SPDX-License-Identifier: Apache-2.0
"""K2：BOSS 直聘保活访问（后台标签，不抢焦点、不拉新窗口）。

## 为什么还需要它

L1（会话 Cookie 续期）对 BOSS **不生效**：BOSS 的登录令牌（``bst`` / ``zp_at`` / ``wt2``
/ ``wbg``）本来就是持久 Cookie，约 7 天过期；``bst`` 是不透明令牌（130B，不是 JWT），
把它改成 90 天很可能不会延长**服务端**有效期——所以不做 K3（延长 Cookie），也不做
K1（接受 7 天）。唯一有把握的是让站点自己刷新令牌：**定期用真实登录态访问一次首页**。

## 做法与边界

- 只在**投递浏览器已经在运行**时动作；没运行就跳过（绝不为保活单独拉起窗口）。
- 每 6 小时检查一次；距上次实际访问 ≥ 24 小时才真访问（失败也一样，不重试轰炸）。
- ``Target.createTarget(url=..., background=True)`` → 用共享探针等页面就绪
  （``login_status_probe.read_probe_state``）→ ``Target.closeTarget``。
  **只加载首页，不点任何东西**。
- 判定：复用 :mod:`app.services.login_status` 的探针与判定（Q-23，同一处实现）：
  ``ok`` 只能来自账号标记；公开页没有标记时落 ``unknown``，**绝不记成功**；
  验证码 / 登录弹窗由站点专属的可见性探针二次确认。失败只记结果，不阻塞投递、
  也不升级成"登录失效"（避免误报）。
- 设置 ``apply.boss_keepalive`` 默认开；关闭后**零 CDP 调用**。首次真正访问时写一条
  一次性说明（会真实访问 zhipin.com，用户有权事先知道）。

## 尚未验证的风险（必须如实写在文档里）

后台标签会不会被 BOSS 判定为"不活跃"从而不刷新 ``bst``，只能实测（至少跨一个 7 天
周期）。真无效就退到"可见标签短暂打开"，不能假装有效。
"""

from __future__ import annotations

import contextlib
import json
import logging
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from ...models.setting import AppSetting
from ..login_status import judge_probe_state
from ..login_status_probe import read_probe_state
from ..sites.login_markers import marker_ok_for, marker_script_for
from .page_ready import ReadyWait

logger = logging.getLogger(__name__)

#: 检查频率（应用运行期间）与两次实际访问之间的最小间隔。
CHECK_INTERVAL_SECONDS = 6 * 3600.0
MIN_VISIT_INTERVAL = timedelta(hours=24)
#: 出现验证码后的退避：不破解、不重试轰炸。
CAPTCHA_BACKOFF = timedelta(days=3)
#: 等首页就绪的预算。BOSS 首屏有广告与异步渲染，给（比默认稍长的）15 秒。
READY_TIMEOUT_SECONDS = 15.0
_JOIN_SECONDS = 5.0

RESULT_OK = "ok"
RESULT_LOGIN_REQUIRED = "login_required"
RESULT_CAPTCHA = "captcha"
RESULT_ERROR = "error"
#: 判不出（页面无账号标记、探针证据不足）。**单列、不报成功**；既不是失败也不是成功。
RESULT_UNKNOWN = "unknown"

KEY_BOSS_KEEPALIVE = "apply.boss_keepalive"
KEY_LAST_AT = "apply.boss_keepalive.last_at"
KEY_LAST_RESULT = "apply.boss_keepalive.last_result"
#: 最近一次结果的脱敏短原因（ISSUE-007 B）；空串 = 旧记录 / 未记录。
KEY_LAST_REASON = "apply.boss_keepalive.last_reason"
#: 原因字段长度上限：不含 Cookie / token / 完整正文。
MAX_REASON_LENGTH = 160
#: 一次性说明：值 = 首次真实访问的时刻（ISO）。
KEY_NOTICE_FIRST_VISIT = "apply.boss_keepalive.notice"
KEY_NOTICE_DELIVERED = "apply.boss_keepalive.notice_delivered"

BOSS_KEEPALIVE_NOTICE = (
    "已开启 BOSS 保活：应用每天会在后台打开一次 BOSS 直聘首页（只加载页面、不点任何东西），"
    "让登录状态尽量长期有效。可在投递设置里关闭。"
)


def boss_entry_url() -> str:
    """保活要访问的地址。直接复用站点适配器里的常量，别在第二处写一遍 URL。"""
    from ..sites.boss_page import BOSS_ENTRY_URL

    return BOSS_ENTRY_URL


@dataclass(frozen=True)
class BossKeepaliveState:
    """保活的开关与上次结果（读自 AppSetting）。"""

    enabled: bool = True
    last_at: str = ""
    last_result: str = ""
    last_reason: str = ""

    def last_at_dt(self) -> datetime | None:
        raw = (self.last_at or "").strip()
        if not raw:
            return None
        try:
            return datetime.fromisoformat(raw)
        except ValueError:
            return None

    def is_due(self, *, now: datetime | None = None) -> bool:
        """现在该不该真访问一次。

        两道闸门：验证码退避 3 天；其余情况（含失败）一律 ≥ 24 小时才再试一次。
        ``last_at`` 缺失或不可解析时视为"从没访问过"——该跑。
        """
        if not self.enabled:
            return False
        last = self.last_at_dt()
        if last is None:
            return True
        interval = CAPTCHA_BACKOFF if self.last_result == RESULT_CAPTCHA else MIN_VISIT_INTERVAL
        return (now or datetime.now()) - last >= interval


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


def read_state(db: Session) -> BossKeepaliveState:
    """读开关与上次结果；缺行 = 默认开、从没访问过。"""
    enabled = _read_json(db, KEY_BOSS_KEEPALIVE, True)
    last_at = db.get(AppSetting, KEY_LAST_AT)
    last_result = db.get(AppSetting, KEY_LAST_RESULT)
    last_reason = db.get(AppSetting, KEY_LAST_REASON)
    return BossKeepaliveState(
        enabled=enabled is not False,
        last_at=last_at.value if last_at is not None else "",
        last_result=last_result.value if last_result is not None else "",
        last_reason=last_reason.value if last_reason is not None else "",
    )


def write_enabled(db: Session, enabled: bool) -> BossKeepaliveState:
    """开 / 关保活（设置接口与测试共用）。"""
    _write(db, KEY_BOSS_KEEPALIVE, json.dumps(bool(enabled)))
    db.commit()
    return read_state(db)


def write_result(
    db: Session, result: str, reason: str = "", *, now: datetime | None = None
) -> BossKeepaliveState:
    """记一次访问结果。失败也记：节流按"上次访问"算，不是按"上次成功"算。

    ``reason`` 是脱敏短原因（ISSUE-007 B），落库并随状态 / 历史下发给界面。
    """
    if result not in {
        RESULT_OK,
        RESULT_LOGIN_REQUIRED,
        RESULT_CAPTCHA,
        RESULT_ERROR,
        RESULT_UNKNOWN,
    }:
        raise ValueError(f"未知的保活结果：{result!r}")
    stamp = (now or datetime.now()).isoformat(timespec="seconds")
    reason = str(reason or "").strip()[:MAX_REASON_LENGTH]
    _write(db, KEY_LAST_AT, stamp)
    _write(db, KEY_LAST_RESULT, result)
    _write(db, KEY_LAST_REASON, reason)
    db.commit()
    return read_state(db)


def read_notice(db: Session) -> str:
    row = db.get(AppSetting, KEY_NOTICE_FIRST_VISIT)
    return row.value if row is not None else ""


def mark_notice_delivered(db: Session) -> bool:
    if db.get(AppSetting, KEY_NOTICE_DELIVERED) is not None:
        return False
    _write(db, KEY_NOTICE_DELIVERED, json.dumps(True))
    db.commit()
    return True


# ===== CDP：后台标签访问一次首页 =====
#
# Q-23：探针与判定都复用 :mod:`app.services.login_status`（同一处实现），
# 保活不再自写一份等价逻辑。这里只保留 BOSS 站点专属的拦截可见性二次确认。


def _blocker_script() -> str:
    """BOSS 站点专属的拦截可见性探针（第二次 evaluate）。

    站点选择器知识不进通用 :data:`PROBE_SCRIPT`。**判可见性，不判存在性**：
    BOSS 把登录弹窗的整套模板写在页面标记里、默认隐藏（详见
    ``sites/boss_page._blocker_js``）。只看 ``querySelector`` 存在与否会把正常首页
    判成「需要登录」，保活就会天天报 ``login_required``——比不做还糟。
    """
    from ..sites.boss_page import SELECTOR_CAPTCHA, SELECTOR_LOGIN

    return "".join(
        [
            "(() => { /* rf:boss-keepalive-blocker */\n",
            f"  const CAPTCHA = {json.dumps(SELECTOR_CAPTCHA)};\n",
            f"  const LOGIN = {json.dumps(SELECTOR_LOGIN)};\n",
            "  const shown = (sel) => [...document.querySelectorAll(sel)]\n",
            "    .some((node) => !!(node && node.getClientRects().length));\n",
            "  return JSON.stringify({\n",
            "    captcha: shown(CAPTCHA),\n",
            "    login_required: shown(LOGIN),\n",
            "  });\n",
            "})()",
        ]
    )


def _parse_blocker(value: Any) -> dict[str, bool]:
    """第二次 evaluate 的结果 → ``{captcha, login_required}``；解析失败按未命中处理。"""
    parsed: Any = value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
        except ValueError:
            return {"captcha": False, "login_required": False}
    if not isinstance(parsed, dict):
        return {"captcha": False, "login_required": False}
    return {
        "captcha": bool(parsed.get("captcha")),
        "login_required": bool(parsed.get("login_required")),
    }


def classify_with_reason(
    state: dict[str, Any], *, blocker: dict[str, bool] | None = None
) -> tuple[str, str]:
    """页面状态 → (保活结果码, 脱敏短原因)。

    判定顺序（ISSUE-007 A）：验证码可见 → ``captcha``；登录弹窗可见或共享判定
    ``logged-out`` → ``login_required``；通用账号标记或 BOSS 可见头部标记 →
    ``ok``；其余（无账号标记、判不出）→ ``unknown``；探针没拿到页面状态 → ``error``。
    ``blocker`` 是 BOSS 站点的可见性二次确认（验证码 / 登录弹窗）。
    """
    if not state:
        return RESULT_ERROR, "探针未拿到页面状态"
    flags = blocker or {}
    if flags.get("captcha"):
        return RESULT_CAPTCHA, "页面出现验证码"
    status, _detail = judge_probe_state(state)
    if flags.get("login_required") or status == "logged-out":
        return RESULT_LOGIN_REQUIRED, "页面显示登录入口"
    if status == "ok" or marker_ok_for("www.zhipin.com", state):
        return RESULT_OK, "已加载 BOSS 首页并检测到登录态"
    return RESULT_UNKNOWN, "页面未找到可见账号标记"


def classify(state: dict[str, Any], *, blocker: dict[str, bool] | None = None) -> str:
    """结果码口径（兼容既有调用方 / 测试）；原因见 :func:`classify_with_reason`。"""
    return classify_with_reason(state, blocker=blocker)[0]


def sanitize_error_reason(exc: BaseException) -> str:
    """把异常压成脱敏短原因：优先对外 detail，否则只留异常类型名。"""
    detail = getattr(exc, "detail", None)
    if isinstance(detail, str) and detail.strip():
        return detail.strip()[:MAX_REASON_LENGTH]
    return type(exc).__name__


def visit_once(
    manager: Any, *, timeout_seconds: float = READY_TIMEOUT_SECONDS
) -> tuple[str, str]:
    """在已运行的投递浏览器里开一个**后台**标签访问 BOSS 首页，读完就关。

    返回 ``(ok|login_required|captcha|unknown|error, 脱敏短原因)``。
    **不抛异常**：保活失败只是记一个结果，不能影响投递任务，也不能让调用线程死掉。
    """
    target_id = ""
    client: Any | None = None
    try:
        client = manager.client()
        if client is None:
            # 管理器可能还没连上（窗口刚关/正在重启）：当成一次失败的访问，不抛。
            return RESULT_ERROR, "浏览器管理器尚未连接"
        created = client.send("Target.createTarget", {"url": boss_entry_url(), "background": True})
        target_id = str((created or {}).get("targetId") or "")
        if not target_id:
            return RESULT_ERROR, "打开后台标签失败"
        page = manager.client_for_target(target_id)
        try:
            state = read_probe_state(
                page,
                boss_entry_url(),
                has_evidence=lambda probe_state: classify_with_reason(probe_state)[0]
                != RESULT_UNKNOWN,
                config=ReadyWait(timeout=timeout_seconds),
                extra_script=marker_script_for("www.zhipin.com"),
            )
            if isinstance(state, str):
                # 页面没就绪 / 跳站 / 错误页：访问失败，记 error，不冒充登录态。
                return RESULT_ERROR, state
            blocker = _parse_blocker(page.evaluate(_blocker_script()))
        finally:
            with contextlib.suppress(Exception):
                page.close()
        return classify_with_reason(state, blocker=blocker)
    except Exception as exc:  # noqa: BLE001 - 访问失败只记结果
        logger.info("BOSS 保活访问失败 error=%s", type(exc).__name__)
        return RESULT_ERROR, f"页面脚本异常：{type(exc).__name__}"
    finally:
        if client is not None:
            if target_id:
                # 后台标签必须关掉：留着就是用户窗口里多出一个他没开的页。
                with contextlib.suppress(Exception):
                    client.send("Target.closeTarget", {"targetId": target_id})
            with contextlib.suppress(Exception):
                client.close()


def _state_from_database() -> BossKeepaliveState:
    try:
        from ...database import SessionLocal

        with SessionLocal() as db:
            return read_state(db)
    except Exception:  # noqa: BLE001
        logger.debug("读取 BOSS 保活设置失败，使用默认值", exc_info=True)
        return BossKeepaliveState()


def _write_result_to_database(result: str, reason: str = "", now: datetime | None = None) -> None:
    try:
        from ...database import SessionLocal

        with SessionLocal() as db:
            write_result(db, result, reason, now=now)
            if db.get(AppSetting, KEY_NOTICE_FIRST_VISIT) is None:
                _write(
                    db,
                    KEY_NOTICE_FIRST_VISIT,
                    (now or datetime.now()).isoformat(timespec="seconds"),
                )
                db.commit()
    except Exception:  # noqa: BLE001 - 结果写不进去不该让线程死掉
        logger.debug("写入 BOSS 保活结果失败", exc_info=True)


class BossKeepalive:
    """K2 的生命周期挂钩：投递浏览器运行期间每 6 小时检查一次。"""

    def __init__(
        self,
        *,
        state_reader: Callable[[], BossKeepaliveState] | None = None,
        result_writer: Callable[..., None] | None = None,
        interval_seconds: float = CHECK_INTERVAL_SECONDS,
        timeout_seconds: float = READY_TIMEOUT_SECONDS,
        clock: Callable[[], datetime] = datetime.now,
    ) -> None:
        self._state = state_reader or _state_from_database
        self._write_result = result_writer or _write_result_to_database
        self._interval = max(1.0, float(interval_seconds))
        self._timeout = max(1.0, float(timeout_seconds))
        self._clock = clock
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        #: 有序事件表（给断言与证据用）：``not-running`` / ``not-due`` / ``result:ok`` …
        self.events: list[str] = []

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def on_running(self, manager: Any) -> None:
        """投递浏览器进入 running：按当前设置决定要不要起检查线程。"""
        try:
            state = self._state()
        except Exception:  # noqa: BLE001
            state = BossKeepaliveState()
        if not state.enabled:
            self._record("disabled")
            return
        with self._lock:
            if self.running:
                return
            self._stop.clear()
            self._thread = threading.Thread(
                target=self._loop, args=(manager,), name="rf-boss-keepalive", daemon=True
            )
            self._thread.start()
        self._record("thread-started")

    def on_stopping(self, manager: Any) -> None:  # noqa: ARG002 - 协议要求同名参数
        """关闭前只停线程：保活不需要"最后一次"（一天一次，没有收尾动作）。"""
        self._stop_thread()

    def stop_thread_only(self) -> None:
        self._stop_thread()

    def check_once(self, manager: Any) -> str:
        """同步检查一次，返回 ``disabled`` / ``not-running`` / ``not-due`` / 结果值。

        三道闸门都在**创建任何 CDP 客户端之前**：浏览器没跑、设置关了、还没到期，
        都是零调用（单测直接断言 CDP 调用次数为 0）。
        """
        state = self._state()
        if not state.enabled:
            self._record("disabled")
            return "disabled"
        if not manager.is_running():
            self._record("not-running")
            return "not-running"
        if not state.is_due(now=self._clock()):
            self._record("not-due")
            return "not-due"
        result, reason = visit_once(manager, timeout_seconds=self._timeout)
        try:
            self._write_result(result, reason)
        except Exception:  # noqa: BLE001 - 写结果失败不影响本次判定
            logger.debug("记录 BOSS 保活结果失败", exc_info=True)
        self._record(f"result:{result}")
        if result in {RESULT_LOGIN_REQUIRED, RESULT_CAPTCHA}:
            logger.info("BOSS 保活结果=%s（不会自动处理验证码，必要时退避 3 天）", result)
        return result

    def _record(self, event: str) -> None:
        with self._lock:
            self.events.append(event)
            del self.events[:-64]

    def _stop_thread(self) -> None:
        self._stop.set()
        thread = self._thread
        if thread is not None and thread.is_alive() and thread is not threading.current_thread():
            thread.join(timeout=_JOIN_SECONDS)
        self._thread = None
        self._record("stop-thread")

    def _loop(self, manager: Any) -> None:
        # 先查一次再等 6 小时：用户可能每天只开十分钟应用，等 6 小时就永远轮不到。
        # 到期闸门保证这次查询与上次访问至少隔 24 小时，不会变成开机就轰炸。
        while not self._stop.is_set():
            try:
                self.check_once(manager)
            except Exception:  # noqa: BLE001 - 后台线程绝不能因为一次异常退出
                logger.warning("BOSS 保活检查失败", exc_info=True)
            if self._stop.wait(self._interval):
                break


__all__ = [
    "BOSS_KEEPALIVE_NOTICE",
    "CAPTCHA_BACKOFF",
    "CHECK_INTERVAL_SECONDS",
    "KEY_BOSS_KEEPALIVE",
    "KEY_LAST_AT",
    "KEY_LAST_REASON",
    "KEY_LAST_RESULT",
    "KEY_NOTICE_DELIVERED",
    "KEY_NOTICE_FIRST_VISIT",
    "MAX_REASON_LENGTH",
    "MIN_VISIT_INTERVAL",
    "RESULT_CAPTCHA",
    "RESULT_ERROR",
    "RESULT_LOGIN_REQUIRED",
    "RESULT_OK",
    "RESULT_UNKNOWN",
    "BossKeepalive",
    "BossKeepaliveState",
    "boss_entry_url",
    "classify",
    "classify_with_reason",
    "mark_notice_delivered",
    "read_notice",
    "read_state",
    "sanitize_error_reason",
    "visit_once",
    "write_enabled",
    "write_result",
]
