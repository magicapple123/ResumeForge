# SPDX-License-Identifier: Apache-2.0
"""工具结果「前往查看」链接（Q21）：统一生成带实体 id 的页面深链。

只使用前端已登记的深链路由与查询参数（``frontend/src/utils/deepLinks.ts``）：
- 岗位：``/jobs?job_id=<id>``
- 内部简历：``/resumes?resume_id=<id>``
- 外部简历：``/resumes/external?resume=<id>``

传入无效 id（None / 布尔值 / 非正整数 / 非数字字符串）时静默回落到对应列表路径，
避免把 ``?job_id=0`` 或 ``?resume_id=None`` 拼进用户可点击的链接。
"""

from __future__ import annotations


def _positive_id(entity_id: object) -> int | None:
    """只接受正整数（或纯数字正整数字符串）；bool 与非法值一律返回 None。"""
    if isinstance(entity_id, bool):
        return None
    if isinstance(entity_id, int):
        return entity_id if entity_id > 0 else None
    if isinstance(entity_id, str):
        text = entity_id.strip()
        if text.isascii() and text.isdigit():
            parsed = int(text)
            return parsed if parsed > 0 else None
    return None


def job_deeplink(job_id: object) -> str:
    """岗位详情抽屉深链；无效 id 回落到岗位列表 ``/jobs``。"""
    parsed = _positive_id(job_id)
    return f"/jobs?job_id={parsed}" if parsed is not None else "/jobs"


def resume_deeplink(resume_id: object) -> str:
    """内部简历详情弹层深链；无效 id 回落到简历中心 ``/resumes``。"""
    parsed = _positive_id(resume_id)
    return f"/resumes?resume_id={parsed}" if parsed is not None else "/resumes"


def external_resume_deeplink(resume_id: object) -> str:
    """外部简历详情抽屉深链；无效 id 回落到外部简历列表 ``/resumes/external``。"""
    parsed = _positive_id(resume_id)
    return f"/resumes/external?resume={parsed}" if parsed is not None else "/resumes/external"


__all__ = [
    "external_resume_deeplink",
    "job_deeplink",
    "resume_deeplink",
]
