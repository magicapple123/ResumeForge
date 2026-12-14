# SPDX-License-Identifier: Apache-2.0
"""web_fetch HTML 兜底清洗的回归：标签剥离必须是线性的。

CodeQL 的两条 ``py/polynomial-redos`` 都指在 ``<[^>]+>``：一串没有闭合 ``>`` 的
``<`` 会让每个起点都扫到串尾，输入越长耗时呈平方增长。这里钉住共享的
``strip_residual_tags`` 与 ``html_to_text`` 的 parser 失败兜底都不会退回那条旧正则。
"""

from __future__ import annotations

import time

from app.services.web_fetch import html_utils


def test_strip_residual_tags_still_strips_real_tags():
    assert html_utils.strip_residual_tags("<b>腾讯</b>").strip() == "腾讯"
    assert "<" not in html_utils.strip_residual_tags("<em>标题</em>")


def test_strip_residual_tags_is_linear_on_unclosed_angle_brackets():
    payload = "<" * 20_000
    started = time.perf_counter()
    html_utils.strip_residual_tags(payload)
    elapsed = time.perf_counter() - started
    assert elapsed < 5.0, f"残留标签清洗耗时 {elapsed:.1f}s，疑似退回回溯正则"


def test_html_to_text_parser_failure_falls_back_to_linear_stripper(monkeypatch):
    class BrokenParser(html_utils._TextCollector):
        def feed(self, data: str) -> None:
            raise ValueError("模拟解析器失败")

    monkeypatch.setattr(html_utils, "_TextCollector", BrokenParser)
    payload = "<" * 20_000
    started = time.perf_counter()
    text = html_utils.html_to_text(payload)
    elapsed = time.perf_counter() - started
    assert text
    assert elapsed < 5.0, f"兜底剥标签耗时 {elapsed:.1f}s，疑似退回回溯正则"


def test_html_to_text_fallback_keeps_real_text(monkeypatch):
    class BrokenParser(html_utils._TextCollector):
        def feed(self, data: str) -> None:
            raise ValueError("模拟解析器失败")

    monkeypatch.setattr(html_utils, "_TextCollector", BrokenParser)
    text = html_utils.html_to_text("<b>腾讯</b>是一家公司")
    assert "腾讯" in text
    assert "是一家公司" in text
    assert "<" not in text and ">" not in text
