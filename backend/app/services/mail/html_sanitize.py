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

from .html_style_sanitize import filter_css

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
        "col",
        "colgroup",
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
        "style",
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
_VOID_TAGS: frozenset[str] = frozenset({"br", "col", "hr", "img"})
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
        "iframe",
        "link",
        "math",
        "meta",
        "noscript",
        "object",
        "script",
        "svg",
        "template",
        "title",
    }
)
#: `head` 不整体丢弃：内部 `<style>` 提取过滤后保留，其余 head 内容照旧忽略。
_NON_EMIT_TAGS: frozenset[str] = frozenset({"head"})
_COMMON_ATTRS: frozenset[str] = frozenset(
    {"style", "class", "align", "valign", "width", "height", "bgcolor", "dir", "lang", "title"}
)
_TABLE_ATTRS: frozenset[str] = frozenset(
    {"colspan", "rowspan", "cellpadding", "cellspacing", "border"}
)
_ALLOWED_ATTRS: dict[str, frozenset[str]] = {
    "a": frozenset({"href"} | _COMMON_ATTRS),
    "img": frozenset({"src", "alt"} | _COMMON_ATTRS),
    "td": frozenset(_TABLE_ATTRS | _COMMON_ATTRS),
    "th": frozenset(_TABLE_ATTRS | _COMMON_ATTRS),
    "tr": frozenset({"align", "valign"} | _COMMON_ATTRS),
    "table": frozenset(_TABLE_ATTRS | _COMMON_ATTRS),
    "col": frozenset({"width"} | _COMMON_ATTRS),
    "colgroup": frozenset(_TABLE_ATTRS | _COMMON_ATTRS),
}
_SAFE_LINK_PREFIXES = ("http://", "https://", "mailto:")
#: 纯文本化时当作换行的块级标签。
#: 注意：这一层**刻意不用正则**。原先的 `<[^>]+>` / `</?(?:p|div|…)[^>]*>` /
#: `<(script|style)[^>]*>.*?</\1>` 在"`<<<<<<…`""`<p<p<p…`""`<style<style<style…`"
#: 这类畸形输入上是二次复杂度（每个起点都要扫到串尾才失败），而正文来自不可信邮件。
#: 改成逐字符线性扫描后，最坏情况是 O(n)，与输入规模同阶。
_BLOCK_TAGS: frozenset[str] = frozenset(
    {"p", "div", "br", "li", "tr", "blockquote", "h1", "h2", "h3", "h4", "h5", "h6"}
)
_DROP_ELEMENT_TAGS: frozenset[str] = frozenset({"script", "style"})


def _safe_link(value: str) -> str:
    text = (value or "").strip()
    if not text:
        return ""
    lowered = text.replace("\t", "").replace("\n", "").replace("\r", "").casefold()
    if lowered.startswith(_SAFE_LINK_PREFIXES):
        return text[:2000]
    return ""


def _image_source(value: str) -> tuple[str, str]:
    """图片地址归一：cid: / data: 图片保留；远程或危险 data: 类型改写为 data-blocked-src。"""
    text = (value or "").strip()
    if not text:
        return "", ""
    lowered = text.casefold()
    if lowered.startswith("cid:"):
        return "src", text[:2000]
    if lowered.startswith("data:"):
        if lowered.startswith("data:image/"):
            return "src", text[:2000]
        return "", ""
    return "data-blocked-src", text[:2000]


class _Sanitizer(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skip_depth = 0
        self._in_style = False
        self._style_buf: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        name = (tag or "").casefold()
        if name in _DROP_WITH_CONTENT:
            if name not in _DROP_VOID_TAGS:
                self._skip_depth += 1
            return
        if self._skip_depth:
            return
        if name in _NON_EMIT_TAGS:
            # head 容器不输出；内部 <style> 由 style 分支提取，其余内容忽略。
            return
        if name == "style":
            self._in_style = True
            self._style_buf = []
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
        if name in _NON_EMIT_TAGS:
            return
        if name == "style":
            css = filter_css("".join(self._style_buf))
            if css:
                self.parts.append(f"<style>{css}</style>")
            self._in_style = False
            self._style_buf = []
            return
        if name in _ALLOWED_TAGS and name not in _VOID_TAGS:
            self.parts.append(f"</{name}>")

    def handle_data(self, data: str) -> None:
        if self._skip_depth:
            return
        if self._in_style:
            self._style_buf.append(data)
            return
        self.parts.append(html_lib.escape(data))

    def _render_attrs(self, tag: str, attrs) -> str:
        allowed = _ALLOWED_ATTRS.get(tag, _COMMON_ATTRS)
        rendered: list[str] = []
        for raw_name, raw_value in attrs or ():
            name = (raw_name or "").casefold()
            if name.startswith("on") or name not in allowed:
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
            elif name == "style":
                value = filter_css(value)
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


def _tag_at(value: str, lt: int) -> tuple[str, int, bool]:
    """解析 `<` 位置上的标签名。

    返回 ``(小写标签名, 名字后的下标, 是否结束标签)``；`<` 后面不是标签名时返回
    ``("", -1, False)``。只做有界扫描，不做回溯。
    """
    length = len(value)
    index = lt + 1
    closing = False
    if index < length and value[index] == "/":
        closing = True
        index += 1
    start = index
    while index < length and (value[index].isalnum() or value[index] in "-_"):
        index += 1
    if index == start:
        return "", -1, False
    return value[start:index].lower(), index, closing


def _find_close_tag(value: str, name: str, search_from: int) -> int:
    """找到 `</name …>` 的 `>` 位置；找不到返回 -1。"""
    while True:
        close_lt = value.find("</", search_from)
        if close_lt == -1:
            return -1
        close_name, close_after, _ = _tag_at(value, close_lt)
        if close_name == name:
            return value.find(">", close_after)
        search_from = close_lt + 2


def _skip_declaration(value: str, lt: int) -> int | None:
    """若 `<` 处是 doctype / 注释 / 处理指令 / CDATA，返回闭合标记之后的下标；否则返回 None。

    全部用 `find` 有界扫描，不做回溯，保持与纯文本化主循环相同的线性复杂度。
    """
    length = len(value)
    nxt = lt + 1
    if nxt >= length:
        return None
    ch = value[nxt]
    if ch == "!":
        if value.startswith("<!--", lt):
            end = value.find("-->", lt)
            return length if end == -1 else end + 3
        if value[lt : lt + 9].casefold() == "<![cdata[":
            # CDATA 起始标记大小写不敏感（`<![cdata[` 与 `<![CDATA[` 等价）。
            end = value.find("]]>", lt)
            return length if end == -1 else end + 3
        end = value.find(">", lt)
        return length if end == -1 else end + 1
    if ch == "?":
        end = value.find("?>", lt)
        return length if end == -1 else end + 2
    return None


def html_to_text(value: str) -> str:
    """把 HTML 压成纯文本（只在没有 text/plain 正文时兜底）。

    doctype、注释、处理指令（PI）、CDATA 都不是给人看的正文，线性扫描时整段跳过，
    不把标记内部文字混进摘要。
    """
    source = (value or "")[:MAX_HTML_CHARS]
    parts: list[str] = []
    index = 0
    length = len(source)
    while index < length:
        lt = source.find("<", index)
        if lt == -1:
            parts.append(source[index:])
            break
        parts.append(source[index:lt])
        skip = _skip_declaration(source, lt)
        if skip is not None:
            parts.append(" ")
            index = skip
            continue
        name, after, closing = _tag_at(source, lt)
        if not name:
            # 不是标签：`<` 按普通字符保留，继续往后扫。
            parts.append("<")
            index = lt + 1
            continue
        tag_end = source.find(">", after)
        if tag_end == -1:
            # 没有闭合的 `>`：剩下的部分当作文本原样保留。
            parts.append(source[lt:])
            break
        if not closing and name in _DROP_ELEMENT_TAGS:
            close_end = _find_close_tag(source, name, tag_end + 1)
            if close_end == -1:
                # 元素没有结束标签：只丢开始标签，内容继续按文本处理。
                parts.append(" ")
                index = tag_end + 1
                continue
            index = close_end + 1
            parts.append(" ")
            continue
        parts.append("\n" if name in _BLOCK_TAGS else " ")
        index = tag_end + 1
    text = "".join(parts)
    text = html_lib.unescape(text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


__all__ = ["MAX_HTML_CHARS", "html_to_text", "sanitize_html"]
