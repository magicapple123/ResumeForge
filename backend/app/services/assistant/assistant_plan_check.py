# SPDX-License-Identifier: Apache-2.0
"""助手回合的计划块识别与结果自检汇总（Q-40）。

纯函数、不碰模型调用：编排层把首轮正文交给 ``extract_plan_block`` 识别结构化计划，
把工具记录交给 ``summarize_self_check`` 汇总空结果与步数。计划与自检结论本身仍由
模型在同一条消息流里产出（计划可被用户回复修订；自检是对照原始请求的一句结论），
这里只负责可核对的派生信息，不新开确认弹窗、不新造 SSE 事件类型。
"""

from __future__ import annotations

import re
from typing import Any

#: 计划小节标题（如「## 执行计划」「计划：」）。
_PLAN_HEADING_RE = re.compile(r"^\s*#{1,4}\s*.*计划")
#: 编号步骤或 Markdown 列表行。
_STEP_RE = re.compile(r"^\s*(?:\d+\s*[.、)]\s+|[-*]\s+)\S")


def extract_plan_block(text: str) -> str | None:
    """从首轮正文里识别结构化计划块；识别不出返回 None。

    两种形态都算计划：① 「计划」标题下的编号步骤；② 没有标题但正文里至少两条
    编号 / 列表步骤。只提取步骤行，不复制整段闲聊。
    """
    if not text or not text.strip():
        return None
    lines = text.splitlines()
    plan_lines: list[str] = []
    capturing = False
    for line in lines:
        if _PLAN_HEADING_RE.match(line):
            capturing = True
            continue
        if capturing and line.strip().startswith("#"):
            break
        if capturing and _STEP_RE.match(line):
            plan_lines.append(line.strip())
    if plan_lines:
        return "\n".join(plan_lines)
    stepped = [line.strip() for line in lines if _STEP_RE.match(line)]
    if len(stepped) >= 2:
        return "\n".join(stepped)
    return None


def is_empty_result(record: dict[str, Any]) -> bool:
    """工具结果是否为空（0 条 / 无正文）。

    有来源的结果不算空；空结果必须由模型重试或明说"没查到"，不许静默继续下一步。
    """
    text = str(record.get("result_text") or "").strip()
    if not text:
        return True
    if record.get("sources"):
        return False
    return "0 条" in text or "共 0" in text


def summarize_self_check(records: list[dict[str, Any]]) -> dict[str, Any]:
    """汇总本轮工具执行的可核对事实：步数 + 空结果工具名。

    自检结论（达成 / 部分达成 + 差在哪）由模型对照原始请求写出；这里只给编排层
    落 context 与测试断言用的结构化事实，不替模型下结论。
    """
    return {
        "tools": len(records),
        "empty_results": [
            str(record.get("name") or "") for record in records if is_empty_result(record)
        ],
    }


__all__ = ["extract_plan_block", "is_empty_result", "summarize_self_check"]
