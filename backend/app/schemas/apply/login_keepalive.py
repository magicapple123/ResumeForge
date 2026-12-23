# SPDX-License-Identifier: Apache-2.0
"""Q10 投递台「登录保持」的出入参。**只含布尔 / 时间 / 结果码 / 天数，绝不含 Cookie 值。**

Cookie 与 token 是登录凭据：它们留在专用浏览器 profile 里，接口只回读**过期时间元数据**
（剩余天数），任何响应、日志、历史记录都不得出现值。
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

#: 允许的会话 Cookie 续期天数（与 ``session_cookie_keepalive.ALLOWED_SESSION_COOKIE_DAYS``
#: 同一份取值；schema 用 Literal 是为了越界直接 422，而不是落到业务层再报 500）。
KeepaliveDays = Literal[30, 90, 365]
#: 空串 = 还没执行过；其余与 ``boss_keepalive`` 的结果码逐字一致。
#: ``unknown`` = 判不出（无账号标记 / 证据不足），单列、不报成功。
KeepaliveResult = Literal["", "ok", "login_required", "captcha", "error", "unknown"]
KeepaliveTrigger = Literal["auto", "manual"]


class CookieKeepaliveOut(BaseModel):
    """会话 Cookie 续期（L1）的开关与天数。"""

    enabled: bool = True
    days: int = 90
    #: 功能**首次真正生效**的时刻（ISO）；空串 = 还没生效过，界面据此不显示说明。
    first_effective_at: str = ""


class CredentialExpiryOut(BaseModel):
    """当前登录凭据的剩余有效期（只读 Cookie 的 ``expires`` 元数据）。"""

    days_left: int | None = None
    as_of: str = ""
    #: true = 浏览器正在运行、刚刚读到的实时值；false = 最近一次保活记录里的旧值。
    live: bool = False


class BossKeepaliveOut(BaseModel):
    """BOSS 保活（K2）的开关、上次结果与凭据状态。"""

    enabled: bool = True
    auto_launch: bool = True
    last_at: str = ""
    last_result: KeepaliveResult = ""
    #: 最近一次结果的脱敏短原因（ISSUE-007 B）；空串 = 旧记录 / 未记录。
    last_reason: str = ""
    #: 下次到期时刻（ISO）；关闭或从未执行过时为 null。
    due: str | None = None
    browser_running: bool = False
    credential: CredentialExpiryOut = Field(default_factory=CredentialExpiryOut)


class KeepaliveHistoryItemOut(BaseModel):
    """一条保活记录。``days_left`` 是那次保活读到的剩余天数（读不到为 null）。"""

    at: str = ""
    result: KeepaliveResult = ""
    trigger: KeepaliveTrigger = "manual"
    duration_ms: int = 0
    days_left: int | None = None
    #: 脱敏短原因（ISSUE-007 B）；空串 = 旧记录 / 未记录。
    reason: str = ""


class LoginKeepaliveOut(BaseModel):
    """``GET/PUT /api/apply/login-keepalive`` 的固定响应形状。"""

    cookie: CookieKeepaliveOut = Field(default_factory=CookieKeepaliveOut)
    boss: BossKeepaliveOut = Field(default_factory=BossKeepaliveOut)
    history: list[KeepaliveHistoryItemOut] = Field(default_factory=list)


class LoginKeepaliveUpdate(BaseModel):
    """部分更新：只改给出的字段（``None`` = 不动）。天数越界由 Literal 直接 422。"""

    cookie_enabled: bool | None = None
    cookie_days: KeepaliveDays | None = None
    boss_enabled: bool | None = None
    auto_launch: bool | None = None


class CookieSaveOut(BaseModel):
    """「立即保存登录」的计数结果。``names`` 只带 ``域名|名字``，**不带值**。"""

    scanned: int = 0
    promoted: int = 0
    skipped: int = 0
    failed: int = 0
    names: list[str] = Field(default_factory=list)
    state: LoginKeepaliveOut


__all__ = [
    "BossKeepaliveOut",
    "CookieKeepaliveOut",
    "CookieSaveOut",
    "CredentialExpiryOut",
    "KeepaliveDays",
    "KeepaliveHistoryItemOut",
    "KeepaliveResult",
    "KeepaliveTrigger",
    "LoginKeepaliveOut",
    "LoginKeepaliveUpdate",
]
