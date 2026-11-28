# SPDX-License-Identifier: Apache-2.0
"""PDF 块级改字（#5）的后端守卫：删旧字、保邻块、页数不变、框外像素零差异。

**为什么要有"框外像素零差异"这一条**：只比文本层证明不了"没压坏别的东西"——表格线、
底纹、图标都在图形层，被挖出白补丁时文本层看起来完全正常。这里用真实渲染器
（pypdfium2，渲染库本身不打桩）出两张位图做差，差异必须落在被编辑的块里。

**反证（手工跑过）**：把 ``external_resume_pdf_erase`` 里"删算子"的分支改成恒不命中，
``test_replace_block_removes_old_text`` 与 ``test_edit_changes_only_the_target_block``
两条精确变红；复原后 sha256 一致、复绿。
"""

from __future__ import annotations

import io

import pypdfium2 as pdfium
import pytest
from app.services.external_resume_pdf import analyse, measure_block, replace_block
from app.services.external_resume_pdf_scan import (
    CODE_NO_TEXT,
    PdfEditError,
    system_font_path,
)
from fpdf import FPDF
from PIL import Image, ImageChops, ImageDraw
from pypdf import PdfReader
from pypdf.generic import ContentStream

# 与覆盖层用同一个字体族名不冲突：各建各的 FPDF 实例。
_FONT = "test-src"

pytestmark = pytest.mark.skipif(
    system_font_path() is None, reason="本机没有可用的中文字体，PDF 改字用例无从构造"
)


def build_pdf(blocks: list[tuple[str, float, float]]) -> bytes:
    """按 ``(文字, 字号, 基线 y)`` 造一份单页 PDF（fpdf2 产物，带内嵌 CMap）。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_font(_FONT, "", str(system_font_path()))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()
    for text, size, baseline in blocks:
        pdf.set_font(_FONT, size=size)
        pdf.text(50, 842 - baseline, text)
    return bytes(pdf.output())


def pages_of(data: bytes):
    return PdfReader(io.BytesIO(data)).pages


def _text_of(data: bytes) -> str:
    return "".join(page.extract_text() for page in pages_of(data))


def _render(data: bytes) -> Image.Image:
    with pdfium.PdfDocument(data) as document:
        page = document[0]
        return page.render(scale=2).to_pil().convert("RGB")


def _block_rect_px(block, page_height: float, scale: float = 2.0, pad: float = 2.0):
    """块在渲染位图里的包围盒（PDF 的 y 向上 → 位图的 y 向下）。"""
    left = (block.x0 - pad) * scale
    right = (block.x1 + pad) * scale
    top = (page_height - block.y1 - pad) * scale
    bottom = (page_height - block.y0 + pad) * scale
    return (left, top, right, bottom)


def _outside_rect(box, size) -> Image.Image:
    """返回"rect 之外"的掩码：把差异限制在被编辑的块里，其余位置必须一像素不差。"""
    mask = Image.new("L", size, 255)
    ImageDraw.Draw(mask).rectangle(tuple(int(value) for value in box), fill=0)
    return mask


def test_replace_block_removes_old_text_and_keeps_the_neighbour():
    """核心不变量：旧字从文本层消失、新字可提取、同页其它块一字不差、页数不变。"""
    data = build_pdf([("旧标题文字", 18, 780), ("正文内容保持不变", 10, 700)])
    document = analyse(data)
    target = next(block for block in document.blocks if "旧标题" in block.text)
    other = next(block for block in document.blocks if "正文内容" in block.text)

    outcome = replace_block(data, target.block_id, "新标题文字")

    page_text = _text_of(outcome.content).replace("\n", "").replace(" ", "")
    assert "新标题文字" in page_text
    assert "旧标题文字" not in page_text, "旧文字还留在文本层：搜索/复制/ATS 都会读到它"
    assert "正文内容保持不变" in page_text
    assert len(pages_of(outcome.content)) == 1
    assert outcome.page == target.page
    assert other.block_id != target.block_id


def test_edit_changes_only_the_target_block():
    """框外像素零差异（真实渲染比对）：表格线/底纹/邻块都不能被碰。"""
    data = build_pdf([("第一块标题", 18, 780), ("第二块正文", 10, 700)])
    document = analyse(data)
    target = next(block for block in document.blocks if "第一块" in block.text)
    page_height = document.page_sizes[0].height

    outcome = replace_block(data, target.block_id, "替换后标题")
    before = _render(data)
    after = _render(outcome.content)
    assert before.size == after.size

    diff = ImageChops.difference(before, after)
    outside = _outside_rect(_block_rect_px(target, page_height), before.size)
    masked = Image.composite(diff, Image.new("RGB", before.size, (0, 0, 0)), outside)
    assert masked.getbbox() is None, "被编辑的块之外出现了像素差异（压坏了别的内容）"


def test_growth_is_reported_and_overflow_flagged():
    """块变高默认不动下方内容，但要如实回报 delta 与"会压到"的判定。"""
    data = build_pdf([("短标题", 18, 780), ("下方正文", 10, 700)])
    document = analyse(data)
    target = next(block for block in document.blocks if "短标题" in block.text)

    # 用很长的文字把这一块撑成多行；块宽只有几十 pt。
    long_text = "这是一个被写得很长的标题用来验证块内回流与溢出提示"
    outcome = replace_block(data, target.block_id, long_text)

    assert outcome.lines_after > outcome.lines_before
    assert outcome.delta_pt > 0
    assert outcome.overflow is True


def test_shift_below_moves_the_following_content_down():
    """用户点「下移」时才动下方内容：下方块的基线真的下移了 delta。"""
    data = build_pdf([("短标题", 18, 780), ("下方正文", 10, 700)])
    document = analyse(data)
    target = next(block for block in document.blocks if "短标题" in block.text)
    below_before = next(block for block in document.blocks if "下方正文" in block.text)

    outcome = replace_block(
        data, target.block_id, "这是一个被写得很长的标题用来验证块内回流与溢出提示", shift_below=30
    )
    assert outcome.shifted is True

    blocks_after = analyse(outcome.content).blocks
    below = next(block for block in blocks_after if "下方正文" in block.text)
    assert below.y1 == pytest.approx(below_before.y1 - 30, abs=1.5), "下移没有作用到下方内容上"


def test_same_text_with_shift_is_allowed():
    """界面上「下移下方内容」= 同文再提交一次 + delta：这一路必须放行。

    用户先改字（块变高压到了下方），再点下移；前端只能把同样的文字再 POST 一次并带上
    ``shift_below``。如果这里也按"文字没变"拒绝，那个按钮就永远点不动。
    """
    data = build_pdf([("短标题", 18, 780), ("下方正文", 10, 700)])
    document = analyse(data)
    target = next(block for block in document.blocks if "短标题" in block.text)
    below_before = next(block for block in document.blocks if "下方正文" in block.text)

    outcome = replace_block(data, target.block_id, target.text, shift_below=20)
    assert outcome.shifted is True

    below_after = next(
        block for block in analyse(outcome.content).blocks if "下方正文" in block.text
    )
    assert below_after.y1 == pytest.approx(below_before.y1 - 20, abs=1.5)


def test_unknown_block_is_rejected_with_a_reason_code():
    data = build_pdf([("第一块标题", 18, 780)])
    with pytest.raises(PdfEditError) as caught:
        replace_block(data, "p1b99", "新标题")
    assert "pdf_block_not_found" in str(caught.value)
    # 展示给用户的必须是调用方给的那句（"已经不存在"），不是 `_MESSAGES` 里的兜底
    # 通用文案：`CODE_BLOCK_NOT_FOUND` 在读侧没有默认句子，不 `message=` 就只剩
    # "这份 PDF 不支持在线编辑"，用户看不出该刷新还是该换文件。
    assert "已经不存在了" in str(caught.value)


def test_identical_text_is_rejected():
    """文字没变就不该写一版：否则历史里会多出一条什么都没改的记录。"""
    data = build_pdf([("第一块标题", 18, 780)])
    document = analyse(data)
    target = next(block for block in document.blocks if "第一块" in block.text)
    with pytest.raises(PdfEditError) as caught:
        replace_block(data, target.block_id, target.text)
    assert "pdf_block_not_editable" in str(caught.value)


def test_pdf_without_text_layer_is_rejected():
    """纯图形页（扫描件 / 转曲）：明确拒绝，不产出压花的 PDF。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_page()
    pdf.set_fill_color(200, 200, 200)
    pdf.rect(50, 50, 400, 600, style="F")
    data = bytes(pdf.output())
    with pytest.raises(PdfEditError) as caught:
        analyse(data)
    assert caught.value.code == CODE_NO_TEXT


def test_shift_keeps_the_header_that_is_drawn_after_the_body():
    """P0 回归（#13）：内容流顺序 ≠ 视觉顺序时，下移不能把上方内容一起拖下来。

    这份 PDF 先画正文（视觉在下）、后画页眉（视觉在上）——2026-11-28 的真实事故就是
    这个形态：旧实现"从第一个低于阈值的算子起全改"把页眉一起下移，行基线被打散、
    块数 30 → 917。断言：页眉 y 一个点都不动，正文整段下移 delta，块数不变。
    """
    data = build_pdf(
        [("正文保持在下方", 10, 300), ("中间的目标标题", 18, 600), ("页眉标题", 18, 780)]
    )
    document = analyse(data)
    header = next(block for block in document.blocks if "页眉" in block.text)
    body = next(block for block in document.blocks if "正文" in block.text)
    target = next(block for block in document.blocks if "目标标题" in block.text)
    blocks_before = len(document.blocks)

    # 对中间块点「下移下方内容」：阈值取它的底边，正文（视觉在下）整段下移；
    # 页眉视觉在上、但在内容流里排在最后——旧实现会把它一起拖下来。
    outcome = replace_block(data, target.block_id, "中间的目标标题", shift_below=30)
    assert outcome.shifted is True

    after = analyse(outcome.content)
    header_after = next(block for block in after.blocks if "页眉" in block.text)
    body_after = next(block for block in after.blocks if "正文" in block.text)
    assert header_after.y1 == pytest.approx(header.y1, abs=0.01), (
        "页眉在内容流里排在正文之后，但它视觉在上方，必须一个点都不动"
    )
    assert body_after.y1 == pytest.approx(body.y1 - 30, abs=1.5)
    assert len(after.blocks) == blocks_before, "下移把块结构打散了"


def _count_op(data: bytes, wanted: bytes) -> int:
    """第 0 页内容流里某算子的条数（用来阻止"逐字形插 Tm"这类结构改动）。"""
    reader = PdfReader(io.BytesIO(data))
    stream = ContentStream(reader.pages[0].get_contents(), reader)
    return sum(1 for _operands, operator in stream.operations if operator == wanted)


def test_shift_keeps_the_text_layer_in_one_piece():
    """P0 回归（#13 续）：下移不能让文本层"一字一行"。

    fpdf 这类生成器把一行字写成"一个字形一条 Tj + 一条 Td"；第一版实现给每个字形
    前后各插一条 Tm，pypdf 的 extract_text 便按"每个字独立成行"输出——真实数据上
    text_chars 从 2729 涨到 8136（与事故同形，还会让历史版本被误标「可能已损坏」）。
    断言：`Tm` 条数不增加（只改坐标、不插算子）且目标行仍是一整行。
    """
    text = "下方这一行文字必须保持在一行里不能被拆开"
    data = build_pdf([("页面上方的标题", 18, 780), (text, 10, 700), ("再下面的一行", 10, 680)])
    document = analyse(data)
    target = next(block for block in document.blocks if "页面上方" in block.text)
    before = _text_of(data)
    tm_before = _count_op(data, b"Tm")

    outcome = replace_block(data, target.block_id, target.text, shift_below=30)

    after = _text_of(outcome.content)
    assert _count_op(outcome.content, b"Tm") <= tm_before, "下移插入了额外的 Tm（文本层会被拆碎）"
    assert len(after) < len(before) * 1.2 + 10, "下移后文本层被拆成了碎行"
    assert text in after, "目标行被拆开或丢了"


def _build_pdf_at(blocks: list[tuple[str, float, float, float]]) -> bytes:
    """按 ``(文字, 字号, 基线 y, x)`` 造一份单页 PDF（用于横向不交叠的用例）。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_font(_FONT, "", str(system_font_path()))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()
    for text, size, baseline, x in blocks:
        pdf.set_font(_FONT, size=size)
        pdf.text(x, 842 - baseline, text)
    return bytes(pdf.output())


def _four_line_title() -> list[tuple[str, float, float]]:
    return [("一二三四五六七八", 12, baseline) for baseline in (780, 766, 752, 738)]


def test_vertical_scale_makes_one_more_line_fit_between_two_blocks():
    """#11：4 行→5 行 时先缩字号找档位，而不是一上来就报溢出。"""
    data = build_pdf([*_four_line_title(), ("下方正文内容", 10, 714)])
    document = analyse(data)
    target = next(block for block in document.blocks if block.text.startswith("一二三四"))
    new_text = "一二三四五六七八" * 4 + "九"

    budget = measure_block(data, target.block_id, new_text)
    assert budget.lines == 5
    assert budget.overflow is False
    assert budget.delta_pt <= budget.available_pt + 0.01
    assert 0.85 <= budget.scale < 1.0, "5 行放得下必须通过缩字号，而不是硬压"

    outcome = replace_block(data, target.block_id, new_text)
    assert outcome.lines_after == 5
    assert outcome.scaled is True
    assert outcome.overflow is False
    assert outcome.scale < 1.0


def test_vertical_scale_falls_back_to_original_when_even_85_percent_does_not_fit():
    """#11：所有档位都放不下时回到 1.0 并如实报溢出，不能拿 0.85 硬缩成又小又溢出。"""
    data = build_pdf([*(("一二三四五六七八", 12, baseline) for baseline in (60, 46, 32, 18))])
    document = analyse(data)
    target = next(block for block in document.blocks if block.text.startswith("一二三四"))
    new_text = "一二三四五六七八" * 5

    budget = measure_block(data, target.block_id, new_text)
    assert budget.overflow is True
    assert budget.scale == 1.0
    assert budget.delta_pt > budget.available_pt

    outcome = replace_block(data, target.block_id, new_text)
    assert outcome.overflow is True
    assert outcome.scaled is False


def test_available_space_ignores_blocks_that_do_not_overlap_horizontally():
    """#11：只有横向交叠的块才算"下方内容"，右边另一栏不能把可用空间压成 0。"""
    data = _build_pdf_at([("短标题", 18, 780, 50), ("右边一栏", 10, 700, 300)])
    document = analyse(data)
    target = next(block for block in document.blocks if "短标题" in block.text)
    long_text = "这是一个被写得很长的标题用来验证块内回流与溢出提示"

    budget = measure_block(data, target.block_id, long_text)
    assert budget.overflow is False
    assert budget.scale == 1.0
    assert budget.available_pt > 300, "右边不交叠的块被误当成下方内容"


def _single_char_pdf(count: int) -> bytes:
    """造一份"每行一个字"的坏版面（文本层被打散的形态）。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_font(_FONT, "", str(system_font_path()))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()
    pdf.set_font(_FONT, size=10)
    for index in range(count):
        pdf.text(50, 30 + index * 6, "字")
    return bytes(pdf.output())


def test_geometry_guard_refuses_a_shift_that_shatters_the_text_layer(monkeypatch):
    """版面守卫（#13）：写入前发现块数暴涨 / 单字行爆炸 → 拒绝，返回固定错误。

    真实位移算法修好之后，正常输入不会再产生这种坏版面；这条守的是**未来**的回归
    （本次 P0 就是"看起来成功、数据已坏"）。这里把验收阶段替换成一份坏版面的扫描结果，
    模拟"改写把文本层打散了"，断言 ``replace_block`` 抛 ``pdf_geometry_damaged`` 且
    没有返回内容可落库。
    """
    from app.services import external_resume_pdf as pdf_module
    from app.services.external_resume_pdf_scan import scan_pdf

    data = build_pdf([("短标题", 18, 780), ("下方正文", 10, 560), ("再下方正文", 10, 520)])
    document = analyse(data)
    target = next(block for block in document.blocks if "短标题" in block.text)
    damaged = scan_pdf(_single_char_pdf(120))

    monkeypatch.setattr(pdf_module, "_verify", lambda *args, **kwargs: damaged)
    with pytest.raises(PdfEditError) as caught:
        replace_block(
            data, target.block_id, "这是一个被写得很长的标题用来验证版面守卫", shift_below=40
        )
    assert caught.value.code == "pdf_geometry_damaged"
    assert "已中止" in str(caught.value)
