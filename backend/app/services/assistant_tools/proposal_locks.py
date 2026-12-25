# SPDX-License-Identifier: Apache-2.0
"""写入提案的参数快照锁定（乐观锁）：把预览时刻读到的版本号写进存储参数。

模型常常省略 ``expected_revision``；如果原样把含 ``None`` 的参数存进提案，用户点确认时
handler 就会走无条件 UPDATE 覆盖别人刚保存的新正文（TOCTOU）。这里在**生成提案**时把
当前 revision 锁进提案存储参数；确认执行只用这份锁定参数做条件写（``WHERE revision=?``），
遇到并发推进返回 ``conflict``/HTTP 409，绝不自动重试覆盖。
"""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from ...models.resume import ResumeRecord

#: 需要「预览时锁定当前 revision」的工具名集合。
REVISION_LOCKED_PROPOSAL_TOOLS = frozenset({"restore_resume_version"})


def lock_proposal_arguments(
    tool_name: str, db: Session, arguments: dict[str, Any]
) -> dict[str, Any]:
    """返回锁入乐观锁版本号的参数字典（不改调用方传入的 ``arguments``）。"""
    locked = dict(arguments)
    if tool_name not in REVISION_LOCKED_PROPOSAL_TOOLS:
        return locked
    if locked.get("expected_revision") is not None:
        return locked
    try:
        resume_id = int(locked.get("resume_id") or 0)
    except (TypeError, ValueError):
        return locked
    if resume_id <= 0:
        return locked
    record = db.get(ResumeRecord, resume_id)
    if record is not None:
        locked["expected_revision"] = int(record.revision or 0)
    return locked
