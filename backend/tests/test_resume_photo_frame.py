# SPDX-License-Identifier: Apache-2.0
"""照片边框与位置（R-07 / R-10）。

三个出口各钉一条**可计算**的判据：

1. HTML：只有用户动过这五项之一才写 `.profile-photo` 规则，且默认值就是模板现值；
2. PDF：照片框按 1px 边框画出来（用像素法数边框上的强调色），偏移会真的移动框；
3. Word：`pic:spPr` 里出现 `a:ln`，几何变成 `roundRect`。
"""

from __future__ import annotations

import io
import zipfile

from app.schemas.resume import ResumeContent
from app.services.docx_exporter import build_resume_docx
from app.services.pdf_exporter.fit import build_resume_pdf
from app.services.pdf_exporter.layout import resolve_layout
from app.services.resume.resume_template_format import format_css
from resume_render_fixtures import _png

RED = "#ff0000"


def _content(photo_size: tuple[int, int] = (40, 50)) -> ResumeContent:
    return ResumeContent(
        name="张三",
        job_intent="AI产品经理（Agent方向）",
        summary="负责 Agent 产品规划与体验优化。",
        photo=_png(*photo_size),
    )


def test_html_photo_is_absolute_and_text_column_makes_room():
    """I-31：草稿侧照片脱流。

    判据三条：①有照片时页眉带 `has-photo` 类；②`.profile-photo` 绝对定位（不再参与
    页眉高度）；③`.header.has-photo .header-main` 给照片让位，否则姓名会跑到照片下面。
    没有照片时不加类、也不留空位。
    """
    from app.services.exporter import render_html

    html = render_html(_content(), template="classic")
    # 类加在页眉元素上（样式表里那条 `.header.has-photo` 规则是常量，不能当判据）。
    assert '<div class="header has-photo">' in html
    assert ".header.has-photo .header-main" in html
    assert "position: absolute" in html

    without_photo = _content().model_copy(update={"photo": ""})
    assert '<div class="header has-photo">' not in render_html(without_photo, template="classic")


def test_format_css_writes_nothing_when_untouched():
    """没调过就不写规则：旧简历的 HTML 一个字节都不变。"""
    assert format_css({}) == ""
    assert ".profile-photo" not in format_css({"accent": "#123456"})


def test_format_css_uses_template_defaults_and_offsets():
    css = format_css(
        {
            "photo_border_width": 3,
            "photo_radius": 10,
            "photo_offset_x": 2.5,
            "photo_offset_y": -1,
        }
    )
    assert ".profile-photo { border: 3px solid var(--line); border-radius: 10px;" in css
    assert "transform: translate(2.5mm, -1mm)" in css
    # 0 = 明确不要边框（不是"跟随默认"）。
    assert "border: 0" in format_css({"photo_border_width": 0})
    # 设了颜色就不再回落到 var(--line)。
    assert "border: 2px solid #aabbcc" in format_css(
        {"photo_border_width": 2, "photo_border_color": "#aabbcc"}
    )


def test_layout_defaults_match_template_pixels():
    layout = resolve_layout(template="classic", base_px=16, format_config=None, margin_mm=None)
    assert layout.photo_border_width == 1
    assert layout.photo_border_color == ""
    assert layout.photo_radius == 4
    assert (layout.photo_offset_x, layout.photo_offset_y) == (0, 0)

    custom = resolve_layout(
        template="classic",
        base_px=16,
        format_config={"photo_border_width": 5, "photo_offset_x": 3},
        margin_mm=None,
    )
    assert custom.photo_border_width == 5
    assert custom.photo_offset_x == 3


def _render_pdf(**config) -> bytes:
    pdf = build_resume_pdf(_content(), template="classic", format_config=config)
    return pdf.content


def _page_pixels(data: bytes):
    import pypdfium2 as pdfium

    page = pdfium.PdfDocument(data)[0]
    bitmap = page.render(scale=2)
    return bitmap.to_pil().convert("RGB")


def _red_pixels(image) -> int:
    return sum(
        1
        for pixel in image.getdata()
        if pixel[0] > 200 and pixel[1] < 80 and pixel[2] < 80  # noqa: PLR2004 - 纯红判据
    )


def test_pdf_draws_a_colored_photo_border():
    plain = _red_pixels(_page_pixels(_render_pdf()))
    bordered = _red_pixels(_page_pixels(_render_pdf(photo_border_width=6, photo_border_color=RED)))
    assert bordered > plain + 300, f"边框没有画出来（红像素 {plain} → {bordered}）"


def test_pdf_photo_offset_moves_the_frame():
    """同一份内容，只加横向偏移：整块照片（含边框）应整体左移约 8mm。

    照片默认贴右缘，**向右**再推会被"不出版心"夹回去（这是刻意的：偏移不能把照片推到
    纸外），所以这里验的是向左 8mm。
    """
    from PIL import ImageChops

    base = _page_pixels(_render_pdf(photo_border_width=4, photo_border_color=RED))
    shifted = _page_pixels(
        _render_pdf(photo_border_width=4, photo_border_color=RED, photo_offset_x=-8)
    )

    def left_edge(image):
        width, height = image.size
        for x in range(width):
            for y in range(height):
                pixel = image.getpixel((x, y))
                if pixel[0] > 200 and pixel[1] < 80 and pixel[2] < 80:  # noqa: PLR2004
                    return x
        return None

    before, after = left_edge(base), left_edge(shifted)
    assert before is not None and after is not None
    # scale=2 时 A4 宽 210mm ≈ 1191px → 5.67px/mm，8mm ≈ 45px（允许 ±6px 取整误差）。
    assert 39 <= before - after <= 51, f"偏移没有生效：{before} → {after}"
    assert ImageChops.difference(base, shifted).getbbox() is not None


def _top_edge(image) -> int | None:
    width, height = image.size
    for y in range(height):
        for x in range(width):
            pixel = image.getpixel((x, y))
            if pixel[0] > 200 and pixel[1] < 80 and pixel[2] < 80:  # noqa: PLR2004
                return y
    return None


def test_pdf_photo_offset_up_moves_the_frame():
    """负的纵向偏移也要生效（2026-12-14 用户反馈）。

    旧实现的 ``box_y`` 被夹在页头内沿（``content_top``），而照片默认就贴在那里，
    于是负偏移整段被吃掉：滑块往上一拖，精确预览一动不动，草稿模式却在动。
    """
    base = _page_pixels(_render_pdf(photo_border_width=4, photo_border_color=RED))
    shifted = _page_pixels(
        _render_pdf(photo_border_width=4, photo_border_color=RED, photo_offset_y=-8)
    )

    before, after = _top_edge(base), _top_edge(shifted)
    assert before is not None and after is not None
    # scale=2 时 A4 高 297mm ≈ 1684px → 5.67px/mm，8mm ≈ 45px（允许 ±6px 取整误差）。
    assert 39 <= before - after <= 51, f"向上偏移没有生效：{before} → {after}"


def _span(span: list[int] | None, x: int, y: int) -> list[int]:
    if span is None:
        return [x, y, x, y]
    span[0], span[1] = min(span[0], x), min(span[1], y)
    span[2], span[3] = max(span[2], x), max(span[3], y)
    return span


def _photo_and_border_boxes(image) -> tuple[list[int] | None, list[int] | None]:
    """页头右上角那一片的红框与照片包围盒（正文的蓝色不该混进来）。"""
    width, height = image.size
    red = photo = None
    for index, pixel in enumerate(image.getdata()):
        x, y = index % width, index // width
        if x < width * 0.5 or y > height * 0.25:  # noqa: PLR2004
            continue
        if pixel[0] > 200 and pixel[1] < 80 and pixel[2] < 80:  # noqa: PLR2004
            red = _span(red, x, y)
        elif abs(pixel[0] - 10) < 40 and abs(pixel[1] - 120) < 40 and abs(pixel[2] - 200) < 40:
            photo = _span(photo, x, y)
    return red, photo


def test_pdf_photo_border_hugs_the_photo():
    """边框围着照片本身，而不是 ``contain`` 之前的空框（同一张截图的第二个问题）。

    3:4 的照片放进 classic 的 6.3:8 框，``contain`` 会在左右各留约 0.65mm 空白；
    边框若仍按框画，用户看到的就是一圈不贴边的圆角框。
    """
    from app.services.pdf_exporter.fit import build_resume_pdf

    pdf = build_resume_pdf(
        _content((30, 40)),
        template="classic",
        format_config={"photo_border_width": 4, "photo_border_color": RED},
    )
    red, photo = _photo_and_border_boxes(_page_pixels(pdf.content))
    assert red is not None and photo is not None, f"没有渲染出照片（红 {red}、照片 {photo}）"
    # 照片是 30×40（高宽比 4/3）。框若还是模板的 6.3:8，红框的高宽比只有 1.25——
    # 抗锯齿会让"间隙像素"漂 ±2px，比例判据不受它影响。
    frame_ratio = (red[3] - red[1]) / (red[2] - red[0])
    assert abs(frame_ratio - 4 / 3) <= 0.03, f"边框没有贴住照片：框高宽比 {frame_ratio:.3f}"


def test_pdf_photo_corners_are_rounded():
    """照片自己也要裁圆角：只画圆角边框，四个直角会从圆角外面露出来。

    用户 2026-12-14 的第二张截图就是这四个角（深色西装在圆角外还留着方块）。
    判据：照片包围盒的四个角上不能还是照片色——没裁圆角时它们一定是。
    """
    # 用 200×266 的照片：40×50 的小图换算出的圆角只有 6px，缩进取样点会落在圆角里面。
    from app.services.pdf_exporter.fit import build_resume_pdf

    # 不画边框：4px 红线会盖住 1mm 的圆角，角上取不到纸色。
    pdf = build_resume_pdf(
        _content((200, 266)),
        template="classic",
        format_config={"photo_border_width": 0},
    )
    image = _page_pixels(pdf.content)
    _, photo = _photo_and_border_boxes(image)
    assert photo is not None, "没有渲染出照片"
    x0, y0, x1, y1 = photo
    # 包围盒的四个角就是照片绘制的四个直角：裁过圆角后那里是纸白，没裁时是照片本身。
    for point in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        pixel = image.getpixel(point)
        assert min(pixel[:3]) > 190, f"照片直角露在圆角外：{point} → {pixel}"  # noqa: PLR2004


def test_docx_photo_corners_are_rounded():
    """Word 侧同样把照片裁圆角：图片边框只能作用于图片本身，方图会从圆角处露角。"""
    from PIL import Image as PILImage

    data = build_resume_docx(_content((200, 266)), template="classic", format_config=None).content
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        name = next(n for n in archive.namelist() if n.startswith("word/media/"))
        image = PILImage.open(io.BytesIO(archive.read(name))).convert("RGB")
    for point in ((0, 0), (image.width - 1, 0), (0, image.height - 1)):
        assert min(image.getpixel(point)) > 200, (  # noqa: PLR2004
            f"内嵌照片的直角没有裁掉：{point} → {image.getpixel(point)}"
        )


def test_docx_photo_gets_a_border_and_round_corners():
    data = build_resume_docx(
        _content(), template="classic", format_config={"photo_border_color": RED}
    ).content
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        xml = archive.read("word/document.xml").decode("utf-8")
    assert "<a:ln" in xml
    assert "FF0000" in xml.upper()
    assert 'prst="roundRect"' in xml


def test_docx_default_also_draws_the_template_border():
    """产品口径：默认与模板对齐，所以不设参数时 Word 也要有 1px 边框。"""
    data = build_resume_docx(_content(), template="classic", format_config=None).content
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        xml = archive.read("word/document.xml").decode("utf-8")
    assert "<a:ln" in xml
    assert 'w="9525"' in xml  # 1px = 9525 EMU
