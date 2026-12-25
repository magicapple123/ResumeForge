# SPDX-License-Identifier: Apache-2.0
"""reviews 域的 action 契约（T28 收尾批）：list_reviews。

只读：GET /api/interview/reviews ↔ 工具 list_reviews。
路由 limit 默认 100，工具默认 20；tool_defaults 保住工具历史默认值。
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING

from pydantic import AliasChoices, BaseModel, ConfigDict, Field

from ....schemas.interview_history import (
    InterviewReviewRecordCreate,
    InterviewReviewRecordOut,
)
from ...interview import interview_history
from ..legacy import tool_runner
from ..spec import ActionError, ActionOutcome, ActionSpec, HttpRoute, permission_enum
from ._compact_text import compact_model_text

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from ...assistant_tools.authorization import WritePreview

_DEFAULT_TOOL_LIMIT = 20


class ListReviewsInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    limit: int = Field(default=100, ge=1, le=200, description="可选，默认 20")


class GetReviewInput(BaseModel):
    # 路由路径参数真名 record_id；工具 schema 暴露友好名 review_id（两个名字均可校验通过）。
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    record_id: int = Field(
        ge=1,
        validation_alias=AliasChoices("review_id", "record_id"),
        description="复盘记录 id（先用 list_reviews 查）",
    )


def _run_list_reviews(db: Session, payload: ListReviewsInput) -> ActionOutcome:
    """复盘历史列表：与 ``GET /api/interview/reviews`` 同一个服务函数。"""
    return ActionOutcome(data=interview_history.list_reviews(db, limit=payload.limit))


def _run_get_interview_review(db: Session, payload: GetReviewInput) -> ActionOutcome:
    """单条复盘：与 ``GET /api/interview/reviews/{record_id}`` 同一个服务函数。"""
    record = interview_history.review_or_none(db, payload.record_id)
    if record is None:
        raise ActionError("not_found", "复盘记录不存在或已被删除")
    data = InterviewReviewRecordOut.model_validate(record).model_dump(mode="json")
    return ActionOutcome(
        summary=f"已读到复盘「{record.job_title or record.company}」",
        # W18 QA-3：suggestions（反向优化建议）与问题清单前置 + 紧凑 JSON（去 None/空格），
        # 保证长复盘被 12k 上限截断后仍能看到建议；data 结构不变。
        text=compact_model_text(
            data,
            ("id", "job_title", "company", "suggestions", "questions", "analysis", "model"),
        ),
        data=data,
    )


def _run_create_interview_review(
    db: Session, payload: InterviewReviewRecordCreate
) -> ActionOutcome:
    """保存一次复盘：与 ``POST /api/interview/reviews`` 同一个服务函数。"""
    record = interview_history.create_review(db, payload)
    brief = {
        "id": record.id,
        "job_title": record.job_title,
        "company": record.company,
        "question_count": len(record.questions or []),
    }
    return ActionOutcome(
        summary=f"已保存面试复盘（{record.job_title or record.company}）",
        text=json.dumps(brief, ensure_ascii=False),
        changed=True,
        data=InterviewReviewRecordOut.model_validate(record).model_dump(mode="json"),
    )


def _preview_create_interview_review(
    db: Session, payload: InterviewReviewRecordCreate
) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview

    target = payload.job_title or payload.company or "一次面试复盘"
    changes = [FieldChange(field="复盘对象", before=None, after=target)]
    if payload.questions:
        changes.append(
            FieldChange(field="问题清单", before=None, after=f"{len(payload.questions)} 条")
        )
    return WritePreview(
        target=target,
        scope="新增一条面试复盘记录（问题/答题思路/建议），不改动简历与资料",
        changes=changes,
    )


_ACTIONS: dict[str, ActionSpec] | None = None


def review_actions() -> dict[str, ActionSpec]:
    global _ACTIONS
    if _ACTIONS is not None:
        return _ACTIONS
    Permission = permission_enum()
    if _ACTIONS is not None:  # permission_enum 可能触发工具声明模块重入本构建器（首次 import 顺序）
        return _ACTIONS
    list_reviews = ActionSpec(
        name="list_reviews",
        description=(
            "列出保存过的面试复盘历史（真实被问问题清单 + 答题思路 + 反向优化建议）。"
            "用户问「我之前的复盘」时用它。"
        ),
        input_model=ListReviewsInput,
        permission=Permission.READ_ONLY,
        run=_run_list_reviews,
        run_tool=tool_runner("app.services.assistant_tools.report_tools", "_tool_list_reviews"),
        service_entry="interview.interview_history.list_reviews",
        tool_fields=("limit",),
        tool_defaults=(("limit", _DEFAULT_TOOL_LIMIT),),
        ignore_unknown_arguments=True,
        http=HttpRoute(
            "GET",
            "/api/interview/reviews",
            list[InterviewReviewRecordOut],
            tags=("interview-history",),
        ),
    )
    get_interview_review = ActionSpec(
        name="get_interview_review",
        description=(
            "读取某条保存过的面试复盘完整内容（真实问题清单、答题思路、反向优化建议）。"
            "用户问「那次复盘怎么分析的」时用它，先按 list_reviews 拿到记录 id。"
        ),
        input_model=GetReviewInput,
        permission=Permission.READ_ONLY,
        run=_run_get_interview_review,
        service_entry="interview.interview_history.review_or_none",
        http=HttpRoute(
            "GET",
            "/api/interview/reviews/{record_id}",
            InterviewReviewRecordOut,
            tags=("interview-history",),
        ),
    )
    create_interview_review = ActionSpec(
        name="create_interview_review",
        description=(
            "把用户口述的一次面试复盘保存下来：问题清单、答题思路、反向优化建议。"
            "内容只能来自用户叙述，不要自行编造问题或结论；可附带岗位/简历快照。"
        ),
        input_model=InterviewReviewRecordCreate,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_create_interview_review,
        preview=_preview_create_interview_review,
        service_entry="interview.interview_history.create_review",
        http=HttpRoute(
            "POST",
            "/api/interview/reviews",
            InterviewReviewRecordOut,
            status_code=201,
            tags=("interview-history",),
        ),
    )
    _ACTIONS = {
        list_reviews.name: list_reviews,
        get_interview_review.name: get_interview_review,
        create_interview_review.name: create_interview_review,
    }
    return _ACTIONS


def actions() -> dict[str, ActionSpec]:
    return review_actions()


__all__ = [
    "GetReviewInput",
    "ListReviewsInput",
    "actions",
    "review_actions",
]
