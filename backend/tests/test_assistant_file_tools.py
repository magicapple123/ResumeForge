# SPDX-License-Identifier: Apache-2.0
"""Q-30 助手产出可下载文件：``export_resume`` / ``write_text_file`` 工具守卫。

覆盖：
1. 六种简历格式（html/pdf/docx/md/txt/json）产物落资料箱、``/raw`` 可取、
   落盘字节与服务侧产物哈希一致；确定性格式（md/txt/json）与既有导出管线直出逐字节相等；
   ``exe`` 等越界格式 400。
2. 工具直接复用导出管线（spy 捕获入参与产物字节），不在助手侧另写渲染器。
3. 四种文本格式（md/csv/txt/json）落盘、越界格式拒绝、文件名路径穿越清洗。
4. 两个工具在 ``TOOL_SCOPE`` 登记且注册表可见。

注：PDF 字体子集度量、HTML CSP nonce、DOCX 压缩时间戳在两次渲染间本就不稳定
（既有管线亦然），因此不做跨渲染字节比对；这类格式的"产物与按钮一致"由 spy
用例钉住——工具落盘的就是管线返回的 artifact.content。
"""

from __future__ import annotations

import hashlib

import pytest
from app.models.resume import ResumeRecord
from app.models.user_file import UserFile
from app.services import assistant_files
from app.services.actions.spec import ActionError
from app.services.assistant_tools import get_tool
from app.services.assistant_tools.data_scope import TOOL_SCOPE
from app.services.export_artifacts import ExportArtifact, ExportDelivery
from app.services.export_pipeline import ExportRequest, build_export_delivery
from app.services.resume import document_io
from app.services.user_files import user_files_dir

EXPORT_FORMATS = ("html", "pdf", "docx", "md", "txt", "json")
TEXT_FORMATS = ("md", "csv", "txt", "json")
#: 两次渲染之间字节确定的格式（纯内置文本渲染，无子集/nonce/压缩时间戳）。
_DETERMINISTIC_FORMATS = ("md", "txt", "json")


def _seed_resume(db_session) -> ResumeRecord:
    record = ResumeRecord(
        title="测试简历",
        content={
            "name": "张三",
            "summary": "3 年后端经验，做过高并发订单系统",
            "experience": [
                {
                    "company": "示例公司",
                    "role": "后端工程师",
                    "description": ["实现检索接口", "优化慢查询"],
                }
            ],
        },
    )
    db_session.add(record)
    db_session.commit()
    return record


def _disk_bytes(db_session, file_id: int) -> bytes:
    row = db_session.get(UserFile, file_id)
    assert row is not None, f"资料箱里没有文件 {file_id}"
    directory = user_files_dir(db_session.get_bind()).resolve()
    path = (directory / row.disk_name).resolve()
    assert path.parent == directory
    return path.read_bytes()


def _direct_delivery(db_session, record: ResumeRecord, fmt: str) -> ExportDelivery:
    document, _ = document_io.document_for_record(db_session, record)
    context = assistant_files._export_context(db_session, record)
    return build_export_delivery(
        ExportRequest(format=fmt),
        document,
        context,
        source_resume_id=record.id,
    )


@pytest.mark.parametrize("fmt", EXPORT_FORMATS)
def test_export_resume_saves_to_box(db_session, fmt: str):
    record = _seed_resume(db_session)

    result = assistant_files.export_resume_file(db_session, record.id, fmt)

    assert result["format"] == fmt
    assert result["file_id"] > 0
    assert result["raw_url"] == f"/api/user-files/{result['file_id']}/raw"
    assert result["size"] > 0
    disk = _disk_bytes(db_session, result["file_id"])
    assert hashlib.sha256(disk).hexdigest() == result["sha256"]

    row = db_session.get(UserFile, result["file_id"])
    assert row.source_type == assistant_files.SOURCE_TYPE
    assert row.source_ref == f"resume:{record.id}"

    if fmt in _DETERMINISTIC_FORMATS:
        delivery = _direct_delivery(db_session, record, fmt)
        assert delivery.artifact.content == disk
        assert delivery.content_sha256 == result["sha256"]


def test_export_resume_delegates_to_pipeline(db_session, monkeypatch):
    """工具落盘的就是管线 artifact.content，且入参来自该简历记录。"""
    record = _seed_resume(db_session)
    captured: dict = {}

    def spy(request, document, context, source_resume_id=None):
        captured["request"] = request
        captured["document"] = document
        captured["context"] = context
        captured["source_resume_id"] = source_resume_id
        payload = b"SENTINEL-PIPELINE-ARTIFACT"
        return ExportDelivery(
            artifact=ExportArtifact(
                content=payload,
                filename="sentinel.pdf",
                media_type="application/pdf",
            ),
            content_sha256=hashlib.sha256(payload).hexdigest(),
            source_resume_id=record.id,
        )

    monkeypatch.setattr(assistant_files, "build_export_delivery", spy)

    result = assistant_files.export_resume_file(db_session, record.id, "pdf")
    assert captured["source_resume_id"] == record.id
    assert captured["request"].format == "pdf"
    assert isinstance(captured["document"], dict) and captured["document"]
    assert _disk_bytes(db_session, result["file_id"]) == b"SENTINEL-PIPELINE-ARTIFACT"
    assert result["sha256"] == hashlib.sha256(b"SENTINEL-PIPELINE-ARTIFACT").hexdigest()


def test_export_resume_rejects_unknown_format(db_session):
    record = _seed_resume(db_session)
    with pytest.raises(ActionError) as exc:
        assistant_files.export_resume_file(db_session, record.id, "exe")
    assert exc.value.code == "invalid_request"
    assert exc.value.http_status == 400


def test_export_resume_missing_resume_raises_not_found(db_session):
    with pytest.raises(ActionError) as exc:
        assistant_files.export_resume_file(db_session, 999_999, "pdf")
    assert exc.value.code == "not_found"


@pytest.mark.parametrize("fmt", TEXT_FORMATS)
def test_write_text_file_saves_four_formats(db_session, fmt: str):
    content = f"# 标题\n这是 {fmt} 内容，用于验证助手写文件到资料箱。\n"
    result = assistant_files.write_text_file(db_session, f"笔记.{fmt}", content, fmt)

    assert result["format"] == fmt
    assert result["raw_url"] == f"/api/user-files/{result['file_id']}/raw"
    disk = _disk_bytes(db_session, result["file_id"])
    assert disk == content.encode("utf-8")
    assert hashlib.sha256(disk).hexdigest() == result["sha256"]
    row = db_session.get(UserFile, result["file_id"])
    assert row.source_type == assistant_files.SOURCE_TYPE


def test_write_text_file_rejects_unknown_format(db_session):
    with pytest.raises(ActionError) as exc:
        assistant_files.write_text_file(db_session, "x.txt", "内容", "exe")
    assert exc.value.code == "invalid_request"
    assert exc.value.http_status == 400


def test_write_text_file_rejects_empty_content(db_session):
    with pytest.raises(ActionError) as exc:
        assistant_files.write_text_file(db_session, "x.txt", "   ", "txt")
    assert exc.value.code == "invalid_input"


def test_write_text_file_sanitizes_path_traversal(db_session):
    result = assistant_files.write_text_file(
        db_session, "../../evil/../../secret.txt", "穿越测试内容", "txt"
    )
    filename = result["filename"]
    assert "/" not in filename and "\\" not in filename
    assert not filename.startswith("..")
    assert filename.endswith(".txt")
    disk = _disk_bytes(db_session, result["file_id"])
    assert disk == "穿越测试内容".encode()


#: Q-30 二期：一份覆盖六种受控块的 Markdown（中文长文 + 表格 + 代码 + 引用）。
_DOC_MARKDOWN = """\
## 一、岗位匹配

这个岗位要求高并发经验，与我的订单系统经历吻合。

- 订单系统 QPS 2k
- 慢查询从 800ms 降到 60ms

1. 先补检索经验
2. 再补稳定性案例

| 维度 | 现况 | 目标 |
| --- | --- | --- |
| 并发 | 2k QPS | 10k QPS |

> 面试官关注点：量级与故障复盘

```python
print("hello")
```
"""


def test_write_document_pdf_saves_real_pdf(db_session):
    result = assistant_files.write_document_pdf(db_session, "复盘报告", "复盘", _DOC_MARKDOWN)

    assert result["format"] == "pdf"
    assert result["filename"].endswith(".pdf")
    assert result["mime"] == "application/pdf"
    disk = _disk_bytes(db_session, result["file_id"])
    assert disk.startswith(b"%PDF-")
    assert result["size"] == len(disk)
    assert hashlib.sha256(disk).hexdigest() == result["sha256"]
    # 引擎标识必须写进产物元数据（与简历导出口径一致，便于排查"这份是谁排的版"）。
    assert b"fpdf2" in disk

    row = db_session.get(UserFile, result["file_id"])
    assert row.source_type == assistant_files.SOURCE_TYPE
    assert row.source_ref == f"doc:{result['filename']}"


def test_write_document_pdf_needs_content(db_session):
    with pytest.raises(ActionError) as excinfo:
        assistant_files.write_document_pdf(db_session, "空文档", "", "   \n\n")

    assert excinfo.value.code == "invalid_input"


def test_write_document_pdf_rejects_broken_table(db_session):
    broken = "| 维度 | 现况 |\n| --- | --- |\n| 只有两格 |\n"

    with pytest.raises(ActionError) as excinfo:
        assistant_files.write_document_pdf(db_session, "坏表格", "", broken)

    assert excinfo.value.code == "invalid_input"


def test_assistant_file_tools_registered_and_scoped():
    for tool_name, scope in (
        ("export_resume", "resumes"),
        ("write_text_file", "materials"),
        ("write_document_pdf", "materials"),
    ):
        assert get_tool(tool_name) is not None, f"工具 {tool_name} 未注册"
        assert TOOL_SCOPE[tool_name] == scope
    from app.services.assistant_tools._types import ToolPermission

    assert get_tool("export_resume").permission is ToolPermission.REVERSIBLE_WRITE
    assert get_tool("write_text_file").permission is ToolPermission.REVERSIBLE_WRITE
    assert get_tool("write_document_pdf").permission is ToolPermission.REVERSIBLE_WRITE
