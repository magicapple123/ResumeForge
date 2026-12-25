# SPDX-License-Identifier: Apache-2.0
"""求职助手一次回答的运行状态与轮次编排（T1 从回合主函数拆出）。

StreamRun 承载一次回答的全部可变状态；_open_stream_run 建运行状态；_run_rounds 下发
start 事件、装配 messages 并跑模型/工具轮循环；_finish_success 成功收尾；_finalize_run
是 4 个 except 分支的唯一收尾实现（差异由参数表达）。拆分是**纯搬家**：SSE 事件顺序、
落库终态、日志与固定文案逐字保持；assistant_stream_turns 只留公开入口、常量与 finally。
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncGenerator
from typing import Any

import anyio

from ...runtime.blocking import run_sync
from ...schemas.assistant import AssistantMessageCreate
from .. import settings_service
from ..assistant_limits import (
    get_max_tool_rounds,
    get_stream_budget_override,
    get_tool_result_max_chars,
)
from ..assistant_tools import policy as tool_policy
from ..assistant_tools.data_scope import get_enabled_scopes
from ..assistant_tools.tool_discovery import assemble_turn_tools, has_used_write_tool
from ..llm.base import BaseLLMProvider
from ..llm.tool_messages import assistant_tool_call_message
from ..mcp import dispatch as mcp_dispatch
from ..model_context_windows import configured_model_window
from ..settings_service import (
    get_llm_config,
    get_search_config,
    resolve_assistant_relaxed_mode,
)
from .assistant_context_policy import compact_turn_context
from .assistant_context_usage import connectors_text, conversation_after_compaction, turn_usage
from .assistant_persistence import (
    finish_assistant_message,
    format_sse,
    update_message_context,
)
from .assistant_plan_check import extract_plan_block, summarize_plan_steps, summarize_self_check
from .assistant_search_budget import (
    budget_from_metadata,
    effective_search_limit,
    pause_with_summary,
    record_budget,
)
from .assistant_service import current_user_message_parts, history_messages_for_model
from .assistant_stream_budget import AssistantStreamBudget
from .assistant_stream_finish import (
    finish_success as _finish_success,  # noqa: F401  (re-export：turns 与边界测试从本模块取)
)
from .assistant_stream_run_state import MAX_REASONING_CONTEXT_CHARS as MAX_REASONING_CONTEXT_CHARS
from .assistant_stream_run_state import StreamRun, _truncate_reasoning
from .assistant_system_prompt import build_system_prompt_parts
from .assistant_tool_budget import enforce_turn_tool_budget
from .assistant_tool_dispatch import round_tool_events
from .assistant_tool_exec import (
    begin_run_trace,
    close_run_trace,
    run_trace_payload,
)
from .memory_injection import injected_memories


def _open_stream_run(
    *,
    factory: Any,
    payload: AssistantMessageCreate,
    attachments: list[dict[str, Any]],
    provider: BaseLLMProvider,
    history: list[dict[str, Any]],
    context_blocks: list[str],
    context_metadata: dict[str, Any],
    user_message_id: int,
    assistant_message_id: int,
    generated_title: str,
    system_prompt: str,
    quoted: dict[str, Any] | None = None,
    conversation_id: int | None = None,
) -> StreamRun:
    """建运行状态（原主函数 try 之前的局部状态初始化段）。"""
    run = StreamRun(
        factory=factory,
        payload=payload,
        attachments=attachments,
        provider=provider,
        history=history,
        user_message_id=user_message_id,
        assistant_message_id=assistant_message_id,
        generated_title=generated_title,
        system_prompt=system_prompt,
        quoted=quoted,
        conversation_id=conversation_id,
    )
    run.metadata = dict(context_metadata)
    # ISSUE-017：续答/重新生成沿用本会话已发现的工具集合（从消息上下文种子恢复）。
    run.discovered_tools = list(run.metadata.get("discovered_tools") or [])
    run.model_context = list(context_blocks)
    # 助手这条消息的 context：思考内容与工具记录都挂在这里，供历史回看。
    # 用**同一个** dict 累积再整体写回——`update_message_context` 是整体替换而非合并，
    # 分开写会把先写进去的字段冲掉。
    # T24：技能记录不再挂在助手消息上——技能属于**用户那条消息**（context.skills），
    # 助手 context 只描述"它做了什么"，不再读旧的对话级关联表。
    # RF-14 §2.1.b/§2.2/§2.5：整链预算与用量遥测的协调器（assistant_budget）。
    # 预算秒数**请求开始时读一次** DB 覆盖值（设置页可改）；用户没设过就是 None，
    # 由协调器回落到 config 的部署默认（1800 秒），不把部署侧配置顶掉。
    with factory() as db:
        budget_override = get_stream_budget_override(db)
    run.budget = AssistantStreamBudget(stream_budget_seconds=budget_override)
    # T21 运行轨迹：进程内记录，收尾把白名单视图写进助手消息 context（JSON 列，零迁移）。
    run.trace = begin_run_trace(provider, assistant_message_id, conversation_id)
    # 活预算硬墙钟接线（审计 PR-07-3）：provider 的每次传输尝试以整链剩余预算做
    # asyncio.timeout 上限——首字前静默、只发心跳帧的流也会被硬切；finally 复位。
    provider.request_budget = run.budget.operation_budget
    # T11 读轴覆盖：请求级放宽模式，finally 里用 token 复位，不能跨请求泄漏。
    run.override_token = settings_service.set_runtime_relaxed_override(payload.relaxed_mode)
    return run


async def _run_rounds(run: StreamRun) -> AsyncGenerator[str, None]:
    """下发 start 事件、装配 messages/上下文用量，再跑模型轮次与工具调用循环。"""
    # patch 锚点：既有测试 monkeypatch 的是 assistant_stream_turns.truncate_tool_result；
    # 运行期从原模块取，直接绑定到本模块会让注入静默失效（用例仍绿，但守的东西没了）。
    from .assistant_stream_turns import truncate_tool_result

    yield format_sse(
        {
            "type": "start",
            "user_message_id": run.user_message_id,
            "assistant_message_id": run.assistant_message_id,
            "conversation_title": run.generated_title,
            # T29：回显**实际解析到**的简历引用（用户可能同时发了 `resume_id` 与
            # `resume_ref`，也可能 ref 是旧写法 `r:12`）——客户端据此显示/校正 chip，
            # 不必自己再猜一次"我发出去的到底指了哪一份"。没选简历时是 None。
            "resume_ref": run.metadata.get("resume_ref") or None,
        }
    )
    # 历史与当前消息各算一次、两处复用：拼进 ``messages`` 的内容与「对话消息」桶
    # 计量的内容必须是同一份，否则面板上的数字和真正发出去的东西会对不上。
    history_messages = history_messages_for_model(run.history)
    # 需求 #5 A1：当前用户消息里混着技能提示词、显式上下文与附件——它们各自有桶，
    # 「对话消息」桶只能算用户自己写的正文与引用，否则同一段字会被算两遍。
    user_message, user_bare_text = current_user_message_parts(
        run.payload.content,
        run.attachments,
        run.model_context,
        run.quoted,
        # T24：本条消息勾选的技能提示词（prepare 阶段已写进 metadata）；只拼一次。
        str(run.metadata.get("skill_prompt") or ""),
    )
    messages: list[dict[str, Any]] = [{"role": "system", "content": run.system_prompt}]
    messages.extend(history_messages)
    messages.append(user_message)
    # 需求 #6「上下文用量」：按**构造**分桶，不解析最终 messages。与轮次无关的三段
    # （系统提示词 / 技能 / 连接器）先算好；每轮只重算"工具"桶——工具 schema 在同一
    # 轮里不变，工具结果随工具调用累积。
    with run.factory() as db:
        prompt_parts = build_system_prompt_parts(
            db,
            relaxed=resolve_assistant_relaxed_mode(db, run.payload.relaxed_mode),
            conversation_id=run.conversation_id,
            client_context=run.payload.client_context,
        )
        # 百分比分母：当前生效模型的上下文窗口。优先用 provider 带的那份配置；测试
        # 替身或自定义 provider 没有它时回落到设置里的当前生效配置——与 api 层建
        # provider 用的是同一个 get_llm_config，两处取到的不会是两个值。
        config = getattr(run.provider, "config", None) or get_llm_config(db)
        window = configured_model_window(config)
        window_tokens = window.tokens
        # T23：本轮真正注入的记忆（id + 内容快照）写进助手消息的 context，供消息下方
        # 一行「参考了 N 条记忆」展开。与注入走同一个 injected_memories，口径一致。
        try:
            run.assistant_context["memories"] = [
                {"id": item.id, "kind": item.kind, "value": item.value}
                for item in injected_memories(db, run.conversation_id)
            ]
        except Exception:  # noqa: BLE001 - 追溯信息失败不能挡住这一轮回答
            run.assistant_context["memories"] = []
    # 连接器及 MCP 桶 = 界面上下文块 + 项目上下文块 + 附件文本（没有文本就跳过）。
    connectors_source = connectors_text(prompt_parts["client"], run.model_context, run.attachments)
    # 「对话消息」桶 = 历史 + 当前用户消息的**裸文本**（正文与引用上文）。压缩会改写
    # 历史（摘要块 / 占位），所以用同一个函数按当下这份 messages 取数。
    conversation_source = conversation_after_compaction(messages, bare_user_text=user_bare_text)

    # 工具里搜到的来源合并展示，按 URL 去重。
    collected_sources: list[dict[str, Any]] = list(run.metadata.get("sources") or [])
    seen_source_urls = {str(item.get("url", "")) for item in collected_sources}
    # 搜索额度：上限 = min(全局设置, 工具轮次上限 - 2)，**每轮重读**；「继续」过的消息
    # 从 context.search_budget 接着数（base），已用次数不会清零。
    search_budget = budget_from_metadata(run.metadata)
    # 种子只用于恢复计数：留着会被「来源回写」带到用户消息的 context 上（前端会当成
    # 又一条暂停消息）。暂停后的真实状态由 assistant_context 重新写入助手消息。
    run.metadata.pop("search_budget", None)
    # token 估算遥测（RF-14 §2.5）：组装完 messages 后估算，只进 estimated_* 遥测字段。
    run.budget.estimate_prompt_tokens(messages)
    # 轮次上限**逐轮重读**（需求 #5）：用户生成途中把它改小，下一轮立刻按新值收尾。
    rounds_run = 0
    hit_round_limit = False
    while True:
        # RF-14 §2.1.b 检查点 1：每轮工具循环开始——到期就不发起新一轮模型调用。
        run.budget.check()
        # RF-01：每轮重建执行上下文并重读设置——请求显式覆盖的 relaxed_mode 优先，
        # 否则读全局设置；流中途改全局后下一轮立即生效（撤销不依赖模型自觉，也不依赖
        # 请求开始时的旧快照）。下发集合与执行白名单同源（policy）。
        with run.factory() as db:
            rounds_allowed = get_max_tool_rounds(db)
            # 搜索额度与轮次同一个读口、同样每轮重读；base 是「继续」前已用掉的次数。
            search_budget.limit = search_budget.base + effective_search_limit(db, rounds_allowed)
            # 详册 #5 的 5.3 L1：单条工具结果上限。与轮次同一个读口，设置页改完
            # 下一轮就生效；0 = 不限。
            tool_result_limit = get_tool_result_max_chars(db)
            # 助手「数据范围」：与轮次上限同一个读口——用户中途关掉某个范围，下一轮
            # 工具列表里就不会再出现它（撤销不依赖模型自觉，也不依赖请求开始时的快照）。
            data_scopes = get_enabled_scopes(db)
            relaxed_now = resolve_assistant_relaxed_mode(db, run.payload.relaxed_mode)
            search_config_now = get_search_config(db)
            fetch_pages_now = search_config_now.fetch_pages
            max_results_now = search_config_now.max_results
        if rounds_run >= rounds_allowed:
            hit_round_limit = True
            break
        rounds_run += 1
        ctx = tool_policy.build_context(
            web_search=run.payload.web_search,
            fetch_pages=fetch_pages_now,
            max_results=max_results_now,
            relaxed=relaxed_now,
            writable=run.payload.allow_write,
            scopes=data_scopes,
        )
        # ISSUE-017 工具按需装配：常驻核心 + 本轮已发现工具；其余内置/MCP 工具由
        # search_tools → load_tool_schema 按需加载。写工具按需规则在 assemble 末尾统一过。
        # W18 P1-1：本 run 内模型显式 load_tool_schema 加载过的写工具本轮豁免剔除
        # （run.tool_records 只累计本次用户消息 run，跨轮不携带）。
        loaded_this_run = [
            name
            for record in run.tool_records
            if record.get("name") == "load_tool_schema"
            for name in (record.get("discovered_tools") or [])
        ]
        tools = assemble_turn_tools(
            ctx=ctx,
            factory=run.factory,
            discovered=run.discovered_tools,
            latest_user_text=run.payload.content or "",
            relaxed=relaxed_now,
            session_used_writes=has_used_write_tool(run.tool_records),
            loaded_writes=loaded_this_run,
        )
        # L-15b：被字符预算挡下的 MCP 工具数；只在 >0 时随用量回传，旧客户端/旧断言
        # 不多出一个 0 字段。面板在 tools 桶旁据此如实提示。
        mcp_omitted_tools = int(mcp_dispatch.mcp_tool_report(run.factory)["omitted"])
        # 需求 #5 C2：本轮工具结果累计超预算时，从最旧的**只读**结果开始遮蔽（写工具
        # 的结果是"我刚改了什么"的证据，不裁）。放在计量之前，面板与真正发出去的一致。
        messages, _masked = enforce_turn_tool_budget(messages)
        # #6：本轮上下文用量（估算）。`messages` 与 `tools` 都定下来了才计量——
        # 每轮算一次，绝不在每个 delta 里重算（工具 schema 是最大的静态块）。
        context_usage = turn_usage(
            prompt_parts=prompt_parts,
            connectors_source=connectors_source,
            conversation_source=conversation_source,
            tools=tools,
            messages=messages,
            window_tokens=window_tokens,
            usage_actual=run.budget.last_prompt_tokens,
            # 消息级技能提示词属于「技能」桶：它拼在当前用户消息前面，不传就会随整条
            # 消息被算进「对话」桶，技能段恒为 0（#5 A1 一并修掉）。
            skill_prompt=str(run.metadata.get("skill_prompt") or ""),
        )
        if mcp_omitted_tools > 0:
            context_usage["mcp_omitted_tools"] = mcp_omitted_tools
        messages, compaction_flags, context_usage = await compact_turn_context(
            messages,
            usage=context_usage,
            window=window,
            threshold_tokens=run.payload.compaction_threshold_tokens,
            history=run.history,
            history_count=len(history_messages),
            factory=run.factory,
            conversation_id=run.conversation_id,
            provider=run.provider,
            # 压缩后要按压缩后的 messages 重算「工具」桶：schema 不变、结果可能被遮蔽。
            tools=tools,
            bare_user_text=user_bare_text,
        )
        run.assistant_context["context_usage"] = {
            key: value for key, value in context_usage.items() if not key.endswith("trigger_tokens")
        }
        yield format_sse({"type": "context_usage", "usage": context_usage})
        if compaction_flags.get("failed"):
            run.assistant_context["compaction_failed"] = True
        # 面板上的「对话消息」桶按**真正发出去的**那份算：压缩后它变小了，数字要跟着变。
        conversation_source = conversation_after_compaction(messages, bare_user_text=user_bare_text)
        calls: list[dict[str, Any]] = []
        round_reasoning: list[str] = []
        round_text: list[str] = []
        # aclosing 纪律（审计 PR-07-4）：取消/超时/异常路径也显式关闭 provider 流
        # ——provider 的 finally 才能写 last_usage、response 才能及时关闭。
        model_stream = run.provider.stream_chat_events(messages, tools)
        try:
            async for delta in model_stream:
                # RF-14 §2.1.b 检查点 3：每个 delta 之后——到期就在下一边界收尾。
                run.budget.check()
                if delta.text:
                    run.parts.append(delta.text)
                    round_text.append(delta.text)
                    yield format_sse({"type": "delta", "text": delta.text})
                if delta.reasoning:
                    # 思考单独下发、存档，不混入正文；工具续轮是否回传由协议适配决定。
                    run.reasoning_parts.append(delta.reasoning)
                    round_reasoning.append(delta.reasoning)
                    yield format_sse({"type": "reasoning", "text": delta.reasoning})
                if delta.tool_calls:
                    calls.extend(delta.tool_calls)
        finally:
            await model_stream.aclose()
        # §2.2：各轮用量——provider 只保留最后一次调用，跨轮累计在 budget 里做。
        run.budget.record_round(run.provider)
        if round_reasoning:
            # 把"到目前为止的全部思考"写进 context 并立刻落库，这样即使这一轮之后
            # 流被中断，已经产生的思考历史回看仍能看到。
            stored, truncated = _truncate_reasoning("".join(run.reasoning_parts))
            run.assistant_context["reasoning"] = stored
            if truncated:
                run.assistant_context["reasoning_truncated"] = True
            await run_sync(
                update_message_context,
                run.assistant_message_id,
                dict(run.assistant_context),
                factory=run.factory,
            )
        # Q-40：首轮正文里的结构化计划块落进 context（计划在同一条消息流里展示，
        # 用户可回复修订；这里只做识别与留存，不弹确认窗）。
        if rounds_run == 1:
            plan_block = extract_plan_block("".join(round_text))
            if plan_block:
                run.assistant_context["plan"] = plan_block
                # 第 10 项：计划与执行记录按顺序对齐；此刻还没有工具记录，第一步显示「进行中」。
                run.assistant_context["plan_steps"] = summarize_plan_steps(
                    plan_block, [], finished=False
                )
        if not calls:
            break

        # 把助手的这次调用原样回填进消息，模型才能把结果对上号。
        messages.append(
            assistant_tool_call_message(
                getattr(run.provider, "config", None), calls, "".join(round_reasoning)
            )
        )
        # 只读并发（上限 4），写工具与 apply_start 串行；轨迹/消息回填按模型原顺序。
        async for payload in round_tool_events(
            run,
            calls,
            ctx,
            messages=messages,
            search_budget=search_budget,
            seen_source_urls=seen_source_urls,
            collected_sources=collected_sources,
            tool_result_limit=tool_result_limit,
            truncate_tool_result=truncate_tool_result,
        ):
            yield format_sse(payload)
        # ISSUE-017：合并本轮 load_tool_schema 回执的已发现工具；落进消息上下文元数据，
        # 续答/重新生成从这里种子恢复。
        for record in run.tool_records:
            for name in record.get("discovered_tools") or []:
                if name not in run.discovered_tools:
                    run.discovered_tools.append(name)
        run.metadata["discovered_tools"] = list(run.discovered_tools)
        # 落进助手消息上下文，下一轮续答从这里种子恢复（收尾随 assistant_context 落库）。
        run.assistant_context["discovered_tools"] = list(run.discovered_tools)
        # 工具记录属于**助手这条消息**：它描述的是助手做了什么，历史回看时挂在
        # 助手回复下最自然（来源则属于用户那条消息，见上面的来源分支）。
        run.assistant_context["tool_calls"] = run.tool_records
        # Q-40：自检汇总（步数 + 空结果工具）。对照原始请求的结论由模型写出，这里只落
        # 可核对的结构化事实；空结果必须重试或明说"没查到"，不许静默继续。
        run.assistant_context["self_check"] = summarize_self_check(run.tool_records)
        if run.assistant_context.get("plan"):
            run.assistant_context["plan_steps"] = summarize_plan_steps(
                str(run.assistant_context["plan"]), run.tool_records, finished=False
            )
        run.assistant_context["run_trace"] = run_trace_payload(run.trace)
        await run_sync(
            update_message_context,
            run.assistant_message_id,
            dict(run.assistant_context),
            factory=run.factory,
        )
        if search_budget.paused:
            break
    if search_budget.paused:
        # 暂停：补一段无工具的阶段性总结，并在 done 前下发 budget_paused。
        async for event in pause_with_summary(run, messages, search_budget):
            yield event
    elif search_budget.used:
        # 「继续」后正常答完：也把用了几次记下来，卡片据此显示「已搜索 N 次」。
        await record_budget(run, search_budget)
    if hit_round_limit:
        # 到达轮次上限：停止继续调用工具，让用户看到已经做了什么，并由前端给一个
        # 「继续」入口（复用现有发送链路，不新开端点）。
        run.parts.append(
            f"\n\n（已经连续执行了 {rounds_run} 轮工具调用，为避免失控先停在这里，"
            "你可以点「继续」或继续追问。）"
        )
        yield format_sse({"type": "round_limit", "rounds": rounds_run})


# `_finish_success`（成功收尾：来源映射落库、空回复兜底、usage 汇总、done 事件）
# 已拆到 `assistant_stream_finish.py`；这里保留别名，`assistant_stream_turns` 与边界
# 测试的 import / monkeypatch 锚点路径不变。


async def _finalize_run(
    run: StreamRun,
    status: str,
    *,
    error_event: dict[str, Any] | None = None,
    usage_finish_reason: str | None = None,
    rereraise: bool = False,
) -> AsyncGenerator[str, None]:
    """4 个 except 分支的唯一收尾实现（差异只有 status / 文案 / 是否 re-raise）。

    顺序与旧代码逐行一致：关轨迹 → 记最后一轮 usage → 汇总用量 → 消息终态 → 可选 error
    事件。status 兼作轨迹口径（cancelled 之外一律 failed）；error_event 为 None 表示该
    路径没有 SSE 事件可发（用户取消）。
    """
    trace_status = "cancelled" if status == "cancelled" else "failed"
    # 终态落库必须**扛住取消**：这段原本是同步执行（天然不可打断），搬进 worker 之后
    # 就多了一个 await 点，客户端断开时可能还没写就抛 CancelledError，留下永远 pending
    # 的消息。shield 让这几步跑完；取消在退出作用域后照常抛出。
    with anyio.CancelScope(shield=True):
        await run_sync(
            close_run_trace,
            run.trace,
            run.assistant_context,
            run.assistant_message_id,
            run.factory,
            trace_status,
        )
        # 失败路径也收集最后一轮 usage（PR-07-6）：轮循环的 record_round 因异常被跳过，
        # provider 的 last_usage 在上面的 aclose finally 里已写好。能拿到多少算多少。
        run.budget.record_round(run.provider)
        # 第 10 项：中断/失败时计划也定版——没跑到的步骤显示「待执行」，失败那步显示失败。
        if run.assistant_context.get("plan"):
            run.assistant_context["plan_steps"] = summarize_plan_steps(
                str(run.assistant_context["plan"]), run.tool_records, finished=True
            )
            await run_sync(
                update_message_context,
                run.assistant_message_id,
                dict(run.assistant_context),
                factory=run.factory,
            )
        usage_payload = run.budget.usage_summary(
            provider=run.provider, finish_reason=usage_finish_reason
        )
        # 用户取消没有 SSE 事件可发（旧实现只落库）；固定文案与旧实现逐字一致。
        error_text = (error_event or {}).get("message") or "回复已中断"
        await run_sync(
            finish_assistant_message,
            run.assistant_message_id,
            content="".join(run.parts),
            status=status,
            error=error_text,
            factory=run.factory,
            usage=usage_payload,
        )
    if error_event is not None:
        yield format_sse(error_event)
    if rereraise:
        raise asyncio.CancelledError()
