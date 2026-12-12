# SPDX-License-Identifier: Apache-2.0
"""助手产出可下载文件（Q-30）工具声明：导出简历 / 写文本文件 / 受控文档出 PDF。

声明体由 ActionSpec 生成（as_tool），本模块只保留在 DATA_TOOLS 里的顺序位置。
"""

from __future__ import annotations

from ..actions.domains.assistant_files import assistant_file_actions
from ..actions.tool_adapter import as_tool
from ._types import Tool

ASSISTANT_FILE_TOOLS: tuple[Tool, ...] = (
    as_tool(assistant_file_actions()["export_resume"]),
    as_tool(assistant_file_actions()["write_text_file"]),
    as_tool(assistant_file_actions()["write_document_pdf"]),
)
