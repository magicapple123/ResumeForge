# SPDX-License-Identifier: Apache-2.0
"""外部简历质量检测的同步端点（纯文本可证明的 ATS 子集）。

为什么单独一个模块：外部简历列表/改字的路由已经接近行数预算，而 ATS 检测是**只读计算**，
与改字写入不是同一种事务边界。这里复用 ``external_resume_shared`` 的 404 语义（回收站
里的当作不存在），不新增第二套查重。

**没有风险扫描的同步端点**：风险扫描可能要调模型、几十秒，必须走统一任务地基
（``external_resume_risk``）。这里只保留纯本地、毫秒级的 ATS。
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas.ats import AtsCheckOut, AtsCheckRequest
from ..services import external_resume_quality as quality
from ..services import external_resumes as service
from .external_resume_shared import get_or_404

router = APIRouter(prefix="/api/external-resumes", tags=["external-resumes"])


@router.post("/{external_resume_id}/ats-check", response_model=AtsCheckOut)
def ats_check_external_resume(
    external_resume_id: int,
    payload: AtsCheckRequest | None = None,
    db: Session = Depends(get_db),
) -> AtsCheckOut:
    """对一份外部简历做 ATS 子集检测；无正文 → 422（与建议接口同一语义）。

    正文用 ``service.extract_text`` 现取（会顺手补齐历史行里缺失的正文），保证"刚上传、
    还没打开过"的那份也能检测。
    """
    row = get_or_404(db, external_resume_id)
    text = service.extract_text(db, row)
    try:
        return quality.check_external_resume_ats(
            text,
            jd_text=(payload.jd_text if payload is not None else ""),
            resume_id=external_resume_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


__all__ = ["router"]
