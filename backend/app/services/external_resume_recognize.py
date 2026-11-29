# SPDX-License-Identifier: Apache-2.0
"""扫描件 / 图片型外部简历的「识别文字」链路（#31）。

复用面试材料的视觉 / OCR 链路（``interview_material``），不在外部简历侧另造一套识别：

- 图片（png / jpg / jpeg / webp）：先走 DeepSeek OCR，未配置或 OCR 失败再走视觉模型；
- 扫描件 PDF：本机文字层 + OCR，仍有扫描页位图时再交视觉模型兜底；
- 识别出的文字写成 ``source=recognize`` 的新版本（见 ``external_resume_versions.persist_recognize``）。

## 三段切分（线程边界 RF-02）

- :func:`read_source`：同步，从副本库读原件字节；
- :func:`recognize_source`：异步，纯识别，不碰数据库；
- :func:`persist`：同步，把识别结果落新版本。

## 失败纪律

- 识别结果为空（模型回"没有文字"、OCR 整页空、只剩占位符）**绝不落库**：不追加 0 字版本，
  原件与历史版本保持原样；``ValueError`` 由接口层映射成 422；
- 真走到视觉兜底却没有 provider（只配了 OCR Key）时，如实报缺什么，不让 ``None.chat`` 冒 500；
- 识别结果必须人工核对：新版本警告里固定带一条「机器识别，需核对」。
"""

from __future__ import annotations

import logging

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.orm import Session

from ..models.external_resume import ExternalResume, ExternalResumeRevision
from ..models.user_file import UserFile
from ..services.document_text import material_suffix
from ..services.interview.interview_material import (
    IMAGE_MATERIAL_SUFFIXES,
    IMAGE_NOT_RECOGNIZED,
    SCAN_PAGES_NOT_RECOGNIZED,
    VISION_PROVIDER_REQUIRED,
    ExtractedMaterial,
    extract_image_material,
    extract_text_material,
    recognize_material_scans,
)
from ..services.llm.base import BaseLLMProvider
from ..services.ocr.policy import OcrContext
from . import external_resume_versions as versions

logger = logging.getLogger(__name__)

#: 固定提示：机器识别结果可能有误漏，必须对照原件核对。随新版本警告下发。
CAUTION_WARNING = "机器识别，需核对：文字由 OCR 或视觉模型提取，可能有误漏，请对照原件核对。"


def read_source(db: Session, row: ExternalResume) -> tuple[str, bytes]:
    """读原件字节；文件缺失 / 越界抛 ``RevisionFileMissing``（接口层转 404）。"""
    path = versions.path_of_file(db, row.file_id)
    user_file = db.get(UserFile, row.file_id)
    name = (user_file.original_name if user_file is not None else "") or row.name or "外部简历"
    return name, path.read_bytes()


async def recognize_source(
    name: str,
    raw: bytes,
    *,
    provider: BaseLLMProvider | None,
    ocr: OcrContext | None,
) -> ExtractedMaterial:
    """按文件类型走 OCR / 视觉链路；识别不出文字抛 ``ValueError``，不落库。"""
    suffix = material_suffix(name)
    if suffix in IMAGE_MATERIAL_SUFFIXES:
        material = await extract_image_material(provider, name, raw, ocr)
    else:
        material = await run_in_threadpool(extract_text_material, name, raw, ocr)
        if material.scan_images:
            if provider is None:
                raise ValueError(VISION_PROVIDER_REQUIRED)
            material = await recognize_material_scans(provider, material)

    text = material.text.strip()
    if not text:
        raise ValueError(
            IMAGE_NOT_RECOGNIZED if suffix in IMAGE_MATERIAL_SUFFIXES else SCAN_PAGES_NOT_RECOGNIZED
        )
    return material


def persist(
    db: Session, row: ExternalResume, material: ExtractedMaterial
) -> tuple[ExternalResumeRevision, list[str], str]:
    """把识别结果写成 ``source=recognize`` 新版本；返回（新版本, 警告, parser）。"""
    revision, _warnings = versions.persist_recognize(db, row, text=material.text.strip())
    warnings = [*material.warnings, CAUTION_WARNING]
    logger.info(
        "外部简历识别文字完成 resume_id=%s parser=%s chars=%s",
        row.id,
        material.parser,
        len(material.text.strip()),
    )
    return revision, list(dict.fromkeys(warnings)), material.parser


__all__ = ["CAUTION_WARNING", "persist", "read_source", "recognize_source"]
