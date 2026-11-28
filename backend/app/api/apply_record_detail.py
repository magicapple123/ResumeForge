# SPDX-License-Identifier: Apache-2.0
"""单条投递记录端点（整改 #36）：``GET /api/apply/records/{record_id}``。

首页「最近投出去的」卡片点一行 → ``/apply?tab=records&record=N``；记录页拿着这个 id
直接取单条并打开抽屉，不必为了看一条而拉整页批次。

**注册顺序**：本模块由 ``api/apply.py`` 在 ``register_apply_extra_routes`` 之后调用，
所以 ``/records/stale``（字面量段）已经先注册，不会被 ``/{record_id}`` 抢走。
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.apply import ApplyRecordOut
from ..services.apply.record_detail import record_detail_out, record_or_none


def register_apply_record_detail_routes(router: APIRouter) -> None:
    @router.get("/records/{record_id}", response_model=ApplyRecordOut)
    def read_record(record_id: int, db: Session = Depends(get_db)):
        """单条投递记录：不存在 / 已进回收站统一 404。"""
        item = record_or_none(db, record_id)
        if item is None:
            raise HTTPException(status_code=404, detail="投递记录不存在或已被删除")
        return record_detail_out(db, item)
