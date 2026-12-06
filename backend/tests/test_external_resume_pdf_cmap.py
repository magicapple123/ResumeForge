# SPDX-License-Identifier: Apache-2.0
"""fpdf2 + OTF/CFF 导出件（内嵌 CMap）：零归一化下读得出字，且几何不越界。

这类文件的 ``/Encoding`` 是**内嵌 CMap 流**（``CMapName=Adobe-Identity-UCS``），且
``code → CID`` 不是恒等映射——**本应用自己导出的 PDF 就是这一类**。它同时是两条历史
缺陷的现场：

* 旧读引擎只按 CMap **名字**查预定义表，查不到就退回空 CMap → 整份零个
  字形 → 被误判成扫描件；
* 旧实现把 ``/Encoding`` 改写成 ``/Identity-H`` 让它能读，
  但 ``/W`` 的键是 CID，映射被抹平后比例宽度字（ASCII）全部按 1 em 推进，行内 x 逐字
  累积漂移——自导出件上块宽能超过页宽（实测 913pt vs 页宽 595pt）。

逐字几何改由 PDFium 提供、归一化整条路径删除之后，守四件事：

1. **零归一化读得出字**：原始字节直接 ``scan_pdf`` 就能切出块（不需要任何预处理）；
2. **改完仍能读**：新文字可提取、旧文字消失（"改了真生效"的证据）；
3. **上传链读得到正文**：``prepare_upload`` 对这类文件不返回空正文；
4. **几何不越界**：每个块的 ``x1`` 都在页宽以内——这是上面那条宽度 bug 的可执行判据，
   留空归一化会让它精确变红。
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

import pytest
from app.services.external_resume_pdf import replace_block
from app.services.external_resume_pdf_document import analyse, blocks_of
from app.services.external_resume_pdf_scan import scan_pdf, system_font_path
from app.services.external_resumes import prepare_upload
from fpdf import FPDF
from pypdf import PdfReader

# 导出链内置的思源黑体（OTF/CFF）：正是会产出内嵌 CMap 的那种字体。
OTF_FONT = Path(__file__).resolve().parents[1] / "data" / "fonts" / "SourceHanSansSC-Regular.otf"
# 刻意中英混排：纯汉字按 1 em 推进恰好正确，只有比例宽度的 ASCII 才会暴露宽度错位，
# 所以这一句既能验证"读得出字"，也能验证"几何不再越界"。
_BODY = "ResumeForge 简历正文 AI Product Manager Backend Engineer 2026 覆盖改字"
_MARKER = "简历正文"

pytestmark = pytest.mark.skipif(
    not OTF_FONT.is_file() or system_font_path() is None,
    reason="缺少思源黑体 OTF 或系统中文字体，内嵌 CMap 用例无从构造",
)


def build_otf_pdf(text: str) -> bytes:
    """用导出链同款字体造一份"内嵌 CMap"的 PDF（页面 595×842，与真实导出件同宽）。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_font("source-han", "", str(OTF_FONT))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()
    pdf.set_font("source-han", size=14)
    pdf.text(50, 700, text)
    return bytes(pdf.output())


def test_raw_bytes_are_readable_without_any_normalization():
    """① 零归一化：原始字节直接读，就能拿到字形与块（不需要改 /Encoding）。"""
    scan = scan_pdf(build_otf_pdf(_BODY))

    assert scan.page_count == 1
    # 空白字按设计丢弃（否则 "\r\n" 会被当成字形，行与块直接崩），所以比的是非空白字符数。
    visible = [ch for ch in _BODY if not ch.isspace()]
    assert scan.glyph_count == len(visible), "内嵌 CMap 的导出件必须逐字都读得到"
    blocks = blocks_of(scan)
    assert blocks, "读得到字形却切不出块：切块层与读侧的口径对不上"
    joined = "".join(block.text for block in blocks)
    assert _MARKER in joined
    assert "ResumeForge" in joined


def test_replaced_text_is_extractable_and_old_text_is_gone():
    """② 改完之后：新文字可提取、旧文字读不到。"""
    raw = build_otf_pdf(_BODY)
    document = analyse(raw)
    target = next(block for block in document.blocks if _MARKER in block.text)

    new_text = "改过的标题：ResumeForge 2026"
    outcome = replace_block(raw, target.block_id, new_text)

    reader = PdfReader(BytesIO(outcome.content))
    extracted = "".join(page.extract_text() or "" for page in reader.pages)
    assert new_text in extracted
    assert _BODY not in extracted, "旧文字仍能被提取：说明删算子那一步没生效"


def test_upload_extraction_reads_the_body():
    """③ 上传链：这类文件不能被当成扫描件（正文必须非空，且是真的正文）。"""
    prepared = prepare_upload("exported.pdf", build_otf_pdf(_BODY))

    assert prepared.text.strip(), "上传提取到的正文不能是空的"
    assert _MARKER in prepared.text, "正文里应有实际内容，而不是只有空白/占位字符"


def test_upload_text_carries_no_nul_separators():
    """⑤ 正文里不许有 NUL 分隔符——``clean_pdf_text`` 的可执行判据。

    pypdf 读这类内嵌 CMap 的 PDF 会在**每个字前多吐一个 NUL**（``"\\x00思\\x00源"``）。
    那串东西**非空**，所以上面 ③ 的"正文非空"断言照样通过；只有本用例会红。
    把 ``document_text_parse.clean_pdf_text`` 里的 ``replace`` 去掉即可验证它精确变红。
    """
    prepared = prepare_upload("exported.pdf", build_otf_pdf(_BODY))

    assert "\x00" not in prepared.text, (
        "正文里出现了 NUL 分隔符：pypdf 取字的产物漏出了，"
        "请检查 document_text_parse.clean_pdf_text 是否还在所有出口生效"
    )
    assert _MARKER in prepared.text


def test_blocks_never_exceed_the_page_width():
    """④ 块宽不越界：这条是"ASCII 按 1 em 推进"那个宽度 bug 的可执行判据。

    恢复那步 ``/Encoding`` 改写时同一份文件会读到 913pt 的块宽（页宽只有 595pt），
    下面这道断言会精确变红——所以它同时是回归守卫与修复证据。
    """
    document = analyse(build_otf_pdf(_BODY))

    assert document.blocks, "没有切出任何块，后面两条断言会空转"
    for block in document.blocks:
        page_width = document.page_sizes[block.page - 1].width
        assert block.x0 >= 0.0, f"块 {block.block_id} 的左边界跑到页外：x0={block.x0}"
        assert block.x1 <= page_width, (
            f"块 {block.block_id} 的右边界越出页宽：x1={block.x1} > {page_width}"
        )
