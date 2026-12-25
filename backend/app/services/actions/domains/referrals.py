# SPDX-License-Identifier: Apache-2.0
"""referrals 域的 action 契约（T28 Batch B：report 类域）。

迁移对（工具 ↔ 路由，真实成对存在）：

- list_referrals ↔ GET /api/referrals（只读）

**未迁移**：create_referral 的工具声明在 assistant_tools/p3_tools.py（不在本批允许改动的
文件内），因此 POST /api/referrals 保持原 handler；待 Lead 分配 p3_tools.py 后可迁。

行为保持：路由路径/方法/响应模型不变；工具 name/description/permission/service_entry 不变；
错误走契约层统一映射（旧路由的 422 校验错误改为 detail={code,message}）。
"""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict, Field

from ....schemas.referral import ReferralCreate, ReferralOut, ReferralUpdate
from ..spec import ActionError, ActionOutcome, ActionSpec, HttpRoute, permission_enum

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from ...assistant_tools.authorization import WritePreview

# 与 assistant_tools/_shared.py 的列表默认值一致；tests/test_actions_report_batch.py 钉住。
_DEFAULT_TOOL_LIST_LIMIT = 20


class ListReferralsInput(BaseModel):
    """list_referrals 两侧共用入参：GET /api/referrals 与工具 list_referrals。"""

    model_config = ConfigDict(extra="forbid")

    status: Literal["active", "submitted", "closed", "invalid", ""] = Field(
        default="", description="可选，内推状态"
    )
    keyword: str = Field(default="", description="可选，公司/岗位/内推人关键词")
    limit: int = Field(default=200, ge=1, le=500, description="可选，最多返回多少条，默认 20")


def _run_list_referrals(db: Session, payload: ListReferralsInput) -> ActionOutcome:
    from ...assistant_tools.report_tools import _tool_list_referrals
    from ...referral_service import list_referrals, referrals_out

    rows = list_referrals(db, status=payload.status, keyword=payload.keyword, limit=payload.limit)
    # 模型侧文案复用旧 handler（同一份服务实现；工具路径因此多一次同参查询，见证据日志）。
    legacy = _tool_list_referrals(
        db,
        {
            "status": payload.status,
            "keyword": payload.keyword,
            "limit": payload.limit,
        },
    )
    return ActionOutcome(
        summary=legacy.summary,
        text=legacy.text,
        link=legacy.link,
        data=referrals_out(db, rows),
    )


def _referral_tool_text(referral, summary: str) -> ActionOutcome:
    return ActionOutcome(
        summary=summary,
        text=json.dumps(
            {
                "id": referral.id,
                "company": referral.company,
                "position": referral.position or referral.job_title,
                "referrer_name": referral.referrer_name,
                "status": referral.status,
            },
            ensure_ascii=False,
        ),
        link="/apply",
        changed=True,
    )


def _run_create_referral(db: Session, payload: ReferralCreate) -> ActionOutcome:
    from ...referral_service import create_referral, referral_out

    referral = create_referral(db, payload)
    outcome = _referral_tool_text(
        referral, f"新增了内推记录（{referral.company or referral.referrer_name}）"
    )
    return ActionOutcome(
        summary=outcome.summary,
        text=outcome.text,
        link=outcome.link,
        changed=True,
        data=referral_out(db, referral),
    )


def _run_tool_create_referral(db: Session, payload: ReferralCreate) -> ActionOutcome:
    """工具侧保留旧 handler 的两条语义：公司/内推人至少其一 + position 回填 job_title。"""
    if not payload.company.strip() and not payload.referrer_name.strip():
        raise ValueError("至少要提供公司或内推人之一，否则这条内推没法跟别人区分")
    if not payload.job_title and payload.position:
        payload = payload.model_copy(update={"job_title": payload.position})
    return _run_create_referral(db, payload)


def _preview_create_referral(db: Session, payload: ReferralCreate) -> WritePreview:
    from ...assistant_tools.previews import preview_create_referral

    return preview_create_referral(db, payload.model_dump(exclude_unset=True, mode="json"))


class UpdateReferralInput(ReferralUpdate):
    model_config = ConfigDict(extra="forbid")

    referral_id: int = Field(ge=1, description="内推记录 id（先用 list_referrals 查）")


_REFERRAL_UPDATE_LABELS = {
    "company": "公司",
    "position": "岗位",
    "job_title": "岗位",
    "referrer_name": "内推人",
    "referrer_contact": "内推人联系方式",
    "relation": "关系",
    "channel": "渠道",
    "status": "状态",
    "referral_code": "内推码",
    "submitted_at": "提交日期",
    "note": "备注",
}


def _run_update_referral(db: Session, payload: UpdateReferralInput) -> ActionOutcome:
    from ...referral_service import referral_or_none, referral_out, update_referral

    referral = referral_or_none(db, payload.referral_id)
    if referral is None:
        raise ActionError("not_found", "内推记录不存在或已被删除")
    import json

    referral = update_referral(db, referral, payload)
    data = referral_out(db, referral).model_dump(mode="json")
    brief = {
        key: data[key]
        for key in ("id", "company", "position", "status", "job_title")
        if key in data
    }
    return ActionOutcome(
        summary=f"已更新内推记录（{referral.company or referral.referrer_name}）",
        text=json.dumps(brief, ensure_ascii=False),
        changed=True,
        data=data,
    )


def _preview_update_referral(db: Session, payload: UpdateReferralInput) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview
    from ...referral_service import referral_or_none

    referral = referral_or_none(db, payload.referral_id)
    target = (
        f"{referral.company or referral.referrer_name}"
        if referral is not None
        else f"内推记录 #{payload.referral_id}"
    )
    changes: list[FieldChange] = []
    for key, value in payload.model_dump(exclude_unset=True).items():
        if key == "referral_id":
            continue
        before = getattr(referral, key, None) if referral is not None else None
        # 显式传 None 时执行端会 SET NULL（exclude_unset=True），预览必须显示清空，不静默隐藏。
        after = "（清空）" if value is None else str(value)
        changes.append(
            FieldChange(
                field=_REFERRAL_UPDATE_LABELS.get(key, key),
                before=str(before) if before is not None else None,
                after=after,
            )
        )
    return WritePreview(
        target=target,
        scope="修改内推记录（只覆盖显式给出的字段）",
        changes=changes,
    )


_ACTIONS: dict[str, ActionSpec] | None = None


def referral_actions() -> dict[str, ActionSpec]:
    """构建（不注册）referrals 域 action，返回 name -> ActionSpec（幂等、可重入）。"""
    global _ACTIONS
    if _ACTIONS is not None:
        return _ACTIONS
    Permission = permission_enum()
    list_referrals = ActionSpec(
        name="list_referrals",
        description=(
            "列出内推记录（公司/岗位/内推人/关系/状态/是否已转化）。"
            "用户问「我有几个内推」「内推进展怎么样」时用它。"
        ),
        input_model=ListReferralsInput,
        permission=Permission.READ_ONLY,
        run=_run_list_referrals,
        service_entry="referral_service.list_referrals",
        tool_defaults=(("limit", _DEFAULT_TOOL_LIST_LIMIT),),
        http=HttpRoute("GET", "/api/referrals", list[ReferralOut], tags=("referrals",)),
    )
    create_referral = ActionSpec(
        name="create_referral",
        description=(
            "新增一条内推记录（公司/岗位/内推人/关系/渠道/状态）。"
            "用户说「记一条内推」「XX 帮我内推了」时调用，至少要给公司或内推人之一；"
            "状态默认进行中。内推码与备注图片等完整编辑请在「投递台」页做。"
        ),
        input_model=ReferralCreate,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_create_referral,
        run_tool=_run_tool_create_referral,
        preview=_preview_create_referral,
        service_entry="referral_service.create_referral",
        http=HttpRoute("POST", "/api/referrals", ReferralOut, status_code=201, tags=("referrals",)),
    )
    update_referral = ActionSpec(
        name="update_referral",
        description=(
            "修改某条内推记录的字段（公司/岗位/内推人/关系/渠道/状态/内推码/提交日期/备注），"
            "只覆盖显式给出的项。用户说「把这条内推状态改成已投递」「补一下内推人联系方式」时用它，"
            "先按 list_referrals 拿到记录 id。"
        ),
        input_model=UpdateReferralInput,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_update_referral,
        preview=_preview_update_referral,
        service_entry="referral_service.update_referral",
        http=HttpRoute("PATCH", "/api/referrals/{referral_id}", ReferralOut, tags=("referrals",)),
    )
    _ACTIONS = {
        list_referrals.name: list_referrals,
        create_referral.name: create_referral,
        update_referral.name: update_referral,
    }
    return _ACTIONS


def actions() -> dict[str, ActionSpec]:
    """domains 包的统一构建器入口（actions.catalog 自动发现用）。"""
    return referral_actions()


__all__ = ["ListReferralsInput", "UpdateReferralInput", "actions", "referral_actions"]
