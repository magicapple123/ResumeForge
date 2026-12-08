# SPDX-License-Identifier: Apache-2.0
"""本地草稿的写侧服务（删除）。

草稿属于本地数据（远端草稿夹同步由 sync 负责）；删除只落本地行，不删任何已发送
副本或业务记录。数据集隔离核对在服务层做：跨数据集的行一律当不存在。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...models.mail_sync import MailDraft
from .common import dataset_key


def delete_draft(db: Session, draft_id: int) -> bool:
    """删除一条本地草稿；不存在/跨数据集返回 False（API 映射 404）。"""
    row = db.get(MailDraft, int(draft_id))
    if row is None or row.dataset_key != dataset_key():
        return False
    db.delete(row)
    db.commit()
    return True


__all__ = ["delete_draft"]
