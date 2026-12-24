# SPDX-License-Identifier: Apache-2.0
"""流式回答的成功收尾（从 `assistant_stream_run` 拆出，纯搬家）。

`finish_success` 负责来源映射落库、空回复兜底、usage 汇总，最后下发 `done` 事件；
SSE 事件顺序、落库终态与固定文案逐字保持。

测试通过 monkeypatch `assistant_stream_run` 模块上的服务名来锚定调用（见
`tests/test_assistant_stream_boundary.py`），因此被 patch 的三个调用名在函数内从锚点
模块现取——沿用 `_run_rounds` 对 `truncate_tool_result` 的同一处理方式，不能在本模块
另存一份引用，否则 patch 会静默落空。
"""

from collections.abc import AsyncGenerator

from ...runtime.blocking import run_sync
from ..llm.base import LLMError
from .assistant_stream_run_state import StreamRun


async def finish_success(run: StreamRun) -> AsyncGenerator[str, None]:
    """成功收尾：来源映射落库、空回复兜底、usage 汇总，最后下发 done 事件。"""
    from . import assistant_stream_run as anchor

    update_message_context = anchor.update_message_context
    close_run_trace = anchor.close_run_trace
    finish_assistant_message = anchor.finish_assistant_message

    # 来源编号映射随助手这条消息一起落库：前端渲染正文里的 [来源N] 时按它解析，
    # 而不是拿"去重后的参考来源"下标去对——那会跳错来源。即使这轮没有工具调用/
    # 思考，只要工具搜到过来源，也要在结束前写回。
    run.assistant_context["source_map"] = run.numberer.mapping()
    # #7 来源归属：`sources` 原先只写在**用户**那条消息的 context 上（见
    # `assistant_stream_run` 的来源分支），刷新后来源面板会挂在提问一侧。这里在同一条
    # 助手消息上再写一份，与 `source_map` 同处落库；用户那条**保留**，作为断流 /
    # 搜索失败时前端兜底读取的副本（那时助手消息可能还没写到这里）。
    # `StreamRun` 生产路径总有 metadata；收尾边界单测用最小 SimpleNamespace 假 run，
    # 没有这个字段——用 getattr 兜底取空，有 metadata 时行为完全不变。
    metadata = getattr(run, "metadata", None) or {}
    run.assistant_context["sources"] = list(metadata.get("sources") or [])
    # ISSUE-017：已发现工具集合随助手消息上下文落库，下一轮续答/重新生成从这里种子恢复；
    # 本轮没有工具调用时流循环在无调用轮直接 break，也必须在这里写入。
    run.assistant_context["discovered_tools"] = list(getattr(run, "discovered_tools", []) or [])
    # 第 10 项：成功回答表示助手已完成它提出的计划；没有独立工具记录的步骤也要完成。
    # 工具异常与中断由 _finalize_run 收尾，那里保留失败步骤和未执行步骤的状态。
    if run.assistant_context.get("plan"):
        from .assistant_plan_check import summarize_plan_steps

        run.assistant_context["plan_steps"] = summarize_plan_steps(
            str(run.assistant_context["plan"]),
            run.tool_records,
            finished=True,
            succeeded=True,
        )
    await run_sync(
        update_message_context,
        run.assistant_message_id,
        dict(run.assistant_context),
        factory=run.factory,
    )

    content = "".join(run.parts)
    if not content.strip():
        if run.tool_records:
            # 只调了工具、没输出正文：把做过的事说清楚，而不是报错。
            content = "已完成：\n" + "\n".join(
                f"- {record['summary'] or record['name']}" for record in run.tool_records
            )
        else:
            raise LLMError("模型没有返回内容，请重试或更换模型")
    # 用量总口径（§2.2-5）：token 缺失是 null（「未知」）不是 0；estimated_* 只在
    # 估算开启时存在。
    usage_payload = run.budget.usage_summary(provider=run.provider)
    await run_sync(
        close_run_trace,
        run.trace,
        run.assistant_context,
        run.assistant_message_id,
        run.factory,
        status="ok",
    )
    saved = await run_sync(
        finish_assistant_message,
        run.assistant_message_id,
        content=content,
        status="complete",
        factory=run.factory,
        usage=usage_payload,
    )
    if saved is None:
        raise RuntimeError("assistant message disappeared")
    yield anchor.format_sse(
        {"type": "done", "message": saved.model_dump(mode="json"), "usage": usage_payload}
    )
