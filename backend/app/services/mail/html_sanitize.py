# SPDX-License-Identifier: Apache-2.0
"""入站 HTML 清洗（防 XSS / 防跟踪）。

邮件 HTML 是**不可信输入**，入库前必须变成安全文本。规则（契约第 4 节）：

- 去掉 script / style / iframe / object / embed / form 等可执行或可交互元素；
- 去掉 `on*` 事件属性、`style` 属性与未知标签/属性；
- 只放行 http(s)/mailto 链接，`javascript:` / `data:text/html` 一律删掉；
- **远程图片**不自动加载：src 换成 `data-blocked-src`（前端提示"已阻止远程图片"），
  只保留 `cid:` 内嵌图片；
- 输出是重建出来的白名单 HTML，不是"在原串上打补丁"——输入再畸形也不会漏标签。

用标准库 html.parser 实现，不新增依赖。
"""

from __future__ import annotations

import html as html_lib
import re
from html.parser import HTMLParser

MAX_HTML_CHARS = 2_000_000

_ALLOWED_TAGS: frozenset[str] = frozenset(
    {
        "a",
        "b",
        "big",
        "blockquote",
        "br",
        "center",
        "cite",
        "code",
        "dd",
        "div",
        "dl",
        "dt",
        "em",
        "font",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "hr",
        "i",
        "img",
        "li",
        "ol",
        "p",
        "pre",
        "q",
        "s",
        "small",
        "span",
        "strong",
        "sub",
        "sup",
        "table",
        "tbody",
        "td",
        "tfoot",
        "th",
        "thead",
        "tr",
        "u",
        "ul",
    }
)
_VOID_TAGS: frozenset[str] = frozenset({"br", "hr", "img"})
#: 这些"丢弃元素"是 HTML void 元素（没有结束标签）：不能靠 skip depth 闭合，
#: 否则一处 <embed> 会把后面所有正文都吞掉。
_DROP_VOID_TAGS: frozenset[str] = frozenset({"base", "embed", "frame", "link", "meta"})
_DROP_WITH_CONTENT: frozenset[str] = frozenset(
    {
        "applet",
        "base",
        "embed",
        "form",
        "frame",
        "frameset",
        "head",
        "iframe",
        "link",
        "math",
        "meta",
        "noscript",
        "object",
        "script",
        "style",
        "svg",
        "template",
        "title",
    }
)
_ALLOWED_ATTRS: dict[str, frozenset[str]] = {
    "a": frozenset({"href", "title"}),
    "img": frozenset({"src", "alt", "title", "width", "height"}),
    "td": frozenset({"colspan", "rowspan"}),
    "th": frozenset({"colspan", "rowspan"}),
}
_SAFE_LINK_PREFIXES = ("http://", "https://", "mailto:")
_TAG_RE = re.compile(r"(?s)<[^>]+>")
_BLOCK_RE = re.compile(r"(?i)</?(?:p|div|br|li|tr|h[1-6]|blockquote)[^>]*>")


def _safe_link(value: str) -> str:
    text = (value or "").strip()
    if not text:
        return ""
    lowered = text.replace("\t", "").replace("\n", "").replace("\r", "").casefold()
    if lowered.startswith(_SAFE_LINK_PREFIXES):
        return text[:2000]
    return ""


def _image_source(value: str) -> tuple[str, str]:
    """图片地址归一：cid: 保留；远程/其它地址改成 data-blocked-src。"""
    text = (value or "").strip()
    if not text:
        return "", ""
    if text.casefold().startswith("cid:"):
        return "src", text[:2000]
    return "data-blocked-src", text[:2000]


class _Sanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs) -> None:
        name = (tag or "").casefold()
        if name in _DROP_WITH_CONTENT:
            if name not in _DROP_VOID_TAGS:
                self._skip_depth += 1
            return
        if self._skip_depth:
            return
        if name not in _ALLOWED_TAGS:
            return
        rendered = self._render_attrs(name, attrs)
        self.parts.append(f"<{name}{rendered}>")

    def handle_startendtag(self, tag: str, attrs) -> None:
        name = (tag or "").casefold()
        if name in _DROP_WITH_CONTENT or self._skip_depth:
            return
        if name not in _ALLOWED_TAGS:
            return
        rendered = self._render_attrs(name, attrs)
        if name in _VOID_TAGS:
            self.parts.append(f"<{name}{rendered}>")
        else:
            self.parts.append(f"<{name}{rendered}></{name}>")

    def handle_endtag(self, tag: str) -> None:
        name = (tag or "").casefold()
        if name in _DROP_WITH_CONTENT:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if name in _ALLOWED_TAGS and name not in _VOID_TAGS:
            self.parts.append(f"</{name}>")

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        self.parts.append(html_lib.escape(data))

    def _render_attrs(self, tag: str, attrs) -> str:
        allowed = _ALLOWED_ATTRS.get(tag, frozenset())
        rendered: list[str] = []
        for raw_name, raw_value in attrs or ():
            name = (raw_name or "").casefold()
            if name.startswith("on") or name == "style" or name not in allowed:
                continue
            value = raw_value or ""
            if name == "href":
                value = _safe_link(value)
                if not value:
                    continue
            elif name == "src":
                name, value = _image_source(value)
                if not value:
                    continue
            else:
                value = value[:300]
            rendered.append(f' {name}="{html_lib.escape(value, quote=True)}"')
        return "".join(rendered)


def sanitize_html(value: str) -> str:
    """清洗一段不可信 HTML；解析失败时降级为纯转义文本（绝不原样放行）。"""
    text = value or ""
    if not text:
        return ""
    text = text[:MAX_HTML_CHARS]
    parser = _Sanitizer()
    try:
        parser.feed(text)
        parser.close()
    except Exception:  # noqa: BLE001 - 解析失败必须保守处理
        return html_lib.escape(html_to_text(text))
    return "".join(parser.parts)


def html_to_text(value: str) -> str:
    """把 HTML 压成纯文本（只在没有 text/plain 正文时兜底）。"""
    text = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", value or "")
    text = _BLOCK_RE.sub("\n", text)
    text = _TAG_RE.sub(" ", text)
    text = html_lib.unescape(text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


__all__ = ["MAX_HTML_CHARS", "html_to_text", "sanitize_html"]
