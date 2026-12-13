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
#: 去掉前缀时不能把步骤首字一起吃掉（`_STEP_RE` 末尾的 `\S` 只是"这行确实有内容"）。
_STEP_PREFIX_RE = re.compile(r"^\s*(?:\d+\s*[.、)]\s+|[-*+]\s+)")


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


def _plan_step_texts(plan: str) -> list[str]:
    """把计划块拆成纯步骤文本（去掉模型自带的编号 / 列表前缀）。"""
    return [
        _STEP_PREFIX_RE.sub("", line).strip()
        for line in (plan or "").splitlines()
        if _STEP_RE.match(line)
    ]


def summarize_plan_steps(
    plan: str,
    records: list[dict[str, Any]],
    *,
    finished: bool,
    succeeded: bool = False,
) -> list[dict[str, str]]:
    """把计划步骤与**实际执行记录**按顺序对齐成带状态的列表（Q-40 第 10 项）。

    口径写死在这里，避免前端各自猜：
    - 第 i 步对应第 i 条工具记录（计划是模型按顺序写的，执行也按顺序落库）；
    - 记录 `ok=False` 时该步「failed」，**其后所有步骤一律「pending」**——中途失败后
      没发生的步骤不能标成已完成；
    - 还有记录没跑完且未收尾时，第一条没有记录对应的步骤是「running」；
    - 成功收尾表示助手已完成自己提出的计划，因此没有单独工具记录对应的步骤也标为「done」。
      失败收尾不作此推断，未执行步骤仍为「pending」。

    只返回 `text` + `status`（`done` / `running` / `pending` / `failed`）；历史消息没有
    这个字段，前端保留原来的纯文本列表，不补状态。
    """
    steps = _plan_step_texts(plan)
    if not steps:
        return []
    result: list[dict[str, str]] = []
    failed = False
    for index, text in enumerate(steps):
        if failed:
            status = "pending"
        elif index < len(records):
            ok = bool(records[index].get("ok", True))
            status = "done" if ok else "failed"
            if not ok:
                failed = True
        elif succeeded:
            status = "done"
        else:
            # 流式期间只点亮"下一条要执行"的那一步；它后面的步骤还没有任何证据。
            status = "running" if (not finished and index == len(records)) else "pending"
        result.append({"text": text, "status": status})
    return result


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


__all__ = [
    "extract_plan_block",
    "is_empty_result",
    "summarize_plan_steps",
    "summarize_self_check",
]
