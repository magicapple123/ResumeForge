# SPDX-License-Identifier: Apache-2.0
"""资料箱：零散资料的持久化与检索。

资料可以是文字、链接、附件（图片缩略图或本机提取出的文档文字）。附件的原始文件
不落盘、不外发，与助手附件的取舍一致；照片只保存受限的 data URL。
"""

from __future__ import annotations

import json
import logging

from sqlalchemy import String, or_
from sqlalchemy.orm import Session

from ..models.material import Material
from ..schemas.material import (
    ORIGIN_KIND_EXTERNAL_RESUME,
    MaterialCreate,
    MaterialFileInput,
    MaterialOrigin,
    MaterialUpdate,
)
from . import trash

logger = logging.getLogger(__name__)

# 助手读取单条资料时的返回上限（工具结果）。
MAX_MATERIAL_TOOL_CHARS = 6_000

#: #44 列表排序三档：最近更新（默认）/ 最近创建 / 标题 A→Z。
MATERIAL_SORT_KEYS = ("updated", "created", "title")
DEFAULT_MATERIAL_SORT = "updated"


def _order_by(query, sort: str):
    """按排序档排序列化订单；未知值回落默认档（与前端下拉选项同源）。"""
    if sort == "created":
        return query.order_by(Material.created_at.desc(), Material.id.desc())
    if sort == "title":
        return query.order_by(Material.title.asc(), Material.id.asc())
    return query.order_by(Material.updated_at.desc(), Material.id.desc())


def _materials_query(db: Session, *, keyword: str = "", category: str = "", sort: str = DEFAULT_MATERIAL_SORT):
    """列表共用的过滤与排序：旧全量端点与新分页端点必须同源。"""
    query = db.query(Material).filter(trash.live_only(Material))
    if category.strip():
        query = query.filter(Material.category == category.strip())
    if keyword.strip():
        like = f"%{keyword.strip()}%"
        query = query.filter(
            or_(
                Material.title.like(like),
                Material.content.like(like),
                Material.note.like(like),
                Material.url.like(like),
                Material.category.like(like),
                # #44 搜索覆盖附件正文：files 是 JSON 列，先 cast 成字符串再 LIKE。
                # 不上全文索引：本地数据集量级下 LIKE 可落地，全文索引留给后续优化。
                Material.files.cast(String).like(like),
            )
        )
    return _order_by(query, sort)


def list_materials(
    db: Session, *, keyword: str = "", category: str = "", sort: str = DEFAULT_MATERIAL_SORT
) -> list[Material]:
    """按分类/关键词列出资料箱条目（只含未删除）。"""
    return _materials_query(db, keyword=keyword, category=category, sort=sort).all()


def list_materials_page(
    db: Session,
    *,
    keyword: str = "",
    category: str = "",
    sort: str = DEFAULT_MATERIAL_SORT,
    page: int = 1,
    page_size: int = 18,
) -> tuple[list[Material], int]:
    """分页取资料：过滤与排序与 :func:`list_materials` 完全一致，total 反映筛选后集合。"""
    base = _materials_query(db, keyword=keyword, category=category, sort=sort)
    total = base.count()
    rows = base.offset((max(1, page) - 1) * page_size).limit(max(1, page_size)).all()
    return rows, total


def material_or_none(db: Session, material_id: int) -> Material | None:
    """取一份资料；**已在回收站里的当作不存在**（见 ``claim_or_none`` 的说明）。"""
    material = db.get(Material, material_id)
    if material is None or trash.is_deleted(material):
        return None
    return material


#: #43 引用计数实现落在 ``user_file_refs``（副本域）；这里再导出，保持既有 import 路径可用。
from .user_file_refs import count_material_refs  # noqa: E402,F401


def describe_origin(db: Session, file_item: dict) -> dict | None:
    """#42 读取侧溯源状态：来源还在 / 已有新版本 / 已删除。

    返回 ``None`` 表示这份附件没有溯源信息（手动添加或历史数据）；状态：
    - ``current``：来源存活且原件 file_id 与收进时一致；
    - ``stale``：来源存活，但最新版本指向另一份原件（可点「更新为最新版」）；
    - ``missing``：来源已删除（降级展示「来源已删除」，不阻塞查看附件本身）。
    """
    origin = file_item.get("origin")
    if not isinstance(origin, dict):
        return None
    kind = str(origin.get("kind") or "")
    source_id = origin.get("id")
    saved_file_id = origin.get("file_id")
    if kind == "external_resume":
        from .external_resumes import get_external_resume

        row = get_external_resume(db, int(source_id)) if source_id else None
        if row is None:
            return {"state": "missing", "title": "", "latest_file_id": None}
        latest_file_id = int(row.file_id)
        stale = saved_file_id is not None and latest_file_id != int(saved_file_id)
        return {
            "state": "stale" if stale else "current",
            "title": row.name or "",
            "latest_file_id": latest_file_id,
        }
    # 其它来源类型（如投递配图）目前只标注来源，不做版本比对。
    return {"state": "current", "title": "", "latest_file_id": saved_file_id}


def refresh_origin(db: Session, material: Material, index: int) -> dict:
    """#42 把第 ``index`` 个附件更新到来源的最新版本（只换 file_id 与原件元信息）。

    只在来源存活且确实存在新版本时改写；来源已删除或没有新版本时原样返回当前状态。
    不复制来源正文进资料正文——资料卡只存快照，结论仍以资料自身的标题/说明为准。
    """
    # 先深拷一层 dict / origin：material.files 是 JSON 列，getter 返回的缓存集合被
    # 原地改动不会被 ORM 追踪（JSON 无 MutableList/MutableDict 监听）；直接改缓存再
    # 整表替换，setter 比对新旧序列会判成"无变化"，UPDATE 不会发出。
    files = [dict(entry) for entry in (material.files or [])]
    if index < 0 or index >= len(files):
        raise ValueError("附件序号不存在")
    item = files[index]
    origin = item.get("origin") if isinstance(item, dict) else None
    if not isinstance(origin, dict) or origin.get("kind") != "external_resume":
        raise ValueError("这份附件没有可更新的来源")
    from .external_resumes import get_external_resume

    row = get_external_resume(db, int(origin["id"]))
    if row is None:
        return {"state": "missing", "updated": False}
    latest_file_id = int(row.file_id)
    if origin.get("file_id") == latest_file_id:
        return {"state": "current", "updated": False, "file_id": latest_file_id}
    origin = dict(origin)
    item["origin"] = origin
    item["file_id"] = latest_file_id
    origin["file_id"] = latest_file_id
    material.files = files
    db.commit()
    db.refresh(material)
    return {"state": "current", "updated": True, "file_id": latest_file_id}


def create_material(db: Session, payload: MaterialCreate) -> Material:
    """新增一条资料箱条目。"""
    material = Material(**payload.model_dump())
    db.add(material)
    db.commit()
    db.refresh(material)
    logger.info(
        "已新增资料 id=%s category=%s 附件=%s", material.id, material.category, len(material.files)
    )
    return material


def update_material(db: Session, material: Material, payload: MaterialUpdate) -> Material:
    for field, value in payload.model_dump().items():
        setattr(material, field, value)
    db.commit()
    db.refresh(material)
    return material


def delete_material(db: Session, material_id: int) -> bool:
    """移入回收站（软删除）；彻底删除在「回收站」里单独提供。"""
    material = db.get(Material, material_id)
    if material is None or trash.is_deleted(material):
        return False
    trash.soft_delete(db, "material", material)
    db.commit()
    return True


def material_brief(material: Material) -> dict:
    """列表视图：不含附件正文，避免助手上下文被零散资料占满。"""
    return {
        "id": material.id,
        "标题": material.title,
        "分类": material.category,
        "链接": material.url,
        "备注": material.note,
        "正文预览": material.content[:200],
        "附件": [str(item.get("name", "")) for item in material.files if isinstance(item, dict)],
        "更新时间": material.updated_at.isoformat() if material.updated_at else None,
    }


def material_detail_text(material: Material, max_chars: int = MAX_MATERIAL_TOOL_CHARS) -> str:
    """详情视图：正文 + 附件文字，按预算截断。"""
    parts = [f"标题：{material.title}", f"分类：{material.category}"]
    if material.url:
        parts.append(f"链接：{material.url}")
    if material.note:
        parts.append(f"备注：{material.note}")
    if material.content:
        parts.append(f"正文：\n{material.content}")
    for item in material.files:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name", "附件"))
        text = str(item.get("text", "") or "").strip()
        has_image = bool(item.get("data_url"))
        if text:
            parts.append(f"[附件 {name}]\n{text}")
        elif has_image:
            parts.append(f"[附件 {name}]（图片，正文未提取）")
        else:
            parts.append(f"[附件 {name}]（无可用文字）")
    text = "\n\n".join(parts)
    if len(text) > max_chars:
        text = f"{text[:max_chars].rstrip()}…"
    return text


def material_categories(db: Session) -> list[str]:
    """已使用过的分类，供助手与界面给出建议。"""
    rows = db.query(Material.category).distinct().all()
    return sorted({row[0] for row in rows if row[0]})


def create_material_from_external_resume(db: Session, resume_id: int) -> Material:
    """#42 把一份外部简历收进资料箱：复用其原件副本，附件带溯源快照。

    不复制正文进资料正文；资料卡只存快照，标题沿用外部简历名，正文留空由用户补
    「这是什么、为什么留着」。来源已在回收站 / 不存在时返回 None，由接口层转 404。
    """
    from ..models.profile import utcnow
    from ..models.user_file import UserFile
    from .external_resumes import get_external_resume

    row = get_external_resume(db, resume_id)
    if row is None:
        raise ValueError("外部简历不存在或已被删除")
    user_file = db.get(UserFile, int(row.file_id))
    saved_at = utcnow().isoformat()
    # 附件的三种形态由 pydantic 校验：这里直接造 ``MaterialFileInput``（而不是传 dict
    # 指望校验器把它变成模型），下游读到的就是声明出来的类型。
    file_input = MaterialFileInput(
        name=user_file.original_name if user_file else (row.name or "外部简历"),
        mime_type=user_file.mime if user_file else "",
        size_bytes=user_file.size if user_file else 0,
        text=row.text or "",
        data_url="",
        file_id=int(row.file_id),
        origin=MaterialOrigin(
            kind=ORIGIN_KIND_EXTERNAL_RESUME,
            id=int(row.id),
            file_id=int(row.file_id),
            saved_at=saved_at,
        ),
    )
    payload = MaterialCreate(
        title=(row.name or "外部简历")[:120],
        category="其他",
        content="",
        files=[file_input],
    )
    return create_material(db, payload)


def dump_files(files: list[dict]) -> str:
    """调试/日志用途的紧凑表示，不泄露正文。"""
    return json.dumps(
        [{"name": item.get("name", ""), "size": item.get("size_bytes", 0)} for item in files],
        ensure_ascii=False,
    )


__all__ = [
    "MAX_MATERIAL_TOOL_CHARS",
    "count_material_refs",
    "create_material",
    "create_material_from_external_resume",
    "delete_material",
    "list_materials",
    "list_materials_page",
    "material_brief",
    "material_categories",
    "material_detail_text",
    "material_or_none",
    "refresh_origin",
    "update_material",
]
