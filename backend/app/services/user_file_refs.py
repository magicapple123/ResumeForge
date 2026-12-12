# SPDX-License-Identifier: Apache-2.0
"""用户文件副本的来源类型登记与引用计数（#43）。

从 ``user_files.py`` 拆出：副本库主体负责落盘 / 去重 / 预览反查，这里只回答两个问题——
1. 一份副本的 ``source_type`` 属于哪些已知取值（后端常量 ↔ 前端标签 key 双向守卫）；
2. 一份副本还被多少条未删除资料引用（删除 / 清理前的引用计数闸门）。

引用计数是删除前的硬闸门：只有零引用的副本才允许被彻底清理。files 是 JSON 列，
无法在 SQL 层做成员判定，本地数据集量级下在应用层逐条核对即可。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ..models.material import Material

#: user_file.source_type 的全部已知取值：后端常量与前端来源标签 key 必须一一对应
# （守卫测试 `test_materials_origin_search.test_source_types_mirror_frontend_label_keys`
# 双向钉住）。新增来源类型必须先登记在这里。
USER_FILE_SOURCE_TYPES = (
    "material",
    "photo",
    "job_note",
    "candidate_image",
    "chat_attachment",
    "external_resume",
    "apply_greeting_image",
    "assistant_doc",
)


def count_material_refs(db: Session, file_id: int) -> int:
    """统计某份原件被多少条**未删除**资料引用（file_id 命中 files[] 任一附件）。"""
    if not file_id:
        return 0
    from . import trash

    refs = 0
    rows = db.query(Material).filter(trash.live_only(Material)).all()
    for material in rows:
        for item in material.files or []:
            if isinstance(item, dict) and int(item.get("file_id") or 0) == int(file_id):
                refs += 1
                break
    return refs


__all__ = ["USER_FILE_SOURCE_TYPES", "count_material_refs"]
