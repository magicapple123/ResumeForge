# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心路由汇总（prefix /api/mail）。

子路由按"账户/同步 → 读取 → 写发/AI"的顺序装配；同前缀下子路由各自注册即可。
"""

from __future__ import annotations

from fastapi import APIRouter

from .mail_accounts import router as accounts_router
from .mail_actions import router as actions_router
from .mail_ai import router as ai_router
from .mail_compose import router as compose_router
from .mail_read import router as read_router
from .mail_sync import router as sync_router

router = APIRouter(prefix="/api/mail", tags=["mail"])
router.include_router(accounts_router)
router.include_router(sync_router)
router.include_router(read_router)
router.include_router(actions_router)
router.include_router(compose_router)
router.include_router(ai_router)
