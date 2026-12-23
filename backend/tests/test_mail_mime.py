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


def test_html_to_text_skips_doctype_comment_pi_cdata():
    """摘要乱码：doctype/条件注释/PI/CDATA 的标记内部文字不得混进纯文本。"""
    raw = (
        "<!DOCTYPE html>\n"
        "<!--[if gte mso 9]><![endif]-->\n"
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<![CDATA[<meta http-equiv=Content-Type>]]>\n"
        "<p>您的验证码为99366</p>"
    )
    text = html_to_text(raw)
    assert "您的验证码为99366" in text
    assert "<" not in text
    assert "DOCTYPE" not in text
    assert "mso" not in text
    assert "xml version" not in text
    assert "CDATA" not in text
    assert "Content-Type" not in text


def test_sanitize_keeps_plain_paragraphs():
    cleaned = sanitize_html("<p>第一段</p><p>第二段</p>")
    assert cleaned == "<p>第一段</p><p>第二段</p>"


def test_sanitize_keeps_safe_styles_and_layout_attributes():
    html = (
        '<head><meta charset="utf-8"><style>p{color:#222; margin:8px}</style></head>'
        '<body><table width="600" align="center" cellpadding="8" cellspacing="0" border="1">'
        '<tr><td colspan="2" valign="middle" style="font-size:14px; background:#f5f5f5">'
        "正文</td></tr></table>"
        '<p style="color:#333; margin:0 12px; text-align:center">段落</p>'
        '<img src="data:image/png;base64,AAA"></body>'
    )
    cleaned = sanitize_html(html)
    # 安全样式与布局属性保留
    assert "color: #222" in cleaned
    assert "margin: 8px" in cleaned
    assert 'width="600"' in cleaned
    assert 'align="center"' in cleaned
    assert 'cellpadding="8"' in cleaned
    assert 'colspan="2"' in cleaned
    assert 'valign="middle"' in cleaned
    assert "font-size: 14px" in cleaned
    assert "background: #f5f5f5" in cleaned
    assert 'src="data:image/png;base64,AAA"' in cleaned
    # head 内的 meta 不进正文
    assert "<meta" not in cleaned


def test_sanitize_strips_dangerous_css_but_keeps_safe_declarations():
    html = (
        "<style>p{color:#222; behavior:url(evil.htc); -moz-binding:x; "
        "background:url(https://remote.example/bg.png); margin:8px}</style>"
        '<p style="color:#333; expression(alert(1)); width:120px">x</p>'
    )
    cleaned = sanitize_html(html)
    assert "behavior:" not in cleaned
    assert "-moz-binding" not in cleaned
    assert "expression(" not in cleaned
    assert "remote.example" not in cleaned
    # 安全声明保留
    assert "color: #222" in cleaned
    assert "margin: 8px" in cleaned
    assert "color: #333" in cleaned
    assert "width: 120px" in cleaned


def test_sanitize_drops_import_and_unsafe_data_url():
    html = (
        "<style>@import url(https://evil.example/evil.css); p{color:#111}</style>"
        '<img src="data:text/html;base64,AAA">'
    )
    cleaned = sanitize_html(html)
    assert "@import" not in cleaned
    assert "evil.example" not in cleaned
    assert 'src="data:text/html' not in cleaned
    assert "color: #111" in cleaned


def test_html_to_text_handles_unclosed_comment_lowercase_cdata_and_mixed_case():
    text = html_to_text(
        "<!DocType html><![cdata[<p>隐藏</p>]]>"
        "<!-- 嵌套 <!-- 内层 --><p>正文A</p>"
        "<?xml version='1.0'?><p>正文B</p>"
        "<!-- 未闭合注释 <p>不应出现</p>"
    )
    assert "正文A" in text and "正文B" in text
    for leaked in ("DocType", "隐藏", "内层", "xml version", "未闭合", "不应出现", "<"):
        assert leaked not in text
    tail = html_to_text("<p>正文</p><!未闭合")
    assert "正文" in tail and "未闭合" not in tail and "<" not in tail


def test_html_sanitize_blocks_active_tags_and_dangerous_schemes():
    dirty = (
        "<svg onload='alert(1)'><circle/></svg><math><mi>x</mi></math>"
        "<link rel='stylesheet' href='https://evil.example/x.css'>"
        "<meta http-equiv='refresh' content='0;url=https://evil.example'>"
        "<base href='https://evil.example/'>"
        "<a href='data:text/html;base64,PHNjcmlwdD4='>d1</a>"
        "<a href='VBScript:msgbox(1)'>d2</a>"
        "<a href='  JaVaScRiPt:alert(1)'>d3</a>"
        "<a href='https://good.example/jobs'>good</a>"
        "<p>保留正文</p>"
    )
    cleaned = sanitize_html(dirty)
    lowered = cleaned.casefold()
    for bad in (
        "<svg",
        "<math",
        "<link",
        "<meta",
        "<base",
        "onload",
        "data:text/html",
        "vbscript",
        "javascript",
        "evil.example",
    ):
        assert bad not in lowered
    assert "保留正文" in cleaned
    assert 'href="https://good.example/jobs"' in cleaned


def test_sanitize_css_url_whitelist_keeps_data_and_cid_urls():
    html = (
        '<p style="background-image:url(data:image/png;base64,AAA); '
        'background:url(javascript:alert(1)); color:#123456">x</p>'
        "<style>.a{background:url(cid:inline-1)} "
        ".b{background:url(//evil.example/x.png)}</style>"
    )
    cleaned = sanitize_html(html)
    # data:/cid: 整体保留（`;base64,` 不被当成声明分隔符），远程 url 降级，危险项整条删除。
    assert "url(data:image/png;base64,AAA)" in cleaned
    assert "url(cid:inline-1)" in cleaned
    assert "color: #123456" in cleaned
    assert "javascript:" not in cleaned
    assert "evil.example" not in cleaned
    assert "url(none)" not in cleaned


def _cid_raw(html: str, *, image_cid: str, image_filename: str = "logo.png",
             image_disposition: str = "attachment") -> bytes:
    """构造 multipart/mixed：HTML 正文 + 带 Content-ID 的图片 part（仿飞书模板）。"""
    message = EmailMessage()
    message["From"] = "HR <hr@feishu.example.test>"
    message["To"] = "me@example.test"
    message["Subject"] = "应聘登记表"
    message.set_content("body")
    message.add_alternative(html, subtype="html")
    image_bytes = b"\x89PNG\r\n\x1a\n" + b"0" * 64
    message.add_attachment(
        image_bytes,
        maintype="image",
        subtype="png",
        filename=image_filename,
        disposition=image_disposition,
    )
    image = list(message.iter_attachments())[-1]
    image["Content-ID"] = f"<{image_cid}>"
    return message.as_bytes()


def test_cid_referenced_image_is_inline_even_when_disposition_is_attachment():
    """飞书模板：内联图被标成 attachment disposition，仍按内联图识别。"""
    parsed = parse_raw(_cid_raw('<div><img src="cid:1.png"><p>body</p></div>', image_cid="1.png"))
    assert len(parsed.attachments) == 1
    attachment = parsed.attachments[0]
    assert attachment.is_inline is True
    assert attachment.content_id == "1.png"
    assert attachment.content_type == "image/png"
    # 内联图不计入普通附件。
    assert parsed.has_attachment is False


def test_cid_reference_matches_casefolded_and_bracketed_content_id():
    parsed = parse_raw(
        _cid_raw('<div><img src="cid:1.PNG"></div>', image_cid="1.png")
    )
    assert parsed.attachments[0].is_inline is True
    assert parsed.has_attachment is False


def test_unreferenced_image_stays_a_normal_attachment():
    message = EmailMessage()
    message["From"] = "HR <hr@feishu.example.test>"
    message["To"] = "me@example.test"
    message["Subject"] = "应聘登记表"
    message.set_content("<div><p>body</p></div>", subtype="html")
    message.add_attachment(
        b"0" * 64,
        maintype="image",
        subtype="png",
        filename="other.png",
        disposition="attachment",
    )
    unreferenced = list(message.iter_attachments())[-1]
    unreferenced["Content-ID"] = "<2.png>"
    parsed = parse_raw(message.as_bytes())
    assert len(parsed.attachments) == 1
    assert parsed.attachments[0].is_inline is False
    assert parsed.has_attachment is True


def test_cid_in_css_url_marks_image_inline():
    parsed = parse_raw(
        _cid_raw(
            "<style>.banner{background:url(cid:banner.png)}</style><div>body</div>",
            image_cid="banner.png",
        )
    )
    assert parsed.attachments[0].is_inline is True
    assert parsed.has_attachment is False
