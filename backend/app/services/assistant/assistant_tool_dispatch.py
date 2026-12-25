# SPDX-License-Identifier: Apache-2.0
"""一轮工具调用的并发分组、串行纪律与结果回填（Q-39 / Q-41）。

分组规则：

- **只读工具**在一个 ``asyncio.gather`` 里并发，并发上限 ``READ_TOOL_CONCURRENCY``；
- **写工具**（含唯一外部副作用 ``apply_start``）一律串行：同一会话两个写工具不得交错
  （写操作依赖读到的旧值是常见竞态源），``apply_start`` 永不并发化；
- 轨迹与消息回填都按模型给出的 ``tool_calls`` 原顺序，不按完成顺序——并发只改变
  执行时序，不改变记录先后。

失败分级与退避在 ``tool_failure_classify``：可重试才退避，次数有上限；不可重试
直接返回并打标记。本模块不自动换工具。
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator, Sequence
from typing import Any

from ...runtime.blocking import run_sync
from ..assistant_run_trace import utcnow
from ..assistant_tools import get_tool, tool_writes
from ..assistant_tools import policy as tool_policy
from .assistant_persistence import update_message_context
from .assistant_tool_exec import (
    is_web_search,
    record_run_trace_step,
    run_tool_call,
)
from .tool_failure_classify import (
    TOOL_MAX_RETRIES,
    backoff_seconds,
    classify_tool_failure,
    retryable_marker,
)

#: 只读工具的并发上限。显式常量，不散在表达式里——避免"30 轮 × N 并发"把 provider
# 限流打满；调大前先确认下游配额。
READ_TOOL_CONCURRENCY = 4
#: 轨迹批次号：只读并发批 / 写工具串行批。
BATCH_READ = 0
BATCH_WRITE = 1


def call_name(call: dict[str, Any]) -> str:
    return str((call.get("function") or {}).get("name") or "")


def is_write_call(call: dict[str, Any]) -> bool:
    """是否写工具（未注册工具按只读处理；``apply_start`` 在注册表内标 writes）。"""
    return tool_writes(call_name(call))


#: 工具入参声明里出现这些字段才认为它支持分页/筛选重读（W18 QA-3）。
_PAGINATION_PARAMS = frozenset(
    {"page", "page_size", "limit", "offset", "cursor", "before", "after", "query", "keyword"}
)


def supports_pagination(name: str) -> bool:
    """按工具真实入参 schema 判断截断提示能否建议「用分页/筛选参数重读」。"""
    tool = get_tool(name)
    if tool is None:
        return False
    properties = (tool.parameters or {}).get("properties") or {}
    return any(key in properties for key in _PAGINATION_PARAMS)


async def _execute_with_retry(
    run: Any,
    call: dict[str, Any],
    ctx: tool_policy.ToolExecutionContext,
    *,
    conversation_id: int | None,
    message_id: int | None,
) -> tuple[dict[str, Any], Any]:
    """执行一次工具调用；失败按分级结果做有限退避重试。

    返回 ``(record, started_at)``。record 上补 ``retryable`` / ``retries`` 字段：
    不可重试的错误一次都不重试；可重试的最多 ``TOOL_MAX_RETRIES`` 次，退避表外
    不再补。预算检查点在每次发起前过一遍（RF-14 §2.1.b 检查点 2）。
    """
    attempt = 0
    last_retryable: bool | None = None
    while True:
        run.budget.check()
        started = utcnow()
        record = await run_tool_call(
            call,
            run.numberer,
            run.factory,
            ctx,
            conversation_id=conversation_id,
            message_id=message_id,
        )
        if record["ok"]:
            # 重试后成功也要保留分级与次数，便于轨迹复盘"这一步是否吃过退避"。
            record["retryable"] = last_retryable
            record["retries"] = attempt
            return record, started
        outcome = classify_tool_failure(record.get("error") or "")
        record["retryable"] = outcome["retryable"]
        record["retries"] = attempt
        last_retryable = outcome["retryable"]
        if not outcome["retryable"] or attempt >= TOOL_MAX_RETRIES:
            return record, started
        await asyncio.sleep(backoff_seconds(attempt))
        attempt += 1


async def execute_round_calls(
    run: Any,
    calls: Sequence[dict[str, Any]],
    ctx: tool_policy.ToolExecutionContext,
    *,
    conversation_id: int | None,
    message_id: int | None,
) -> tuple[list[dict[str, Any]], list[BaseException]]:
    """按 ``calls`` 原顺序返回执行描述与被挡异常。

    返回 ``(ordered, blocked)``：每个 ``ordered`` 元素为
    ``{"record", "started", "batch", "batch_index", "blocked"}``；``blocked`` 为
    该调用在发起前被预算检查点挡下的异常（``None`` 表示已发起）。只读批先并发
    跑完，写批再逐条串行；描述列表的次序与模型给出的 ``tool_calls`` 完全一致。

    预算是协作式中止：同批已经在跑的工具让它跑完，已完成的记录照常回填；一个调用
    被检查点挡下不能连带丢弃同批其它结果（``gather(..., return_exceptions=True)``）。
    """
    descriptors: list[tuple[str, int]] = []
    read_calls: list[dict[str, Any]] = []
    write_calls: list[dict[str, Any]] = []
    for call in calls:
        if is_write_call(call):
            descriptors.append(("write", len(write_calls)))
            write_calls.append(call)
        else:
            descriptors.append(("read", len(read_calls)))
            read_calls.append(call)

    semaphore = asyncio.Semaphore(READ_TOOL_CONCURRENCY)

    async def _run_read(index: int, call: dict[str, Any]) -> tuple[dict[str, Any], Any]:
        # 信号量只卡只读并发度；写工具不进这个协程，从结构上保证写-写不并发
        # （写批在下面逐条 await）。
        async with semaphore:
            return await _execute_with_retry(
                run, call, ctx, conversation_id=conversation_id, message_id=message_id
            )

    # return_exceptions=True：被预算检查点挡下的调用不丢弃同批已完成的只读结果。
    read_results = await asyncio.gather(
        *[_run_read(index, call) for index, call in enumerate(read_calls)],
        return_exceptions=True,
    )
    write_results: list[Any] = []
    for call in write_calls:
        # 写工具串行：前一条落库/提案返回后再发起下一条，杜绝两个写工具交错。
        # 预算到期挡下当前写工具后，后续写工具也不再发起（协作式中止）。
        try:
            write_results.append(
                await _execute_with_retry(
                    run, call, ctx, conversation_id=conversation_id, message_id=message_id
                )
            )
        except BaseException as exc:  # noqa: BLE001 - 收集后由调用方按预算收尾重抛
            write_results.append(exc)

    ordered: list[dict[str, Any]] = []
    blocked: list[BaseException] = []
    for kind, index in descriptors:
        res = read_results[index] if kind == "read" else write_results[index]
        if isinstance(res, BaseException):
            blocked.append(res)
            ordered.append(
                {
                    "record": None,
                    "started": None,
                    "batch": BATCH_READ if kind == "read" else BATCH_WRITE,
                    "batch_index": index,
                    "blocked": res,
                }
            )
            continue
        record, started = res
        ordered.append(
            {
                "record": record,
                "started": started,
                "batch": BATCH_READ if kind == "read" else BATCH_WRITE,
                "batch_index": index,
                "blocked": None,
            }
        )
    return ordered, blocked


async def round_tool_events(
    run: Any,
    calls: Sequence[dict[str, Any]],
    ctx: tool_policy.ToolExecutionContext,
    *,
    messages: list[dict[str, Any]],
    search_budget: Any,
    seen_source_urls: set[str],
    collected_sources: list[dict[str, Any]],
    tool_result_limit: int,
    truncate_tool_result: Any,
) -> AsyncGenerator[dict[str, Any], None]:
    """执行本轮工具调用，按原顺序回填消息并产出 SSE 事件负载。

    搜索额度前置被挡时只置 ``paused``、不执行任何调用（保持原行为：不塞假工具结果）。
    每个产出的负载由编排层统一 ``format_sse``；来源回写与提案事件也在这里发出。
    """
    blocked_by_budget = any(is_web_search(call) and search_budget.blocks_search() for call in calls)
    if blocked_by_budget:
        search_budget.paused = True
        return
    for call in calls:
        if is_web_search(call):
            search_budget.record_search(call)

    executed, blocked = await execute_round_calls(
        run,
        calls,
        ctx,
        conversation_id=run.conversation_id,
        message_id=run.assistant_message_id,
    )
    for call, item in zip(calls, executed, strict=False):
        if item["blocked"] is not None:
            # 预算到期、该调用未发起：不落记录、不发工具事件。同批已完成的结果照常回填。
            continue
        record = item["record"]
        record_run_trace_step(
            run.trace,
            record,
            ctx,
            item["started"],
            run.provider,
            batch=item["batch"],
            batch_index=item["batch_index"],
        )
        run.tool_records.append(record)
        tool_content = truncate_tool_result(
            record["result_text"],
            tool_result_limit,
            supports_pagination=supports_pagination(str(record.get("name") or "")),
        )
        if record.get("retryable") is False:
            # 不可重试的错误明说止损口径，避免模型对权限/参数类错误反复重试。
            tool_content = f"{tool_content}\n{retryable_marker(False)}"
        messages.append(
            {
                "role": "tool",
                "tool_call_id": call.get("id") or "",
                "content": tool_content,
            }
        )
        yield {
            "type": "tool",
            "name": record["name"],
            "arguments": record["arguments"],
            # #13C：参数的安全投影（白名单键带值）。前端工具卡展开后只渲染这份。
            "args_preview": record.get("args_preview") or [],
            # #13D：简历文档写操作的 diff / 撤销入口；没有就是 null。
            "preview": record.get("preview"),
            # Q-30：生成文件的白名单投影（id/文件名/格式/大小/raw 链接）。
            "file": record.get("file"),
            "summary": record["summary"],
            "link": record["link"],
            "ok": record["ok"],
            "error": record["error"],
            # 透传"是否真的改了数据"：前端折叠标题要用它写「改动了 N 项」。
            "changed": record["changed"],
            # Q-41：本次失败是否可重试（成功为 None；不可重试带明确标记）。
            "retryable": record.get("retryable"),
        }
        if record.get("proposal"):
            # RF-01：写入提案单独成事件，前端渲染确认卡片；批准/拒绝走 REST。
            yield {"type": "write_proposal", "proposal": record["proposal"]}
        new_sources = [
            item
            for item in record.get("sources") or []
            if str(item.get("url", "")) not in seen_source_urls
        ]
        if new_sources:
            for item in new_sources:
                seen_source_urls.add(str(item.get("url", "")))
            collected_sources.extend(new_sources)
            run.metadata["sources"] = collected_sources
            # 来源属于用户那条消息：它说明"这次回答参考了哪些公开来源"。
            await run_sync(
                update_message_context,
                run.user_message_id,
                run.metadata,
                factory=run.factory,
            )
            yield {
                "type": "sources",
                "sources": collected_sources,
                "source_map": run.numberer.mapping(),
                "error": "",
            }

    # 已完成的工具事件下发完后，再把首个预算到期异常交给流收尾（error 事件记
    # budget_exhausted）；不在中途打断在跑的工具，也不丢弃已回填的结果。
    if blocked:
        raise blocked[0]


__all__ = [
    "BATCH_READ",
    "BATCH_WRITE",
    "READ_TOOL_CONCURRENCY",
    "call_name",
    "execute_round_calls",
    "is_write_call",
    "round_tool_events",
]
