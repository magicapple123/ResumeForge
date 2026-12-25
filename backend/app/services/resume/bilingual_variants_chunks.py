# SPDX-License-Identifier: Apache-2.0
"""语言变体翻译的批量分块与术语回填纯函数（从 ``bilingual_variants`` 拆出守 ≤485 行）。

这里只放**不碰数据库、不碰 ORM 行**的纯数据函数：切块、解析批量响应、套用术语锁定。
调用链与事务边界全部留在 ``bilingual_variants``。
"""

from __future__ import annotations

from ...models.glossary import ResumeGlossaryTerm
from ..llm.base import LLMError
from ..llm.structured_output import parse_json_object

# 批量翻译的块尺寸：一份简历常见 20–60+ 个可译段，逐段一次模型调用是超时的根因。
# 24 段 / 4000 字符接近一次常规生成请求的长度——调用次数降一个数量级，单次输出又不至于
# 长到模型容易漏段；超过任一边界就切下一块（单段超长时它自己一块，走逐段路径）。
BATCH_MAX_ITEMS = 24
BATCH_MAX_CHARS = 4_000


def chunk_segments(texts: list[str]) -> list[list[str]]:
    """按原顺序切块：每块 ≤BATCH_MAX_ITEMS 段且 ≤BATCH_MAX_CHARS 字符。"""
    chunks: list[list[str]] = []
    current: list[str] = []
    current_chars = 0
    for text in texts:
        if current and (
            len(current) >= BATCH_MAX_ITEMS or current_chars + len(text) > BATCH_MAX_CHARS
        ):
            chunks.append(current)
            current = []
            current_chars = 0
        current.append(text)
        current_chars += len(text)
    if current:
        chunks.append(current)
    return chunks


def parse_batch_translations(raw: str, *, expected: int) -> list[str] | None:
    """批量响应 → 逐段译文；条数或类型不符返回 None，由调用方回退逐段翻译。

    这里刻意不"尽力挑出能用的部分"：条数/顺序对不上时，把第 N 段译文的错位风险
    摊到整份简历上，比多花几次模型调用糟糕得多。
    """
    try:
        data = parse_json_object(raw, label="批量翻译")
    except LLMError:
        return None
    items = data.get("translations")
    if not isinstance(items, list) or len(items) != expected:
        return None
    if not all(isinstance(item, str) and item.strip() for item in items):
        return None
    return [item.strip() for item in items]


def glossary_locked_translation(
    path: str,
    text: str,
    translated: str,
    glossary_terms: list[ResumeGlossaryTerm],
    *,
    blocked: list[str],
    glossary_hits: list[dict[str, str]],
) -> str | None:
    """套用术语锁定（与逐段路径同一套语义）：命中锁定词但译文里没有 → blocked。

    返回可写回候选的译文；None 表示该字段保留原文并已记入 blocked（术语拦截）。
    """
    for term in glossary_terms:
        if term.source_term not in text:
            continue
        if term.target_term not in translated:
            blocked.append(path)
            return None
        glossary_hits.append({"source": term.source_term, "target": term.target_term})
        translated = translated.replace(term.source_term, term.target_term)
    return translated
