# SPDX-License-Identifier: Apache-2.0
"""Q3 外部简历质量检测：纯文本伪文档 + ATS 子集（只做 format / keyword）。

这一组钉的是**边界**，而不是措辞：
- 无 JD 时 ``score=None``、``subscores`` 里没有 keyword（不能用 0 分冒充"未检测"）；
- 结果里**永远没有 position 分项**（纯文本没有可证明的信息位置/日期区间）；
- 空正文 422、回收站里的 404；
- 伪文档把每个非空行变成一个 text item，联系方式进页眉。
"""

from __future__ import annotations

from app.schemas.ats import ATS_DISCLAIMER
from app.services.external_resume_quality import (
    ATS_NO_TEXT_MESSAGE,
    check_external_resume_ats,
    external_text_document,
)


def _upload(client, text: str) -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", text.encode(), "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _scan_png(client) -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": ("scan.png", b"\x89PNG\r\n\x1a\n" + b"0" * 16, "image/png")},
    )
    assert response.status_code == 201, response.text
    return response.json()


# ===== 伪文档 =====


def test_pseudo_document_maps_each_non_empty_line_and_contacts():
    text = "张三\n\n电话 13800138000  邮箱 zhangsan@example.com\nPython 后端开发"
    document = external_text_document(text)

    assert document["version"] == 2
    section = document["sections"][0]
    assert section["kind"] == "text"
    items = section["entries"][0]["items"]
    # 空行不进 items：每行一条纯文本，ATS 的"行"才是用户能对上的位置。
    assert [item["text"] for item in items] == [
        "张三",
        "电话 13800138000  邮箱 zhangsan@example.com",
        "Python 后端开发",
    ]
    header_keys = [item["key"] for item in document["header"]["items"]]
    assert header_keys == ["phone", "email"]


def test_pseudo_document_keeps_header_empty_when_no_contact():
    document = external_text_document("只有正文，没有联系方式")
    assert document["header"]["items"] == []


# ===== ATS 子集 =====


def test_ats_without_jd_has_no_keyword_subscore_and_no_score():
    result = check_external_resume_ats(
        "张三\n13800138000\n负责 Python 后端接口开发，QPS 提升 30%\n熟悉 FastAPI",
        jd_text="",
    )

    assert result.score is None
    assert "keyword" not in result.subscores
    assert result.subscores["format"] >= 0
    assert set(result.summary) <= {"format", "keyword"}
    assert all(issue.category in {"format", "keyword"} for issue in result.issues)
    assert result.disclaimer == ATS_DISCLAIMER
    # 没有 JD 就没有分母：不能说"覆盖 0%"。
    assert result.coverage_ratio is None


def test_ats_with_jd_reports_keyword_coverage_and_weighted_score():
    result = check_external_resume_ats(
        "张三\n13800138000\n负责 Python 后端接口开发，QPS 提升 30%\n熟悉 FastAPI",
        jd_text="熟悉 Python，有后端接口开发经验，了解 FastAPI",
    )

    assert result.coverage_ratio is not None
    assert "keyword" in result.subscores
    assert result.score is not None
    assert 0 <= result.score <= 100
    # 两个分项等权 50/50：分数必须能由分项复算出来（不是另一个魔法数字）。
    expected = round(0.5 * result.subscores["format"] + 0.5 * result.subscores["keyword"])
    assert result.score == max(0, min(100, expected))
    assert any("python" in word.lower() for word in result.matched_keywords)


def test_ats_never_reports_position_even_with_dates():
    result = check_external_resume_ats(
        "张三\n2019.03 - 2022.06 甲公司 后端工程师\n2022.07 - 至今 乙公司 高级工程师\n"
        "13800138000\n负责 Python 接口开发，性能提升 40%",
        jd_text="Python 后端",
    )

    # 纯文本里没有"信息位置"可证明：日期区间必须被跳过，而不是猜一个 position 结论。
    assert all(issue.category != "position" for issue in result.issues)
    assert "position" not in result.summary
    assert "position" not in result.subscores


def test_ats_flags_missing_contact_and_long_paragraph():
    long_line = "负责" + "接口开发与性能优化" * 30
    result = check_external_resume_ats(f"{long_line}\n没有联系方式", jd_text="")

    titles = {issue.title for issue in result.issues}
    assert "缺少联系方式" in titles
    assert "单条描述过长" in titles


def test_ats_empty_text_raises_value_error():
    try:
        check_external_resume_ats("   ")
    except ValueError as exc:
        assert str(exc) == ATS_NO_TEXT_MESSAGE
    else:  # pragma: no cover - 走不到就是回归
        raise AssertionError("空正文必须拒绝检测")


# ===== HTTP 边界 =====


def test_ats_endpoint_returns_subset_for_external_resume(client):
    record = _upload(client, "张三\n13800138000\n负责 Python 后端接口开发，QPS 提升 30%")

    response = client.post(
        f"/api/external-resumes/{record['id']}/ats-check",
        json={"jd_text": "熟悉 Python 后端接口开发"},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["resume_id"] == record["id"]
    assert body["disclaimer"] == ATS_DISCLAIMER
    assert "keyword" in body["subscores"]
    assert all(item["category"] != "position" for item in body["issues"])


def test_ats_endpoint_allows_missing_body(client):
    record = _upload(client, "张三\n13800138000\n负责 Python 后端接口开发")

    response = client.post(f"/api/external-resumes/{record['id']}/ats-check")
    assert response.status_code == 200, response.text
    assert response.json()["score"] is None


def test_ats_endpoint_422_when_no_text(client):
    record = _scan_png(client)

    response = client.post(f"/api/external-resumes/{record['id']}/ats-check")
    assert response.status_code == 422, response.text
    assert response.json()["detail"] == ATS_NO_TEXT_MESSAGE


def test_ats_endpoint_404_after_trash(client):
    record = _upload(client, "张三\n13800138000\n负责 Python 后端接口开发")

    assert client.delete(f"/api/external-resumes/{record['id']}").status_code == 204
    response = client.post(f"/api/external-resumes/{record['id']}/ats-check")
    assert response.status_code == 404, response.text
