# SPDX-License-Identifier: Apache-2.0
"""进度记录的字段写入与按键查找（识别导入下线后的保留件）。

``_apply_payload`` 是 track 字段写入的唯一实现（手工新增/编辑共用）；``_find_by_key``
按「公司 + 岗位」唯一键定位已有记录（投递台幂等接合点与确认记录复用）。

状态取舍规则见 ``models/tracker.py`` 的 :func:`resolve_status`。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..models.tracker import ApplicationTrack, normalize_key
from ..schemas.tracker import TrackCreate, TrackRecordIn, TrackUpdate


def _apply_payload(record: ApplicationTrack, payload: TrackCreate | TrackUpdate) -> None:
    record.company = payload.company
    record.title = payload.title
    record.company_key = normalize_key(payload.company)
    record.title_key = normalize_key(payload.title)
    record.status = payload.status
    record.stage_note = payload.stage_note
    # **这里刻意没有"默认今天"**：手工录入不可能知道投递日期（可能投递当天录，也可能
    # 三周后照着一封通知补录），替他填今天会把记录钉在错误的月份上，在投递趋势里造出
    # 一个从未发生过的尖峰。投递台的 :func:`record_applied` 默认今天是对的——那条路径
    # 叫"刚投出去"，日期是确知的。两条路径的差异是正当的，别顺手"统一"掉。
    # 表单那一侧用一键「填今天」降低留空的摩擦（见 TrackFormModal）。
    record.applied_at = payload.applied_at
    record.status_date = payload.status_date
    record.next_action = payload.next_action
    record.next_action_date = payload.next_action_date
    record.note = payload.note
    record.evidence = payload.evidence
    record.job_id = payload.job_id
    record.resume_id = payload.resume_id
    # 外部简历关联（T6）：与 ``resume_id`` 互斥，互斥判定在
    # ``schemas/tracker.TrackCreate`` 的 model_validator 里（唯一一处），这里只负责落库。
    record.external_resume_id = payload.external_resume_id
    # 渠道（RF-18）只在 TrackCreate/TrackUpdate 上。
    record.channel = payload.channel
    # 关联链接同理：只在手工新增/编辑（`TrackCreate`/`TrackUpdate`）上有。
    record.link = payload.link


def _find_by_key(db: Session, record: TrackRecordIn) -> ApplicationTrack | None:
    return (
        db.query(ApplicationTrack)
        .filter(
            ApplicationTrack.company_key == normalize_key(record.company),
            ApplicationTrack.title_key == normalize_key(record.title),
        )
        .one_or_none()
    )
