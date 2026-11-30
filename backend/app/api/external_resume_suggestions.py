# SPDX-License-Identifier: Apache-2.0
"""外部简历岗位化建议端点（#22）：`POST /api/external-resumes/{id}/suggestions`。

与内部简历的建议链路同口径：**只给条目化建议，不改字**。建议片段（``fragment``）必须能在
简历正文里逐字定位，定位不到的条目由服务层丢弃并带警告。

错误形状沿用本子域：404 = 不存在或已删除；422 = 无文字 / 未绑岗位 / 超预算；400 = 模型未配置；
502 = 模型调用失败。

线程边界（RF-02）：取行、读配置、造 provider 等同步 IO 全在 :func:`_prepare_unit` 里，由
``run_sync`` 送进 worker；异步段只吃纯数据（``SuggestionsPrep``），不持有请求 Session。
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..runtime.blocking import run_sync
from ..schemas.external_resume import ExternalResumeSuggestionsOut
from ..services import external_resume_suggestions as suggestions
from ..services.llm import create_provider
from ..services.llm.base import LLMError
from ..services.llm_settings import get_llm_config
from ..services.model_context_windows import configured_model_window
from ..services.resume.resume_prompt_budget import derive_resume_prompt_chars
from .external_resume_shared import get_or_404

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/external-resumes", tags=["external-resumes"])


def _prepare_unit(db: Session, resume_id: int) -> suggestions.SuggestionsPrep:
    """同步准备段：404 取行、读模型配置、造调用器、做前置校验与预算裁剪。"""
    row = get_or_404(db, resume_id)
    config = get_llm_config(db)
    if not (config.base_url.strip() and config.model.strip()):
        raise HTTPException(status_code=400, detail="尚未配置大模型 API")
    provider = create_provider(config)
    char_limit = derive_resume_prompt_chars(configured_model_window(config).tokens)
    return suggestions.prepare_suggestions(db, row, provider=provider, char_limit=char_limit)


@router.post("/{external_resume_id}/suggestions", response_model=ExternalResumeSuggestionsOut)
async def suggest_external_resume(external_resume_id: int, db: Session = Depends(get_db)):
    """对照关联岗位 JD 生成岗位化建议；不修改简历内容。"""
    try:
        prep = await run_sync(_prepare_unit, db, external_resume_id)
        result = await suggestions.generate_suggestions(prep)
    except HTTPException:
        raise
    except suggestions.SuggestionsPreconditionError as exc:
        # 前置条件失败：detail 仍是用户可见文案，code 给前端做分支（不并列两份文案）。
        return JSONResponse(
            status_code=422, content={"detail": exc.message, "code": exc.code}
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except LLMError as exc:
        logger.warning("外部简历岗位建议生成失败：%s", exc)
        raise HTTPException(status_code=502, detail=f"生成岗位化建议失败：{exc}") from exc
    except Exception as exc:  # noqa: BLE001 - 为用户提供可理解的失败提示
        logger.exception("外部简历岗位建议发生内部错误")
        raise HTTPException(status_code=502, detail="生成岗位化建议失败") from exc

    return ExternalResumeSuggestionsOut(resume_id=int(prep.resume_id), **result)


__all__ = ["router"]
