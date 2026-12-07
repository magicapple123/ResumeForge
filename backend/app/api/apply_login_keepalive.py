# SPDX-License-Identifier: Apache-2.0
"""Q10 投递台「登录保持」端点（``/api/apply/login-keepalive``）。

与 ``apply_browser_routes.py`` 一样是 ``api/apply.py`` 的拆片：只做校验、调 service、
把 ``ApplyServiceError`` 映射成状态码。**响应里没有任何 Cookie / token 值**——状态里
只有布尔、时刻、结果码与剩余天数。

挂载位置：由 ``apply_browser_routes`` 的 router 内嵌（两者同属"投递专用浏览器"域），
``api/apply.py`` 已在 ``/sites`` 之后 include 了那个 router；路径仍落在 ``/api/apply`` 下。
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.apply.login_keepalive import (
    CookieSaveOut,
    LoginKeepaliveOut,
    LoginKeepaliveUpdate,
)
from ..services.apply import apply_service, login_keepalive

router = APIRouter(tags=["apply"])


def _raise(exc: apply_service.ApplyServiceError) -> None:
    raise HTTPException(status_code=exc.status_code, detail=exc.detail)


@router.get("/login-keepalive", response_model=LoginKeepaliveOut)
def get_login_keepalive(db: Session = Depends(get_db)):
    """登录保持状态：开关、上次保活、历史、凭据剩余天数。只读、不触发任何访问。"""
    return login_keepalive.read_state(db)


@router.put("/login-keepalive", response_model=LoginKeepaliveOut)
def update_login_keepalive(payload: LoginKeepaliveUpdate, db: Session = Depends(get_db)):
    """部分更新四个开关；天数只接受 30/90/365（越界由 schema 422）。"""
    return login_keepalive.write_state(
        db,
        cookie_enabled=payload.cookie_enabled,
        cookie_days=payload.cookie_days,
        boss_enabled=payload.boss_enabled,
        auto_launch=payload.auto_launch,
    )


@router.post("/login-keepalive/save-cookies", response_model=CookieSaveOut)
def save_login_cookies(db: Session = Depends(get_db)):
    """立即保存/续期当前登录；浏览器没开时后台拉起，完成后关闭。"""
    try:
        return login_keepalive.save_cookies_now(db)
    except apply_service.ApplyServiceError as exc:
        _raise(exc)


@router.post("/login-keepalive/run", response_model=LoginKeepaliveOut)
def run_login_keepalive(db: Session = Depends(get_db)):
    """立即保活一次（手动触发）；结果可能为 ok / login_required / captcha / error。"""
    try:
        return login_keepalive.keepalive_now(db, trigger="manual")
    except apply_service.ApplyServiceError as exc:
        _raise(exc)


__all__ = ["router"]
