# SPDX-License-Identifier: Apache-2.0
"""邮件 HTML 内联/块级样式的安全过滤（#4 正文保真）。

邮件靠内联 `style` 属性与 `<style>` 块排版；清洗在保留安全样式的同时，
必须剥掉可被用来执行脚本或绕过图片拦截的 CSS：

- `@import`、`expression(`、`behavior`、`-moz-binding`、`javascript:` / `vbscript:` 整段删除；
- `url(...)` 只放行 `data:` / `cid:`，其余远程地址降级为 `none`（避免 CSS 背景图绕过图片拦截）；
- 普通 `color/background/border/font/margin/padding/width/height/display/@media` 等保留。

这里不追求完整 CSS 解析器：规则按声明/规则粗粒度切分，宁可整条丢弃危险项，
也不留语法残留。前后端（TS 版 `sanitizeMailHtml.filterCssText`）规则保持一致。
"""

from __future__ import annotations

import re

#: 当前正文清洗/渲染版本。存量邮件版本落后时打开详情会按需重拉重洗并升版本。
MAIL_BODY_RENDER_VERSION = 2

#: 这些属性名本身就是危险入口（行为样式 / 旧版绑定），整条声明删除。
_DANGEROUS_PROPS = frozenset(
    {
        "behavior",
        "behavior-url",
        "-moz-binding",
        "behavior: url",
    }
)

#: 值里出现这些标记即整条声明删除（大小写不敏感）。
_DANGEROUS_VALUE_MARKERS = (
    "expression(",
    "javascript:",
    "vbscript:",
    "-moz-binding",
    "behavior(",
)

_URL_RE = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.IGNORECASE | re.DOTALL)
_IMPORT_RE = re.compile(r"@import\b[^;{}]*;?", re.IGNORECASE)


def _safe_url_target(target: str) -> bool:
    token = target.strip().strip("'\"").strip().casefold()
    return token.startswith("data:") or token.startswith("cid:")


def _sanitize_urls(value: str) -> str:
    def _replace(match: re.Match[str]) -> str:
        if _safe_url_target(match.group(2)):
            return match.group(0)
        return "none"

    return _URL_RE.sub(_replace, value)


def _clean_declaration(declaration: str) -> str:
    """清洗单条 `prop: value`；危险则返回空串。"""
    if ":" not in declaration:
        return ""
    prop, _, value = declaration.partition(":")
    prop_name = prop.strip().casefold()
    if prop_name in _DANGEROUS_PROPS:
        return ""
    lowered = value.casefold()
    if any(marker in lowered for marker in _DANGEROUS_VALUE_MARKERS):
        return ""
    value = _sanitize_urls(value)
    cleaned_value = value.strip()
    if not cleaned_value:
        return ""
    return f"{prop.strip()}: {cleaned_value}"


def _split_top_level(text: str, sep: str = ";") -> list[str]:
    """按分号切分 CSS，但**不切括号/引号内部**（`url(data:image/png;base64,...)` 是一整条）。"""
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    quote = ""
    for ch in text:
        if quote:
            buf.append(ch)
            if ch == quote:
                quote = ""
            continue
        if ch in "'\"":
            quote = ch
            buf.append(ch)
            continue
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch == sep and depth == 0:
            parts.append("".join(buf))
            buf = []
            continue
        buf.append(ch)
    parts.append("".join(buf))
    return parts


def filter_css(css: str) -> str:
    """过滤一段 CSS（`<style>` 块内容或元素 `style` 属性值），返回可解析的安全 CSS。"""
    text = css or ""
    text = _IMPORT_RE.sub("", text)
    text = _sanitize_urls(text)

    parts = _split_top_level(text)
    cleaned: list[str] = []
    for part in parts:
        if "{" in part:
            selector, declaration = part.split("{", 1)
            declaration_clean = _clean_declaration(declaration)
            if declaration_clean:
                cleaned.append(f"{selector} {{{declaration_clean}")
            else:
                cleaned.append(f"{selector} {{")
            continue
        declaration_clean = _clean_declaration(part)
        if declaration_clean:
            cleaned.append(declaration_clean)
    return ";".join(cleaned).strip()


__all__ = ["MAIL_BODY_RENDER_VERSION", "filter_css"]
