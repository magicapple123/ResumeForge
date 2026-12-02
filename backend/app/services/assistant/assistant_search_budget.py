# SPDX-License-Identifier: Apache-2.0
"""联网搜索额度：全局设置化、用完暂停、阶段性总结与「继续」接续。

**为什么单独成模块**：``assistant_stream_run`` 已贴 500 行硬预算（只剩十几行），而
额度状态机、暂停时的无工具模型调用都不该挤进轮次编排里。编排层只调用这里的三个函数。

三条设计约束（缺一条都会让用户看到假信息）：

1. **额度是设置，不是常量**：每轮重读 ``assistant_max_web_searches``，实际生效值取
   ``min(设置值, 工具轮次上限 - 2)``——搜索只是工具轮次的一部分，至少要留两轮给
   "把结果整理成回答"，否则用户看到的是"搜到一半就断"。
2. **用完就停，不编工具结果**：第 N+1 次搜索**不执行**，也不再往对话里塞一条
   "次数已用完"的假工具结果（那会让模型以为搜索失败、换个词再来一轮，白烧一轮调用）。
   本轮正常收尾（``status`` 仍是 complete），由前端给「继续」入口。
3. **暂停先给阶段性总结**：多一次**无工具**模型调用，讲清"已查到什么、还差什么"，
   用户据此决定要不要继续花额度。

暂停状态写进助手消息的 ``context.search_budget``（JSON 列，零迁移）：刷新页面后前端
从消息还原暂停卡片；「继续」新建一条助手消息并从 ``used`` 起算，所以计数不会归零。
"""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from ...runtime.blocking import run_sync
from ..assistant_limits import DEFAULT_MAX_WEB_SEARCHES, get_max_web_searches
from .assistant_persistence import format_sse, update_message_context

logger = logging.getLogger(__name__)

#: 助手消息 context 里存额度状态的键（前端从同一个键还原暂停卡片）。
SEARCH_BUDGET_KEY = "search_budget"

#: 搜索额度要至少给"整理回答"留几轮工具轮次：一轮收结果、一轮说结论。
_ROUND_HEADROOM = 2

#: 暂停后的阶段性总结提示（无工具调用，只让模型把已知与未知讲清楚）。
_STAGE_SUMMARY_NOTE = (
    "【衔接说明】本轮联网搜索额度已经用完（{used}/{limit} 次）。"
    "请**不要再调用任何工具**，直接给出一段阶段性总结："
    "①已经查到了什么（有来源的按 [来源N] 标注）；②还缺哪些信息没查到。"
    "不要编造没查到的内容，也不要假装还有搜索机会。"
)


def effective_search_limit(db: Session, rounds_allowed: int) -> int:
    """本轮真正生效的搜索上限 = ``min(设置值, 工具轮次上限 - 2)``，至少 1 次。"""
    headroom = max(1, rounds_allowed - _ROUND_HEADROOM)
    return min(get_max_web_searches(db), headroom)


def search_query_of(call: dict[str, Any]) -> str:
    """从一次 ``web_search`` 工具调用里取出查询词（拿不到就是空串，不猜）。"""
    raw = (call.get("function") or {}).get("arguments") or ""
    try:
        arguments = json.loads(raw) if isinstance(raw, str) else raw
    except json.JSONDecodeError:
        return ""
    if not isinstance(arguments, dict):
        return ""
    return str(arguments.get("query") or "").strip()


@dataclass
class SearchBudget:
    """一条助手消息的搜索额度状态。

    ``base`` 是**本轮开始前**已经用掉的次数（「继续」时 > 0），``used_this_turn`` 是
    这一轮新用掉的；``used`` 是二者之和，也就是卡片上那个"已搜索 N 次"。
    """

    base: int = 0
    used_this_turn: int = 0
    limit: int = DEFAULT_MAX_WEB_SEARCHES
    queries: list[str] = field(default_factory=list)
    paused: bool = False
    resumed_count: int = 0
    resumed_by: int | None = None

    @property
    def used(self) -> int:
        return self.base + self.used_this_turn

    def blocks_search(self) -> bool:
        """额度是否已经用完（用完 → 这次搜索不执行）。

        阈值必须读**本轮实时**的 ``limit``（每轮重读设置后由编排层写入），不能退回
        ``DEFAULT_MAX_WEB_SEARCHES`` 之类的常量——那会让用户设的 10 次永远按 5 次截断。
        """
        return self.used >= self.limit

    def record_search(self, call: dict[str, Any]) -> None:
        """记一次**真的执行了**的搜索：计数 +1，查询词去重入清单。"""
        self.used_this_turn += 1
        query = search_query_of(call)
        if query and query not in self.queries:
            self.queries.append(query)

    def payload(self) -> dict[str, Any]:
        """写进消息 context 的形状（前端按它渲染暂停卡片）。"""
        data: dict[str, Any] = {
            "used": self.used,
            "limit": self.limit,
            "paused": self.paused,
            "queries": list(self.queries),
            "resumed_count": self.resumed_count,
        }
        if self.resumed_by is not None:
            data["resumed_by"] = int(self.resumed_by)
        return data


def budget_from_metadata(metadata: dict[str, Any]) -> SearchBudget:
    """从助手消息 context 还原额度。

    只有**暂停过**的那条才接着数：普通消息里即使带着 ``search_budget``（生成中途截断
    的完整记录）也不该让下一条消息继承已用次数——额度是"每条助手回答"的，不是会话的。
    """
    raw = metadata.get(SEARCH_BUDGET_KEY)
    if not isinstance(raw, dict) or not raw.get("paused"):
        return SearchBudget()
    return SearchBudget(
        base=max(0, int(raw.get("used") or 0)),
        queries=[str(item) for item in raw.get("queries") or [] if str(item).strip()],
        resumed_count=max(0, int(raw.get("resumed_count") or 0)) + 1,
        resumed_by=int(raw["resumed_by"]) if raw.get("resumed_by") is not None else None,
    )


async def record_budget(run: Any, budget: SearchBudget) -> None:
    """把额度状态写进助手消息 context 并立刻落库（刷新后卡片据此还原）。"""
    run.assistant_context[SEARCH_BUDGET_KEY] = budget.payload()
    await run_sync(
        update_message_context,
        run.assistant_message_id,
        dict(run.assistant_context),
        factory=run.factory,
    )


async def pause_with_summary(
    run: Any, messages: list[dict[str, Any]], budget: SearchBudget
) -> AsyncGenerator[str, None]:
    """额度用尽后的收尾：先补一段无工具的阶段性总结，再下发 ``budget_paused``。

    总结**失败不能把一条完整回答降级成错误**：额度用尽是正常产品状态，这里吞掉异常
    只记日志，暂停卡片照常出现（用户至少知道"搜索停在这里了"）。
    """
    # 尚未执行的这次工具调用不能留在请求里：多数服务商要求 tool_calls 必须配齐
    # tool 结果，留下它会让这次"无工具"调用在协议层就失败。
    if messages and messages[-1].get("tool_calls"):
        messages.pop()
    messages.append(
        {
            "role": "user",
            "content": _STAGE_SUMMARY_NOTE.format(used=budget.used, limit=budget.limit),
        }
    )
    try:
        stream = run.provider.stream_chat_events(messages, None)
        try:
            async for delta in stream:
                if delta.text:
                    run.parts.append(delta.text)
                    yield format_sse({"type": "delta", "text": delta.text})
        finally:
            await stream.aclose()
        run.budget.record_round(run.provider)
    except Exception:  # noqa: BLE001 - 总结是增强项，不能改写本轮终态
        logger.warning("搜索额度暂停后的阶段性总结生成失败", exc_info=True)
    budget.paused = True
    payload = budget.payload()
    # 立刻落库：用户随时可能刷新页面，暂停卡片必须能从消息 context 还原。
    await record_budget(run, budget)
    yield format_sse({"type": "budget_paused", "budget": payload})


def resume_note(raw: dict[str, Any]) -> str:
    """「继续」时注入给模型的一段衔接说明：上一轮为什么停、已经查过什么、不要重复。"""
    used = int(raw.get("used") or 0)
    limit = int(raw.get("limit") or 0)
    queries = [str(item) for item in raw.get("queries") or [] if str(item).strip()]
    lines = [
        f"【继续搜索】上一条回答因联网搜索额度用完而暂停（已搜索 {used} 次，当时上限 {limit} 次）。"
    ]
    if queries:
        listed = "；".join(f"{index}. {query}" for index, query in enumerate(queries, start=1))
        lines.append(f"已经执行过的查询：{listed}。请**不要重复**这些查询。")
    else:
        lines.append("上一轮还没有执行过实际查询，请重新规划要查什么。")
    lines.append("请接着上一条回答继续，优先补查上面还缺的信息，并在结论后标注 [来源N]。")
    return "\n".join(lines)


__all__ = [
    "SEARCH_BUDGET_KEY",
    "SearchBudget",
    "budget_from_metadata",
    "effective_search_limit",
    "pause_with_summary",
    "record_budget",
    "resume_note",
    "search_query_of",
]
