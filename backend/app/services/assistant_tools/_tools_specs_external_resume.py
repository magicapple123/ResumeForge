# SPDX-License-Identifier: Apache-2.0
"""外部简历的两个**只读**工具：枚举（列表）与读当前版本正文（#3）。

外部简历是「用户上传的原件 + 上传时本地提取的正文」（``external_resume`` 表），与内部
简历（``resume_record`` 的结构化文档）刻意隔离。这两个工具补的是"助手看不见自己的外部
简历"这个缺口：在此之前只能靠用户在输入框里显式引用 ``external:7``，助手无法自己发现有
哪些、也无从读第二份。

三条硬约定：

1. **只读**：两条都是 ``READ_ONLY``，不写库、不改文件；``external:*`` 的任何写入仍由
   ``rewrite_policy.EXTERNAL_READ_ONLY`` 拦下（本文件完全不参与写路径）。
2. **数据范围**：归属 ``external_resumes``。范围关掉时不下发（``policy.tool_visible``）、
   直接调用被 ``_registry._ensure_allowed`` 拒绝并说明"范围已被用户关闭"。
3. **不把缺失答成空**：没有文字层的扫描件、已进回收站的 id，都给出结构化原因
   （``code`` + ``reason``），模型据此如实转述，而不是自信地分析一片空白。

正文截断沿用 :data:`MAX_MATERIAL_TEXT_CHARS`（与上传时提取正文同一口径），并在
``说明`` 里报「原 N 字」，避免模型以为简历只写了这么点。
"""

from __future__ import annotations

import json
from typing import Any

from sqlalchemy.orm import Session

from ...models.external_resume import ExternalResumeRevision
from ...schemas.interview_material import MAX_MATERIAL_TEXT_CHARS
from ..external_resume_queries import get_external_resume, job_titles, list_external_resumes
from ..resume_ref import (
    CODE_NO_TEXT,
    CODE_NOT_FOUND,
    EXTERNAL_NO_TEXT,
    EXTERNAL_NOT_FOUND,
)
from ._shared import DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT, int_argument
from ._types import Tool, ToolPermission, ToolResult
from .deeplinks import external_resume_deeplink

#: 空正文的如实标注（扫描件 / 整页图片 PDF）。写成常量，列表与详情共用一句措辞。
NO_TEXT_LAYER_NOTE = (
    "无文字层：这份是扫描件或整页图片的 PDF，上传时没提取到正文（原件仍在，可在外部"
    "简历页查看/导出；需要分析文字请先做一次「文本检查」或换带文字层的文件重新上传）。"
)

#: 详情正文被截断时的说明（必须带「原 N 字」：否则模型会以为简历只有这么多内容）。
_TRUNCATED_NOTE = (
    "当前版本正文共 {total} 字，这里给出前 {limit} 字（原 {total} 字）——"
    "不要据此认为简历只写了这么多；需要更多内容请让用户按段落粘贴或做一次定向分析。"
)

_LIST_EMPTY_NOTE = "没有找到符合条件的外部简历（用户可能没上传过，或关键词都不匹配）。"


def _limit_of(arguments: dict[str, Any]) -> int:
    """``limit`` 收口：缺省 20、非数字回落缺省、负数按 1、上限 50（不抛，模型参数不可信）。"""
    try:
        value = int(arguments.get("limit") or DEFAULT_LIST_LIMIT)
    except (TypeError, ValueError):
        value = DEFAULT_LIST_LIMIT
    return max(1, min(value, MAX_LIST_LIMIT))


def _brief(row, job_title: str) -> dict[str, Any]:
    """列表一行：模型挑哪一份只需要这几项（正文另走 get_external_resume）。"""
    has_text = bool((row.text or "").strip())
    item: dict[str, Any] = {
        "id": int(row.id),
        "resume_ref": f"external:{int(row.id)}",
        "name": row.name or "",
        "text_chars": int(row.text_chars or 0),
        "has_text": has_text,
        "job_title": job_title,
        "favorite": bool(row.favorite),
        "updated_at": row.updated_at.isoformat(timespec="seconds") if row.updated_at else "",
    }
    if not has_text:
        item["说明"] = NO_TEXT_LAYER_NOTE
    return item


def _tool_list_external_resumes(db: Session, arguments: dict) -> ToolResult:
    """列出未删除的外部简历（按更新时间倒序），keyword 走与列表页同一套搜索口径。"""
    limit = _limit_of(arguments)
    keyword = str(arguments.get("keyword") or "").strip()
    rows, total = list_external_resumes(
        db,
        keyword=keyword,
        page=1,
        page_size=limit,
        sort="updated_at",
        order="desc",
    )
    titles = job_titles(db, [int(row.job_id) for row in rows if row.job_id])
    items = [_brief(row, titles.get(int(row.job_id), "") if row.job_id else "") for row in rows]
    payload: dict[str, Any] = {"总数": int(total), "返回": len(items), "外部简历": items}
    if not items:
        payload["说明"] = _LIST_EMPTY_NOTE
    return ToolResult(
        text=json.dumps(payload, ensure_ascii=False),
        summary=f"查看了 {len(items)} 份外部简历",
        link="/resumes/external",
    )


def _tool_get_external_resume(db: Session, arguments: dict) -> ToolResult:
    """读一份外部简历的**当前版本**正文 + 名称 / 关联岗位 / 版本数。

    不存在与"没有文字层"都返回 ``found`` / ``code`` / ``reason`` 的结构化结果，而不是抛
    异常：前者是用户指错了 id（模型该回去列表重挑），后者是这份文件本身没有字（模型该
    如实说明并给出下一步），两者的正确反应完全不同，不能压成同一句"读取失败"。
    """
    raw_id = arguments.get("id")
    if raw_id in (None, ""):
        raw_id = arguments.get("external_resume_id")
    resume_id = int_argument(
        {"id": raw_id}, "id", "需要提供外部简历 id（先用 list_external_resumes 查）"
    )
    row = get_external_resume(db, resume_id)
    if row is None:
        payload = {
            "id": resume_id,
            "found": False,
            "code": CODE_NOT_FOUND,
            "reason": EXTERNAL_NOT_FOUND.format(resume_id=resume_id),
        }
        return ToolResult(
            text=json.dumps(payload, ensure_ascii=False),
            summary=f"外部简历 {resume_id} 不存在",
            link=external_resume_deeplink(resume_id),
        )

    titles = job_titles(db, [int(row.job_id)] if row.job_id else [])
    versions = (
        db.query(ExternalResumeRevision)
        .filter(ExternalResumeRevision.resume_id == int(row.id))
        .count()
    )
    payload = {
        "id": int(row.id),
        "resume_ref": f"external:{int(row.id)}",
        "found": True,
        "name": row.name or "",
        "text_chars": int(row.text_chars or 0),
        "job_title": titles.get(int(row.job_id), "") if row.job_id else "",
        "favorite": bool(row.favorite),
        "user_note": row.note or "",
        "versions": int(versions),
        "created_at": row.created_at.isoformat(timespec="seconds") if row.created_at else "",
        "updated_at": row.updated_at.isoformat(timespec="seconds") if row.updated_at else "",
    }
    raw = row.text or ""
    if not raw.strip():
        payload["has_text"] = False
        payload["code"] = CODE_NO_TEXT
        payload["reason"] = EXTERNAL_NO_TEXT
    else:
        payload["has_text"] = True
        payload["text"] = raw[:MAX_MATERIAL_TEXT_CHARS]
        if len(raw) > MAX_MATERIAL_TEXT_CHARS:
            payload["text_truncated"] = True
            payload["说明"] = _TRUNCATED_NOTE.format(total=len(raw), limit=MAX_MATERIAL_TEXT_CHARS)
    return ToolResult(
        text=json.dumps(payload, ensure_ascii=False),
        summary=f"查看了外部简历「{row.name or row.id}」",
        link=external_resume_deeplink(row.id),
    )


EXTERNAL_RESUME_TOOLS: tuple[Tool, ...] = (
    Tool(
        name="list_external_resumes",
        description=(
            # 描述只写模型做决定所需的最小集：这两条是新工具，描述每多一句就挤占每轮
            # 固定成本（见 test_worst_case_prompt_estimate_stays_bounded 的工具 schema 闸门）。
            "列出用户上传的外部简历（PDF/DOCX + 提取正文），可按名称/正文搜。"
            "返回 id、名称、字数、文字层、关联岗位、收藏、更新时间。"
            "说“我的外部简历”先拿 id，再调 get_external_resume 读正文；别凭记忆/字数猜。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "limit": {
                    "type": "integer",
                    "description": "可选，最多几份（默认 20，≤50）",
                },
                "keyword": {
                    "type": "string",
                    "description": "可选，按名称/正文过滤（同列表页口径）",
                },
            },
            "required": [],
        },
        handler=_tool_list_external_resumes,
        service_entry="external_resume_queries.list_external_resumes",
        permission=ToolPermission.READ_ONLY,
    ),
    Tool(
        name="get_external_resume",
        description=(
            "读外部简历当前版本正文（上传时提取，扫描件标“无文字层”），"
            "并回名称/岗位/版本数/收藏备注。id 来自 list_external_resumes 或用户引用；"
            "对助手只读，不改写，只给逐段建议。"
        ),
        parameters={
            "type": "object",
            "properties": {
                "id": {
                    "type": "integer",
                    "description": "外部简历 id（来自 list_external_resumes，非内部）",
                }
            },
            "required": ["id"],
        },
        handler=_tool_get_external_resume,
        service_entry="external_resume_queries.get_external_resume",
        permission=ToolPermission.READ_ONLY,
    ),
)

__all__ = ["EXTERNAL_RESUME_TOOLS", "NO_TEXT_LAYER_NOTE"]
