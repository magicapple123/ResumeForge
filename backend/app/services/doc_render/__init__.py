# SPDX-License-Identifier: Apache-2.0
"""受控文档渲染（Q-30 二期）：Markdown/受控模型 → PDF，复用 pdf_exporter 的排版原语。"""

from .markdown import MAX_HEADING_LEVEL, MarkdownDocError, document_from_markdown
from .model import (
    ControlledDocument,
    DocCodeBlock,
    DocHeading,
    DocList,
    DocParagraph,
    DocQuote,
    DocTable,
)
from .render import PDF_ENGINE_NAME, render_controlled_document

__all__ = [
    "MAX_HEADING_LEVEL",
    "MarkdownDocError",
    "ControlledDocument",
    "DocCodeBlock",
    "DocHeading",
    "DocList",
    "DocParagraph",
    "DocQuote",
    "DocTable",
    "PDF_ENGINE_NAME",
    "document_from_markdown",
    "render_controlled_document",
]
