# SPDX-License-Identifier: Apache-2.0
"""助手产出可下载文件（Q-30）：导出简历 / 写文本文件的 action 契约。

两个动作都是工具专属（没有等价 HTTP 路由）：产物经既有 ``user_files`` 落盘到资料箱，
属于本地可撤销写入。业务收口在 ``app.services.assistant_files``，本模块只声明参数、
权限、预览与服务入口。

服务与 assistant_tools 侧类型一律延迟导入（函数体内 / TYPE_CHECKING），避免
``assistant_tools`` 包初始化期间反向 import 本模块形成循环。
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from pydantic import BaseModel, ConfigDict, Field

from ..spec import ActionOutcome, ActionSpec, permission_enum

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from ...assistant_tools.authorization import WritePreview


class ExportResumeInput(BaseModel):
    """export_resume 两侧共用入参：简历 id + 导出格式。"""

    model_config = ConfigDict(extra="forbid")

    resume_id: int = Field(description="简历 id（用 list_resumes 查）")
    format: str = Field(description="html/pdf/docx/md/txt/json")


class WriteTextFileInput(BaseModel):
    """write_text_file 两侧共用入参：文件名 + 正文 + 文本格式。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(description="文件名（可不带扩展名）")
    content: str = Field(description="正文")
    format: str = Field(description="md/csv/txt/json")


class WriteDocumentPdfInput(BaseModel):
    """write_document_pdf 两侧共用入参：Markdown 正文 + 可选文件名/标题。

    收 Markdown 而不是嵌套 JSON 块：模型写 Markdown 的出错率明显更低，schema 也小一个
    数量级（``test_assistant_prompt_budget`` 量的是每轮固定成本）。受控约束在服务侧——
    ``doc_render`` 只渲染六种块，认不出的内容退化成段落。
    """

    model_config = ConfigDict(extra="forbid")

    markdown: str = Field(description="正文（Markdown）")
    name: str = Field(default="")
    title: str = Field(default="")


def _preview_text(value: object) -> str | None:
    if value is None:
        return None
    text = str(value)
    return text if len(text) <= 200 else text[:200] + "…"


def _run_export_resume(db: Session, payload: ExportResumeInput) -> ActionOutcome:
    from ...assistant_files import export_resume_file

    result = export_resume_file(db, payload.resume_id, payload.format)
    return ActionOutcome(
        summary=f"已把简历导出为 {result['format']} 并存入资料箱",
        text=(
            f"已存到资料箱：{result['filename']}（{result['format']}，{result['size']} 字节）。"
            f"下载链接：{result['raw_url']}"
        ),
        link="/materials",
        changed=True,
        data=result,
    )


def _run_write_text_file(db: Session, payload: WriteTextFileInput) -> ActionOutcome:
    from ...assistant_files import write_text_file

    result = write_text_file(db, payload.name, payload.content, payload.format)
    return ActionOutcome(
        summary=f"已把文本文件 {result['filename']} 存入资料箱",
        text=(
            f"已存到资料箱：{result['filename']}（{result['format']}，{result['size']} 字节）。"
            f"下载链接：{result['raw_url']}"
        ),
        link="/materials",
        changed=True,
        data=result,
    )


def _preview_export_resume(db: Session, payload: ExportResumeInput) -> WritePreview:
    from ....models.resume import ResumeRecord
    from ... import trash
    from ...assistant_tools.authorization import FieldChange, WritePreview

    record = trash.get_live(db, ResumeRecord, payload.resume_id)
    title = getattr(record, "title", None) or str(payload.resume_id)
    changes = [
        FieldChange(field="导出格式", before=None, after=_preview_text(payload.format)),
        FieldChange(field="文件名", before=None, after=_preview_text(f"简历「{title}」导出文件")),
    ]
    return WritePreview(
        target=f"简历「{title}」的导出文件",
        scope="导出 1 份到资料箱（本地副本，可在资料箱删除）",
        changes=changes,
    )


def _preview_write_text_file(db: Session, payload: WriteTextFileInput) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview

    changes = [
        FieldChange(field="文件名", before=None, after=_preview_text(payload.name)),
        FieldChange(field="格式", before=None, after=_preview_text(payload.format)),
        FieldChange(field="内容长度", before=None, after=f"{len(str(payload.content or ''))} 字符"),
    ]
    return WritePreview(
        target="资料箱新文本文件",
        scope="新增 1 份本地文件（可在资料箱删除）",
        changes=changes,
    )


def _run_write_document_pdf(db: Session, payload: WriteDocumentPdfInput) -> ActionOutcome:
    from ...assistant_files import write_document_pdf

    result = write_document_pdf(db, payload.name, payload.title, payload.markdown)
    return ActionOutcome(
        summary=f"已把文档 {result['filename']} 生成为 PDF 并存入资料箱",
        text=(
            f"已存到资料箱：{result['filename']}（pdf，{result['size']} 字节）。"
            f"下载链接：{result['raw_url']}"
        ),
        link="/materials",
        changed=True,
        data=result,
    )


def _preview_write_document_pdf(db: Session, payload: WriteDocumentPdfInput) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview

    changes = [
        FieldChange(field="文件名", before=None, after=_preview_text(payload.name or "（取标题）")),
        FieldChange(field="标题", before=None, after=_preview_text(payload.title)),
        FieldChange(field="正文长度", before=None, after=f"{len(payload.markdown)} 字符"),
    ]
    return WritePreview(
        target="资料箱新 PDF 文件",
        scope="新增 1 份本地文件（可在资料箱删除）",
        changes=changes,
    )


def assistant_file_actions() -> dict[str, ActionSpec]:
    """构建（不注册）助手文件动作，返回 name -> ActionSpec（幂等、可重入）。"""
    Permission = permission_enum()
    export_resume = ActionSpec(
        name="export_resume",
        description=(
            "把一份简历按指定格式导出成文件存入资料箱，可下载。用户明确要求导出或下载简历文件时用。"
        ),
        input_model=ExportResumeInput,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_export_resume,
        preview=_preview_export_resume,
        service_entry="assistant_files.export_resume_file",
        service_reason="",
        tool_fields=("resume_id", "format"),
    )
    write_text_file = ActionSpec(
        name="write_text_file",
        description=(
            "把一段文本写成 md/csv/txt/json 文件存入资料箱，可下载。"
            "只在用户明确要求保存文件时调用。"
        ),
        input_model=WriteTextFileInput,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_write_text_file,
        preview=_preview_write_text_file,
        service_entry="assistant_files.write_text_file",
        service_reason="",
        tool_fields=("name", "content", "format"),
    )
    write_document_pdf = ActionSpec(
        name="write_document_pdf",
        description=(
            "把 Markdown 文档排成 PDF 存入资料箱，可下载。"
            "用户要 PDF 报告/清单/复盘/说明文档时用；只支持标题、段落、列表、表格、代码、引用。"
        ),
        input_model=WriteDocumentPdfInput,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_write_document_pdf,
        preview=_preview_write_document_pdf,
        service_entry="assistant_files.write_document_pdf",
        service_reason="",
        tool_fields=("markdown", "name", "title"),
    )
    return {spec.name: spec for spec in (export_resume, write_text_file, write_document_pdf)}


def actions() -> dict[str, ActionSpec]:
    """domains 包的统一构建器入口（actions.catalog 自动发现用）。"""
    return assistant_file_actions()


__all__ = ["actions", "assistant_file_actions"]
