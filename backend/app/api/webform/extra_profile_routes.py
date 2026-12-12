# SPDX-License-Identifier: Apache-2.0
"""字段目录、「网申资料」与记忆目标路由（职责①）。

从 ``api/webform.py`` 拆出。服务层符号一律经 ``webform_service`` 属性访问，
保证包属性 patch（``app.api.webform.webform_service.*``）继续生效。"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ...database import get_db
from ...runtime.blocking import run_sync
from ...schemas.webform import (
    WebFormExtraProfileIn,
    WebFormExtraProfileOut,
    WebFormExtraProfileParseIn,
    WebFormExtraProfileParseOut,
    WebFormFieldsOut,
    WebFormMemoryTargetsOut,
)
from ...services import webform as webform_service
from ...services.webform.extra_profile_parse import (
    WebformParseAborted,
    WebformParseInputError,
    prepare_parse_llm,
)
from ...services.webform.extra_profile_parse import (
    parse_extra_profile_text_draft as parse_extra_profile_text_draft_service,
)
from ...services.webform.field_types import normalize_group_id, normalize_grouped_payload
from .._disconnect import client_gone, run_until_disconnect

router = APIRouter(prefix="/api/webform", tags=["webform"])

logger = logging.getLogger(__name__)


# ===== 字段目录 =====


@router.get("/fields", response_model=WebFormFieldsOut)
def list_fields():
    """网申字段目录。界面由它驱动渲染——加字段只改后端常量表，不用动前端。"""
    return normalize_grouped_payload(webform_service.list_fields())


# ===== 「网申资料」=====
#
# 用户专门为网申表单录的补充资料（四六级分数、档案所在地、紧急联系人、身高视力…），
# **简历里没有**，所以单独存在 ``web_form_profile_entry`` 里。
#
# **只给网申填表用**：简历生成读的是 ``UserProfile``，完全不经过这两个接口，所以
# "生成简历不读这里"是结构保证的。助手也读不到（理由见 ``test_assistant_coverage.py``）。


@router.get("/extra-profile", response_model=WebFormExtraProfileOut)
def read_extra_profile(db: Session = Depends(get_db)):
    """字段清单 + 已填的值 + 每条的来源与档位（清单由后端下发，前端不写死字段名）。"""
    return normalize_grouped_payload(
        {
            **webform_service.list_extra_fields(db),
            "values": webform_service.extra_profile.list_entries(db),
            "details": webform_service.extra_profile.list_details(db),
            "repeated_groups": webform_service.repeated_profile.list_groups(db),
        }
    )


@router.put("/extra-profile", response_model=WebFormExtraProfileOut)
def write_extra_profile(payload: WebFormExtraProfileIn, db: Session = Depends(get_db)):
    """整份覆盖写入。没提到的 key 会被删除——这一屏就是「网申资料」的全部。

    ``details`` 只用于给**学到的**那几条指定来源与档位（``source`` / ``reuse``）。
    """
    try:
        webform_service.extra_profile.save_entries(
            db,
            payload.values,
            details={key: entry.model_dump() for key, entry in payload.details.items()},
            commit=False,
        )
        if payload.repeated is not None:
            webform_service.repeated_profile.save_groups(
                db,
                {
                    key: [record.model_dump() for record in records]
                    for key, records in payload.repeated.items()
                },
                commit=False,
            )
        db.commit()
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception:
        db.rollback()
        raise
    return normalize_grouped_payload(
        {
            **webform_service.list_extra_fields(db),
            "values": webform_service.extra_profile.list_entries(db),
            "details": webform_service.extra_profile.list_details(db),
            "repeated_groups": webform_service.repeated_profile.list_groups(db),
        }
    )


@router.get("/memory-targets", response_model=WebFormMemoryTargetsOut)
def list_memory_targets(db: Session = Depends(get_db)):
    """返回「记住这条」可以写入的目标。**只有「网申资料」**（理由见 profile_targets）。"""
    return {
        "targets": [
            {**target, "group": normalize_group_id(str(target.get("group") or ""))}
            for target in webform_service.profile_targets.build_memory_targets(db)
        ]
    }


# ===== 「网申资料」粘贴识别（项 12 / D20 / D21 / D22 / D32）=====
#
# 实现已下沉到 ``services/webform/extra_profile_parse.py``（Q-10 · #19）：后台任务
# handler 走**同一个**函数，识别与兜底策略不可能分叉。这里只保留 HTTP 形状：
# 输入不合法 → 422；识别期间客户端断开 → 499 语义的 ``client_gone``。


@router.post("/extra-profile/parse-text", response_model=WebFormExtraProfileParseOut)
async def parse_extra_profile_text_draft(
    payload: WebFormExtraProfileParseIn, request: Request, db: Session = Depends(get_db)
):
    """把粘贴的网申资料拆成草稿：目录内进 ``values``，目录外进 ``custom``（待用户勾选）。

    **不写库**（D20）："点了识别"不该变成"改了数据"，用户此刻还没校对。
    """
    try:
        # provider 在线程池里备好（读配置、关掉请求会话），解析函数只收它。
        provider = await run_sync(prepare_parse_llm, db)
        return await parse_extra_profile_text_draft_service(
            payload,
            provider,
            guard=lambda coro, what: run_until_disconnect(request, coro, what=what),
        )
    except WebformParseInputError as exc:
        # 在路由层抛：只有 HTTPException 的 detail 会被前端原样展示。
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except WebformParseAborted:
        raise client_gone("网申资料识别") from None
