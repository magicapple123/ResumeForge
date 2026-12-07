# SPDX-License-Identifier: Apache-2.0
"""MIME 解析与 HTML 清洗（契约第 4 节的安全边界）。"""

from __future__ import annotations

import time
from datetime import datetime
from email.message import EmailMessage
from email.utils import format_datetime

from app.services.mail.html_sanitize import html_to_text, sanitize_html
from app.services.mail.mime import parse_raw


def _raw(*, subject: str, text: str = "纯文本正文", html: str = "", attachments=()) -> bytes:
    message = EmailMessage()
    message["From"] = "王敏 <hr@acme.example.test>"
    message["To"] = "me@example.test"
    message["Subject"] = subject
    message["Message-ID"] = "<mime-1@acme.example.test>"
    message["Date"] = format_datetime(datetime(2024, 1, 2, 3, 4, 5))
    message.set_content(text)
    if html:
        message.add_alternative(html, subtype="html")
    for filename, content_type, data in attachments:
        maintype, _, subtype = content_type.partition("/")
        message.add_attachment(data, maintype=maintype, subtype=subtype, filename=filename)
    return message.as_bytes()


def test_parse_headers_and_plain_body():
    parsed = parse_raw(_raw(subject="面试邀请：后端工程师"))
    assert parsed.subject == "面试邀请：后端工程师"
    assert parsed.from_address == "hr@acme.example.test"
    assert parsed.from_name == "王敏"
    assert parsed.message_id == "mime-1@acme.example.test"
    assert "纯文本正文" in parsed.body_text
    assert parsed.sent_at is not None
    assert parsed.parse_error is False


def test_text_plain_preferred_over_html():
    parsed = parse_raw(_raw(subject="双版本", text="这是纯文本优先", html="<p>这是 HTML 版本</p>"))
    assert parsed.body_text.strip() == "这是纯文本优先"
    assert "<p>" in parsed.body_html


def test_html_only_body_falls_back_to_text():
    message = EmailMessage()
    message["From"] = "hr@acme.example.test"
    message["To"] = "me@example.test"
    message["Subject"] = "只有 HTML"
    message.set_content("<p>只有 HTML 正文</p>", subtype="html")
    parsed = parse_raw(message.as_bytes())
    assert "只有 HTML 正文" in parsed.body_text


def test_encoded_header_and_missing_date_tolerated():
    raw = (
        b"From: =?utf-8?b?546L5pWP?= <hr@acme.example.test>\r\n"
        b"To: me@example.test\r\n"
        b"Subject: =?utf-8?b?6Z2i6K+V6YKA6K+3?=\r\n"
        b"Date: not-a-valid-date\r\n"
        b"MIME-Version: 1.0\r\n"
        b"Content-Type: text/plain; charset=utf-8\r\n"
        b"\r\n"
        b"encoded body\r\n"
    )
    parsed = parse_raw(raw)
    assert parsed.from_name == "王敏"
    assert parsed.subject == "面试邀请"
    assert parsed.sent_at is None
    assert parsed.parse_error is False


def test_nested_multipart_attachments_and_snippet():
    parsed = parse_raw(
        _raw(
            subject="岗位说明书",
            text="附件为岗位说明书。",
            attachments=(("岗位说明.pdf", "application/pdf", b"%PDF-1.4 fake"),),
        )
    )
    assert parsed.has_attachment is True
    assert len(parsed.attachments) == 1
    item = parsed.attachments[0]
    assert item.filename == "岗位说明.pdf"
    assert item.content_type == "application/pdf"
    assert item.data == b"%PDF-1.4 fake"
    assert parsed.snippet


def test_broken_mime_single_message_does_not_raise():
    raw = (
        b"From: hr@acme.example.test\r\n"
        b"To: me@example.test\r\n"
        b"Subject: bad\r\n"
        b'Content-Type: multipart/mixed; boundary="BROKEN"\r\n'
        b"\r\n"
        b"--BROKEN\r\n"
        b"Content-Type: text/plain\r\n"
        b"\r\n"
        b"hello\r\n"
    )
    parsed = parse_raw(raw)
    assert isinstance(parsed.body_text, str)
    assert parsed.parse_error in (False, True)
    assert parse_raw(b"").parse_error is True


def test_html_sanitize_removes_dangerous_elements():
    dirty = (
        "<html><head><style>p{color:red}</style></head><body>"
        "<script>alert(1)</script>"
        "<iframe src='https://evil.example'></iframe>"
        "<object data='x'></object><embed src='x'>"
        "<form action='https://evil.example'><input name='q'></form>"
        "<p onclick='steal()'>正文</p>"
        "<a href='javascript:alert(1)'>坏链接</a>"
        "<a href='https://good.example/jobs'>好链接</a>"
        "<img src='https://tracker.example/pixel.png' onerror='x()'>"
        "<img src='cid:inline-1'>"
        "</body></html>"
    )
    cleaned = sanitize_html(dirty)
    assert "<script" not in cleaned
    assert "<iframe" not in cleaned
    assert "<object" not in cleaned
    assert "<embed" not in cleaned
    assert "<form" not in cleaned
    assert "onclick" not in cleaned
    assert "onerror" not in cleaned
    assert "javascript:" not in cleaned
    assert "https://good.example/jobs" in cleaned
    assert 'data-blocked-src="https://tracker.example/pixel.png"' in cleaned
    assert 'src="cid:inline-1"' in cleaned
    assert "正文" in cleaned


def test_html_to_text_strips_tags_and_scripts():
    text = html_to_text("<p>你好</p><script>alert(1)</script><div>世界</div>")
    assert "你好" in text and "世界" in text
    assert "alert" not in text and "<" not in text


def test_html_to_text_stays_linear_on_adversarial_markup():
    """正文是不可信输入：`<p<p<p…` 这类没有一个 `>` 的串曾让正则退化成二次复杂度。

    现在走逐字符扫描，10 万字符也应在毫秒级完成；这里用 5 秒做上界，
    既能拦住"把正则加回来"，又不会在慢机器上偶发变红。
    """
    payload = "<p<p" * 40_000
    started = time.monotonic()
    text = html_to_text(payload)
    elapsed = time.monotonic() - started
    assert elapsed < 5.0, f"html_to_text 在畸形输入上耗时 {elapsed:.1f}s，疑似退回回溯正则"
    assert "<p<p" in text.replace("\n", "").replace(" ", "")


def test_html_to_text_drops_unclosed_script_content():
    """缺结束标签时只丢开始标签，内容按文本处理——不能整段吞掉后面的正文。"""
    text = html_to_text("正文<script>alert(1)<p>后续</p>")
    assert "正文" in text and "后续" in text
    assert "<" not in text


def test_sanitize_keeps_plain_paragraphs():
    cleaned = sanitize_html("<p>第一段</p><p>第二段</p>")
    assert cleaned == "<p>第一段</p><p>第二段</p>"
