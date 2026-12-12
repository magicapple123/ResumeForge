# SPDX-License-Identifier: Apache-2.0
"""助手文件卡的白名单投影（Q-30 第 6 项）。

只允许约定的六个字段进消息 context：id / 文件名 / 格式 / mime / 大小 / raw 链接。
sha256 与内部路径一律不出去；非文件动作即使返回体里恰好有 filename 也不投影。
"""

from app.services.actions.tool_adapter import _file_projection


def test_projects_assistant_file_fields() -> None:
    projected = _file_projection(
        "export_resume",
        {
            "file_id": 7,
            "filename": "简历-后端.pdf",
            "format": "pdf",
            "mime": "application/pdf",
            "size": 12345,
            "sha256": "deadbeef",
            "raw_url": "/api/user-files/7/raw",
        },
    )
    assert projected == {
        "id": 7,
        "filename": "简历-后端.pdf",
        "format": "pdf",
        "mime": "application/pdf",
        "size": 12345,
        "raw_url": "/api/user-files/7/raw",
    }
    assert "sha256" not in projected


def test_ignores_non_file_actions() -> None:
    assert _file_projection("list_jobs", {"filename": "x", "id": 1}) is None


def test_requires_id_and_filename() -> None:
    assert _file_projection("write_text_file", {"filename": "a.md"}) is None
    assert _file_projection("write_text_file", {"file_id": 3}) is None
