# SPDX-License-Identifier: Apache-2.0
"""外部简历「识别文字」端点（#31）：`POST /api/external-resumes/{id}/recognize-text`。

复用面试材料的视觉 / OCR 链路把扫描件、图片型简历识别成文字，写出 ``source=recognize``
的新版本；识别失败不落 0 字版本。

错误形状：404 = 不存在 / 原件缺失；422 = 已有文字或识别结果为空；400 = 识别模型未配置；
502 = 模型调用失败。

线程边界（RF-02）：取行、读设置、造 provider、读原件、落库、回显这些同步 IO 都在
``run_sync`` 工作单元里；异步段只跑识别（纯网络 / 解析），不持有请求 Session。
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models.external_resume import ExternalResumeRevision
from ..runtime.blocking import run_sync
from ..schemas.external_resume import (
    ExternalResumeDetail,
    ExternalResumeRecognizeOut,
    ExternalResumeRevisionOut,
)
from ..services import external_resume_recognize as recognize
from ..services import external_resume_versions as versions
from ..services.interview.interview_material import ExtractedMaterial
from ..services.llm import create_provider
from ..services.llm.base import BaseLLMProvider, LLMError
from ..services.llm_settings import get_llm_config
from ..services.ocr.policy import OcrContext, load_ocr_context
from ..services.text_extraction import llm_is_configured
from .external_resume_shared import detail_of, get_or_404, revision_out

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/external-resumes", tags=["external-resumes"])


@dataclass(frozen=True)
class _RecognizePrep:
    """识别入口的冻结输入：纯数据 + provider；识别期不持有请求 Session。"""

    resume_id: int
    name: str
    raw: bytes
    ocr: OcrContext
    provider: BaseLLMProvider | None


def _prep_unit(db: Session, resume_id: int) -> _RecognizePrep:
    """同步准备段：404 取行、已有文字挡回、解析识别配置、读原件字节。"""
    row = get_or_404(db, resume_id)
    if (row.text or "").strip():
        raise HTTPException(status_code=422, detail="这份简历已有文字，无需再次识别")

    ocr = load_ocr_context(db)
    config = get_llm_config(db)
    vision_ready = llm_is_configured(config)
    if not ocr.configured and not vision_ready:
        # 只写原因：动作（"去设置页配置"）由前端 errorGuidance 拼，否则用户会看到两段"请你…"。
        raise HTTPException(status_code=400, detail="尚未配置识别模型")
    provider = create_provider(config) if vision_ready else None
    name, raw = recognize.read_source(db, row)
    return _RecognizePrep(resume_id=int(row.id), name=name, raw=raw, ocr=ocr, provider=provider)


def _persist_unit(
    db: Session, resume_id: int, material: ExtractedMaterial
) -> tuple[ExternalResumeRevision, list[str], str]:
    row = get_or_404(db, resume_id)
    return recognize.persist(db, row, material)


def _compose_unit(
    db: Session, resume_id: int, revision: ExternalResumeRevision
) -> tuple[ExternalResumeDetail, ExternalResumeRevisionOut]:
    row = get_or_404(db, resume_id)
    return detail_of(db, row), revision_out(revision, row)


@router.post("/{external_resume_id}/recognize-text", response_model=ExternalResumeRecognizeOut)
async def recognize_external_resume(external_resume_id: int, db: Session = Depends(get_db)):
    """识别扫描件 / 图片原件的文字，写出新版本；不改写其它历史版本。"""
    prep = await run_sync(_prep_unit, db, external_resume_id)
    try:
        material = await recognize.recognize_source(
            prep.name, prep.raw, provider=prep.provider, ocr=prep.ocr
        )
        revision, warnings, parser = await run_sync(_persist_unit, db, prep.resume_id, material)
    except versions.RevisionFileMissing as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except LLMError as exc:
        logger.warning("外部简历识别文字失败：%s", exc)
        raise HTTPException(status_code=502, detail=f"识别文字失败：{exc}") from exc
    except Exception as exc:  # noqa: BLE001 - 为用户提供可理解的失败提示
        logger.exception("外部简历识别文字发生内部错误")
        raise HTTPException(status_code=502, detail="识别文字失败") from exc

    resume, revision_dto = await run_sync(_compose_unit, db, prep.resume_id, revision)
    return ExternalResumeRecognizeOut(
        resume=resume,
        revision=revision_dto,
        parser=parser,
        warnings=warnings,
    )


__all__ = ["router"]
