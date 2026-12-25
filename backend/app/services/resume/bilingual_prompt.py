# SPDX-License-Identifier: Apache-2.0
"""批量翻译提示词组装：片段 JSON 数组 + 本块出现过的锁定术语。"""

from __future__ import annotations

import json

from ...models.glossary import ResumeGlossaryTerm
from .resume_writing import _load_prompt

# 只在本块片段里出现过的锁定词才进提示词；格式与 QA mock 的识别正则保持一致。
_GLOSSARY_TAIL = "\n翻译遇到以上原词时必须使用指定译法，不得改写大小写或拼写"


def glossary_lines(terms: tuple[ResumeGlossaryTerm, ...], texts: list[str]) -> list[str]:
    return [
        f"- 「{term.source_term}」→「{term.target_term}」"
        for term in terms
        if any(term.source_term in text for text in texts)
    ]


def batch_prompt(
    direction: str,
    count: int,
    texts: list[str],
    terms: tuple[ResumeGlossaryTerm, ...] = (),
) -> str:
    """渲染批量翻译模板，并在片段 JSON 之后追加本块相关的锁定译法。"""
    prompt = (
        _load_prompt("resume_translate_batch.md")
        .replace("{{ direction }}", direction)
        .replace("{{ count }}", str(count))
        .replace("{{ segments }}", json.dumps(texts, ensure_ascii=False))
    )
    lines = glossary_lines(terms, texts)
    if lines:
        prompt = prompt + "\n\n" + "\n".join(lines) + _GLOSSARY_TAIL
    return prompt
