# SPDX-License-Identifier: Apache-2.0
"""「智能排版」端点：逐档排满计划与可选的 AI 挑选。

与旧「自动一页」的区别：旧按钮只在分析接口里拿一份**基于浏览器量到的高度**的收紧阶梯；
新按钮由客户端把每一档候选 CSS 注入真实预览逐档实测，所以这里只负责：

* ``POST /{resume_id}/layout/fill-plan``：按当前版式口径生成双向候选（纯计算、不写库、
  不调模型、不判断页数）；``extreme=true`` 才附极限收紧档。
* ``POST /{resume_id}/layout/fill-plan/pick``：把客户端实测后的最多 3 档数值摘要交给
  已配置的大模型挑一档；模型只返回候选 key，服务端校验 key ∈ 候选集合。未配置模型
  返回 400，模型/网络/超时/非法输出一律转成受控的 4xx/5xx（绝不裸 500），客户端据此
  静默回落纯规则挑选。

命名空间契约：``create_provider`` / ``get_llm_config`` 只经 ``_api.<name>`` 调用期读取
（测试以 monkeypatch 替换包命名空间里的锚点，from-import 会静默断开 patch）。
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ...database import get_db
from ...models.resume import ResumeRecord
from ...runtime.blocking import run_sync
from ...schemas.resume_analysis import (
    LayoutFillCandidateOut,
    LayoutFillChangeOut,
    LayoutFillEffectOut,
    LayoutFillPickOut,
    LayoutFillPickRequest,
    LayoutFillPlanOut,
    LayoutFillPlanRequest,
    LayoutFillThresholdsOut,
)
from ...services import trash
from ...services.llm.base import LLMError
from ...services.llm.structured_output import parse_json_object
from ...services.resume.resume_fill import (
    build_fill_plan,
    build_pick_prompt,
    resolve_pick_choice,
)
from ...services.resume.resume_record import analyzed_format_config
from .. import resumes as _api
from .._disconnect import client_gone, run_until_disconnect

logger = logging.getLogger(__name__)

router = APIRouter(tags=["resumes"])

# AI 挑选只做一次短决策：5 秒预算足够，超时就回落规则挑选（前端已实测过全部候选）。
PICK_DEADLINE_SECONDS = 5.0


def _resume_or_404(db: Session, resume_id: int) -> ResumeRecord:
    record = db.get(ResumeRecord, resume_id)
    if record is None or trash.is_deleted(record):
        raise HTTPException(status_code=404, detail="简历记录不存在或已被删除")
    return record


def _effect_out(effect: dict | None) -> LayoutFillEffectOut | None:
    if effect is None:
        return None
    return LayoutFillEffectOut(
        font_px=float(effect["font_px"]),
        line_height=float(effect["line_height"]),
        page_padding=float(effect["page_padding"]),
        section_gap=float(effect["section_gap"]),
    )


@router.post("/{resume_id}/layout/fill-plan", response_model=LayoutFillPlanOut)
def plan_layout_fill(
    resume_id: int, payload: LayoutFillPlanRequest, db: Session = Depends(get_db)
) -> LayoutFillPlanOut:
    """生成「智能排版」的双向候选清单（只读计算：不写库、不调模型）。"""
    record = _resume_or_404(db, resume_id)
    format_config = analyzed_format_config(db, record, payload)
    template = payload.template or record.template
    font_scale = payload.font_scale or record.font_scale
    plan = build_fill_plan(template, font_scale, format_config, extreme=payload.extreme)
    return LayoutFillPlanOut(
        candidates=[
            LayoutFillCandidateOut(
                key=item.key,
                label=item.label,
                direction=item.direction,
                tier=item.tier,
                config=dict(item.config),
                css=item.css,
                changes=[
                    LayoutFillChangeOut(
                        key=change["key"],
                        before=float(change["before"]),
                        after=float(change["after"]),
                    )
                    for change in item.changes
                ],
            )
            for item in plan.candidates
        ],
        thresholds=LayoutFillThresholdsOut(**plan.thresholds),
        extreme_available=plan.extreme_available,
        extreme_effect=_effect_out(plan.extreme_effect),
        exhausted=plan.exhausted,
    )


def _prepare_pick(db: Session, resume_id: int) -> Any:
    """同步准备段：校验记录存在、模型三要素齐全，然后归还请求连接。

    ``api_key`` 也必须非空：只填了 ``base_url``/``model`` 而没填密钥时，不能拿着空 key
    去请求外部接口（会白等超时），直接按未配置返回 400，前端回落规则。
    """
    try:
        _resume_or_404(db, resume_id)
        config = _api.get_llm_config(db)
        base_url = (getattr(config, "base_url", None) or "").strip()
        model = (getattr(config, "model", None) or "").strip()
        api_key = (getattr(config, "api_key", None) or "").strip()
        if not base_url or not model or not api_key:
            raise HTTPException(status_code=400, detail="尚未配置大模型 API")
        return _api.create_provider(config)
    finally:
        # 只关本请求借来的连接引用；get_db 的收尾再次 close 是幂等的。
        db.close()


async def _ask_provider(provider: Any, payload: LayoutFillPickRequest) -> tuple[str, str]:
    """单次同步短决策：关闭思考模式 + 硬超时预算，只接受候选集合内的 key。"""
    provider.request_deadline_seconds = PICK_DEADLINE_SECONDS
    raw = await asyncio.wait_for(
        provider.chat(
            [
                {"role": "system", "content": "你只输出一个 JSON 对象，不输出任何解释或代码围栏。"},
                {"role": "user", "content": build_pick_prompt(payload.model_dump())},
            ],
            thinking=False,
        ),
        timeout=PICK_DEADLINE_SECONDS,
    )
    data = parse_json_object(raw, label="智能排版挑选")
    return resolve_pick_choice(data, [item.key for item in payload.candidates])


@router.post("/{resume_id}/layout/fill-plan/pick", response_model=LayoutFillPickOut)
async def pick_layout_fill(
    request: Request,
    resume_id: int,
    payload: LayoutFillPickRequest,
    db: Session = Depends(get_db),
) -> LayoutFillPickOut:
    """让已配置的大模型在最多 3 档实测候选里挑一档（只返回 key，不改版式）。"""
    try:
        # 准备段与调用段放进同一个受控 try：create_provider 配置异常也返回 502 而非裸 500。
        provider = await run_sync(_prepare_pick, db, resume_id)
        result = await run_until_disconnect(
            request, _ask_provider(provider, payload), what="智能排版挑选"
        )
    except HTTPException:
        raise
    except LLMError as exc:
        raise HTTPException(status_code=502, detail=f"AI 挑选没有完成：{exc}") from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=502, detail="AI 挑选超时，请重试") from exc
    except ValueError as exc:
        # 模型返回了不在候选集合里的 key：明确拒绝，前端据此回落规则挑选。
        raise HTTPException(status_code=422, detail=str(exc) or "AI 挑选结果不合法") from exc
    except Exception as exc:  # noqa: BLE001 - 外部模型调用失败要转成用户可读错误
        # 日志只记异常类型，避免第三方 provider 报错文本里夹带密钥等敏感片段。
        logger.warning("smart layout pick failed (%s)", type(exc).__name__)
        raise HTTPException(status_code=502, detail="AI 挑选没有完成") from exc
    if result is None:
        raise client_gone("智能排版挑选")
    choice, reason = result
    return LayoutFillPickOut(choice=choice, reason=reason)
