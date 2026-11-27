# SPDX-License-Identifier: Apache-2.0
"""#13 的读侧体检：L1 版本列表标「可能已损坏」、L2 块清单带 ``health``。

背景：2026-11-28 的 P0 里，用户看到的是「请求超时」，数据其实已经被写坏（文本层被拆成
单字行、块数 30 → 917）。写入侧的算法与版面守卫在 ``test_external_resume_pdf_edit``，
这里只钉**读侧能不能自己发现坏版本**。

反证（手工跑过）：把 ``versions.suspicious_ids`` 改成恒返回空集 → L1 用例精确变红；
把 ``_pdf_document`` 的 ``health.ok`` 改成恒 True → L2 用例精确变红。复原后 sha256 一致。
"""

from __future__ import annotations

import pytest
from app.services.external_resume_pdf_scan import system_font_path
from fpdf import FPDF

_FONT = "test-health"

pytestmark = pytest.mark.skipif(
    system_font_path() is None, reason="本机没有可用的中文字体，PDF 相关用例无从构造"
)


def build_pdf(blocks: list[tuple[str, float, float, float]]) -> bytes:
    """``(文字, 字号, 基线 y, x)`` 造一份单页 PDF。"""
    pdf = FPDF(unit="pt", format=(595, 842))
    pdf.add_font(_FONT, "", str(system_font_path()))
    pdf.set_auto_page_break(auto=False)
    pdf.add_page()
    for text, size, baseline, x in blocks:
        pdf.set_font(_FONT, size=size)
        pdf.text(x, 842 - baseline, text)
    return bytes(pdf.output())


def shattered_pdf() -> bytes:
    """单字散落的坏版面：每行一个字、左缩进不齐 → 块数暴涨、单字块占比接近 100%。"""
    return build_pdf([("字", 10, 40 + index * 12, 50 + (index % 5) * 40) for index in range(60)])


def upload(client, name: str, content: bytes, mime: str = "application/pdf") -> dict:
    response = client.post("/api/external-resumes", files={"file": (name, content, mime)})
    assert response.status_code == 201, response.text
    return response.json()


def test_blocks_health_flags_a_shattered_text_layer(client):
    """L2：单字块占比 >50% → ``health.ok=false``；正常简历 → true。"""
    normal = upload(
        client,
        "正常.pdf",
        build_pdf([("正常标题", 18, 780, 50), ("正文内容保持不变", 10, 700, 50)]),
    )
    blocks = client.get(f"/api/external-resumes/{normal['id']}/blocks").json()
    assert blocks["health"]["ok"] is True
    assert blocks["health"]["block_count"] >= 2
    assert blocks["health"]["single_char_ratio"] <= 0.1

    broken = upload(client, "坏版面.pdf", shattered_pdf())
    blocks = client.get(f"/api/external-resumes/{broken['id']}/blocks").json()
    assert blocks["health"]["ok"] is False, "单字块占比接近 100% 的版面必须被标出来"
    assert blocks["health"]["single_char_ratio"] > 0.5
    assert blocks["health"]["block_count"] > 40


def test_blocks_health_is_none_for_text_documents(client):
    """DOCX / TXT 不解析版面，health 为 None（不能假装体检过）。"""
    import io

    from docx import Document

    document = Document()
    document.add_paragraph("一段正常的正文")
    buffer = io.BytesIO()
    document.save(buffer)
    row = upload(
        client,
        "简历.docx",
        buffer.getvalue(),
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )
    blocks = client.get(f"/api/external-resumes/{row['id']}/blocks").json()
    assert blocks["health"] is None


def test_revision_list_marks_a_suspicious_edit(client):
    """L1：相邻两版都是 edit、字数涨过 1.5 倍 → 后一版带 ``suspicious``。

    这造的是事故版本的同形数据（正常一版 → 大幅增字的一版），只读已存字段。
    """
    row = upload(client, "版本体检.pdf", build_pdf([("短标题", 18, 780, 50)]))
    resume_id = row["id"]
    blocks = client.get(f"/api/external-resumes/{resume_id}/blocks").json()
    block_id = blocks["blocks"][0]["block_id"]

    first = "第一次改字" + "补" * 60
    second = "第二次改字" + "补" * 200
    client.post(
        f"/api/external-resumes/{resume_id}/edit", json={"block_id": block_id, "text": first}
    )
    client.post(
        f"/api/external-resumes/{resume_id}/edit", json={"block_id": block_id, "text": second}
    )

    revisions = client.get(f"/api/external-resumes/{resume_id}/revisions").json()["items"]
    assert revisions[0]["source"] == "edit"
    assert revisions[0]["suspicious"] is True, "字数暴涨的那一版必须标「可能已损坏」"
    assert all(item["suspicious"] is False for item in revisions[1:])
