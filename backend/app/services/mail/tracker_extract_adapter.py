# SPDX-License-Identifier: Apache-2.0
"""识别层与现有进度识别的适配（只读）。

tracker_extract.local_tracker_records 要求"公司 + 岗位 + 状态信号"三者齐了才
产出条目，非常适合做**建议状态**；邮件识别只取它的结论当 suggested_status，
绝不写 tracker（写进度必须走 API 的"预览 → 勾选 → 确认"）。
"""

from __future__ import annotations

from ...schemas.tracker import TrackRecordIn
from ..tracker_extract import local_tracker_records


def local_records(text: str) -> list[TrackRecordIn]:
    """本地规则抽取的进度条目（只读建议；调用方自行决定写不写库）。"""
    try:
        records, _notes = local_tracker_records(text or "")
    except Exception:  # noqa: BLE001 - 识别失败降级为空
        return []
    return records


def local_suggestion(text: str) -> tuple[str, str]:
    """返回 (suggested_status, evidence)；没有可靠结果时返回 ("", "")。"""
    records = local_records(text)
    if not records:
        return "", ""
    first = records[0]
    return (first.status or "")[:32], (first.evidence or "")[:200]


__all__ = ["local_records", "local_suggestion"]
