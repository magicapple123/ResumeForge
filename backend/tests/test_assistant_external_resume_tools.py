# SPDX-License-Identifier: Apache-2.0
"""#3 外部简历对助手可枚举、可读（``list_external_resumes`` / ``get_external_resume``）。

外部简历此前的唯一入口是用户在输入框里显式引用 ``external:7``——助手既不知道有哪些，
也无法自己去读第二份。这里钉住补上的那两个**只读**工具，以及三条不能回归的口径：

1. **枚举**：软删不出现、keyword 过滤名称/正文、limit 有上限、空正文如实标注"无文字层"；
2. **详情**：当前版本正文按 ``MAX_MATERIAL_TEXT_CHARS`` 截断并报「原 N 字」、无文字层给
   结构化原因、不存在/已软删回 ``code=not_found``；
3. **边界**：总览数量与列表一致（只数未软删）；``external_resumes`` 范围关掉时两条工具
   不下发、直接调用被拒（不是回空列表）；写工具指向 ``external:*`` 仍被
   ``rewrite_policy.EXTERNAL_READ_ONLY`` 拒绝。
"""

from __future__ import annotations

import json

import pytest
from app.models.external_resume import ExternalResume, ExternalResumeRevision
from app.models.job import Job
from app.models.profile import utcnow
from app.models.user_file import UserFile
from app.schemas.interview_material import MAX_MATERIAL_TEXT_CHARS
from app.services.assistant_tools import data_scope
from app.services.assistant_tools import policy as tool_policy
from app.services.assistant_tools._registry import (
    execute_tool,
    execute_tool_async,
    tool_definitions,
)
from app.services.assistant_tools.job_tools import _tool_get_overview
from sqlalchemy.orm import Session

ALL = data_scope.DEFAULT_SCOPES
EXTERNAL_TOOLS = ("list_external_resumes", "get_external_resume")


def _file(db: Session, name: str = "resume.txt") -> UserFile:
    """外部简历的 file_id 指向 user_file；只读工具不碰磁盘，登记行够用。"""
    row = UserFile(
        sha256="0" * 64,
        disk_name="dummy-resume.txt",
        original_name=name,
        mime="text/plain",
        size=1,
        source_type="external_resume",
    )
    db.add(row)
    db.flush()
    return row


def _resume(
    db: Session,
    *,
    name: str,
    text: str = "示例正文",
    job_id: int | None = None,
    favorite: bool = False,
    deleted: bool = False,
    revisions: int = 1,
) -> ExternalResume:
    file = _file(db, name=f"{name}.txt")
    row = ExternalResume(
        file_id=file.id,
        original_file_id=file.id,
        name=name,
        text=text,
        text_chars=len(text),
        favorite=favorite,
        job_id=job_id,
        deleted_at=utcnow() if deleted else None,
    )
    db.add(row)
    db.flush()
    for index in range(revisions):
        db.add(
            ExternalResumeRevision(
                resume_id=row.id,
                file_id=file.id,
                text_chars=len(text),
                has_text=bool(text.strip()),
                source="upload" if index == 0 else "edit",
            )
        )
    db.commit()
    return row


def _ctx(scopes=ALL, *, writable: bool = False) -> tool_policy.ToolExecutionContext:
    return tool_policy.build_context(scopes=frozenset(scopes), writable=writable)


def _call(db: Session, name: str, arguments: dict, scopes=ALL):
    return execute_tool(db, name, arguments, ctx=_ctx(scopes))


def _payload(result) -> dict:
    return json.loads(result.text)


# ===== 列表 =====


def test_list_returns_metadata_and_skips_soft_deleted(db_session: Session):
    job = Job(title="后端工程师", company="示例公司")
    db_session.add(job)
    db_session.commit()
    live = _resume(
        db_session, name="带岗位的简历", text="熟悉 Python 与 SQL", job_id=job.id, favorite=True
    )
    scanned = _resume(db_session, name="扫描件", text="   ")
    gone = _resume(db_session, name="已删除的简历", text="不该出现", deleted=True)

    payload = _payload(_call(db_session, "list_external_resumes", {}))

    ids = [item["id"] for item in payload["外部简历"]]
    assert ids == [scanned.id, live.id]  # updated_at desc, id desc
    assert gone.id not in ids
    assert payload["总数"] == 2

    by_id = {item["id"]: item for item in payload["外部简历"]}
    assert by_id[live.id]["name"] == "带岗位的简历"
    assert by_id[live.id]["text_chars"] == len("熟悉 Python 与 SQL")
    assert by_id[live.id]["job_title"] == "后端工程师"
    assert by_id[live.id]["favorite"] is True
    assert by_id[live.id]["has_text"] is True
    assert by_id[live.id]["updated_at"]
    assert by_id[live.id]["resume_ref"] == f"external:{live.id}"
    # 空正文如实标注，而不是留一个让人误读的 0 字
    assert by_id[scanned.id]["has_text"] is False
    assert "无文字层" in by_id[scanned.id]["说明"]


def test_list_keyword_filters_name_and_text(db_session: Session):
    _resume(db_session, name="英文简历", text="Backend engineer with Go")
    _resume(db_session, name="中文简历", text="负责推荐系统排序")

    by_name = _payload(_call(db_session, "list_external_resumes", {"keyword": "英文"}))
    assert [item["name"] for item in by_name["外部简历"]] == ["英文简历"]

    by_text = _payload(_call(db_session, "list_external_resumes", {"keyword": "推荐系统"}))
    assert [item["name"] for item in by_text["外部简历"]] == ["中文简历"]

    empty = _payload(_call(db_session, "list_external_resumes", {"keyword": "不存在的词"}))
    assert empty["外部简历"] == []
    assert "没有找到" in empty["说明"]


def test_list_limit_is_capped_and_defaults_to_twenty(db_session: Session):
    for index in range(55):
        _resume(db_session, name=f"简历{index:02d}", text=f"正文 {index}")

    capped = _payload(_call(db_session, "list_external_resumes", {"limit": 999}))
    assert capped["返回"] == 50  # 上限钉死，模型要多也不给
    assert capped["总数"] == 55

    default = _payload(_call(db_session, "list_external_resumes", {}))
    assert default["返回"] == 20

    junk = _payload(_call(db_session, "list_external_resumes", {"limit": "很多"}))
    assert junk["返回"] == 20


# ===== 详情 =====


def test_get_returns_current_text_and_version_count(db_session: Session):
    job = Job(title="数据工程师")
    db_session.add(job)
    db_session.commit()
    row = _resume(db_session, name="数据岗简历", text="ETL 与数仓建设", job_id=job.id, revisions=3)

    payload = _payload(_call(db_session, "get_external_resume", {"id": row.id}))

    assert payload["found"] is True
    assert payload["name"] == "数据岗简历"
    assert payload["text"] == "ETL 与数仓建设"
    assert payload["text_chars"] == len("ETL 与数仓建设")
    assert payload["has_text"] is True
    assert payload["job_title"] == "数据工程师"
    assert payload["versions"] == 3
    assert payload["resume_ref"] == f"external:{row.id}"
    assert "text_truncated" not in payload


def test_get_marks_truncation_with_original_char_count(db_session: Session):
    long_text = "字" * (MAX_MATERIAL_TEXT_CHARS + 50)
    row = _resume(db_session, name="超长简历", text=long_text)

    payload = _payload(_call(db_session, "get_external_resume", {"id": row.id}))

    assert len(payload["text"]) == MAX_MATERIAL_TEXT_CHARS
    assert payload["text_truncated"] is True
    assert f"原 {MAX_MATERIAL_TEXT_CHARS + 50} 字" in payload["说明"]


def test_get_reports_missing_text_layer(db_session: Session):
    row = _resume(db_session, name="扫描件", text="")

    payload = _payload(_call(db_session, "get_external_resume", {"id": row.id}))

    assert payload["found"] is True
    assert payload["has_text"] is False
    assert payload["code"] == "no_text"
    assert "文字层" in payload["reason"]
    assert "text" not in payload


@pytest.mark.parametrize("deleted", [False, True])
def test_get_missing_or_deleted_returns_structured_reason(db_session: Session, deleted: bool):
    row = _resume(db_session, name="消失的简历", text="正文", deleted=deleted)
    resume_id = row.id if deleted else 99_999

    payload = _payload(_call(db_session, "get_external_resume", {"id": resume_id}))

    assert payload["found"] is False
    assert payload["code"] == "not_found"
    assert f"#{resume_id}" in payload["reason"]


# ===== 总览 =====


def test_overview_external_count_matches_list_and_skips_deleted(db_session: Session):
    _resume(db_session, name="A", text="a")
    _resume(db_session, name="B", text="")
    _resume(db_session, name="C", text="c", deleted=True)

    overview = json.loads(_tool_get_overview(db_session, {}).text)
    listed = _payload(_call(db_session, "list_external_resumes", {}))

    assert overview["数量"]["外部简历"] == 2
    assert overview["数量"]["外部简历"] == listed["总数"]


def test_overview_omits_external_count_when_scope_is_off(db_session: Session):
    _resume(db_session, name="A", text="a")
    data_scope.save_enabled_scopes(db_session, [key for key in ALL if key != "external_resumes"])
    try:
        overview = json.loads(_tool_get_overview(db_session, {}).text)
    finally:
        data_scope.save_enabled_scopes(db_session, list(ALL))

    assert "外部简历" not in overview["数量"]  # 不是 0 条
    assert "external_resumes" in overview["disabled_scopes"]


# ===== 数据范围门禁 =====


def test_tools_are_hidden_and_refused_when_scope_is_off(db_session: Session):
    _resume(db_session, name="A", text="a")
    off = frozenset(key for key in ALL if key != "external_resumes")

    visible = {item["function"]["name"] for item in tool_definitions(ctx=_ctx(off))}
    assert visible.isdisjoint(EXTERNAL_TOOLS)
    assert set(EXTERNAL_TOOLS) <= {
        item["function"]["name"] for item in tool_definitions(ctx=_ctx())
    }

    for name in EXTERNAL_TOOLS:
        refusal = _call(db_session, name, {"id": 1}, scopes=off)
        assert refusal.changed is False
        assert "数据范围「外部简历」已被用户关闭" in refusal.text
        assert "外部简历" in refusal.text


def test_external_scope_mapping_is_not_unscoped():
    for name in EXTERNAL_TOOLS:
        assert data_scope.TOOL_SCOPE[name] == "external_resumes"


# ===== 只读护栏不回归 =====


def test_write_tool_still_rejects_external_resume_ref(db_session: Session):
    """任何写工具指向 ``external:*`` 仍被整篇重写策略拒绝（#3 没有打开写入口）。"""
    refusal = execute_tool(
        db_session,
        "update_resume",
        {"resume_ref": "external:1", "favorite": True},
        ctx=_ctx(writable=True),
    )
    assert refusal.changed is False
    assert "整篇重写" in refusal.text


def test_tools_are_read_only_and_executable_async(db_session: Session):
    row = _resume(db_session, name="A", text="a")
    from app.services.assistant_tools import get_tool

    for name in EXTERNAL_TOOLS:
        tool = get_tool(name)
        assert tool is not None
        assert tool.writes is False
        assert tool.permission is not None

    result = __import__("asyncio").run(
        execute_tool_async(db_session, "get_external_resume", {"id": row.id}, ctx=_ctx())
    )
    assert json.loads(result.text)["found"] is True
