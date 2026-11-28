# SPDX-License-Identifier: Apache-2.0
"""手动备份接口（RF-25）：``backups/`` 目录的列表与可恢复删除。

没有自动清理，没有"全部删除"：每份快照的删除都是用户在界面上逐份确认后
**移动到** ``backups/.trash/``，要找回去那里拿。
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..database import get_db, session_engine
from ..services.data_backup.manual_backups import (
    list_manual_backups,
    manual_backups_directory,
    trash_manual_backup,
)
from ..services.data_backup.paths import database_path
from ..services.system_reveal import open_directory

router = APIRouter(prefix="/api/backups", tags=["backups"])

# 只允许打开这两个目录：手动备份目录与数据目录。请求体里不接受任意路径，
# 避免把「打开文件夹」做成一个可读任意目录的原语。
_REVEAL_TARGETS = {"backups", "data"}


class RevealRequest(BaseModel):
    target: str = Field(max_length=16)


@router.get("/manual")
def read_manual_backups(db: Session = Depends(get_db)) -> dict:
    bind = session_engine(db)
    return list_manual_backups(bind)


@router.post("/manual/reveal")
def reveal_manual_backups(payload: RevealRequest, db: Session = Depends(get_db)) -> dict:
    """在系统文件管理器里打开备份目录或数据目录（只读定位，不删不改）。"""
    target = payload.target.strip()
    if target not in _REVEAL_TARGETS:
        raise HTTPException(status_code=400, detail="只能打开备份目录或数据目录")
    bind = session_engine(db)
    data_dir = database_path(bind).parent
    directory = manual_backups_directory(bind) if target == "backups" else data_dir
    # 备份目录可能还不存在（从未备份过）；先建空目录再打开，按钮不能点了没反应。
    directory.mkdir(parents=True, exist_ok=True)
    try:
        open_directory(directory)
    except OSError as exc:
        raise HTTPException(status_code=500, detail="无法打开文件管理器") from exc
    return {"ok": True, "directory": str(directory)}



@router.delete("/manual/{name}")
def remove_manual_backup(name: str, db: Session = Depends(get_db)) -> dict:
    bind = session_engine(db)
    try:
        return trash_manual_backup(bind, name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="备份不存在或已被移除") from exc
