# SPDX-License-Identifier: Apache-2.0
"""单条投递记录（整改 #36）：首页「最近投出去的」点一行就只看这一条。

为什么单独成文件：``services/apply/_records.py`` 已到 496 行（500 预算），
而单条读取的组装与列表**同一份**（``_record_out`` + 三个派生字段）；
放这里只加一个薄函数，不动贴线的主模块。

数据集与软删口径：走 :func:`services.trash.get_live`，与 ``DELETE /records/{id}``
和提醒的单条读取同一套语义——**已在回收站里的当作不存在**。
"""

from sqlalchemy.orm import Session

from ...models.apply import ApplyTaskItem
from ...schemas.apply import ApplyRecordOut
from ...services import trash
from ._records import _queue_id_map, _record_out
from .lifecycle import jd_changed_map
from .track_link_map import track_id_map


def record_or_none(db: Session, record_id: int) -> ApplyTaskItem | None:
    """按 id 取一条投递记录；不存在或已软删返回 ``None``。"""
    return trash.get_live(db, ApplyTaskItem, record_id)


def record_detail_out(db: Session, item: ApplyTaskItem) -> ApplyRecordOut:
    """单条记录的出口结构：与列表同一份字段组装（含三个派生字段）。"""
    flags = jd_changed_map(db, [item.job_id])
    queue_ids = _queue_id_map(db, [item.job_id])
    track_ids = track_id_map(db, [item])
    return _record_out(
        item,
        jd_changed=flags.get(item.job_id or 0, False),
        queue_id=queue_ids.get(item.job_id or 0),
        track_id=track_ids.get(item.id),
    )
