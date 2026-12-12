# SPDX-License-Identifier: Apache-2.0
"""公司调研的一次完整运行（Q-10 · #23 的前置下沉）。

原先整段编排写在 `api/research.py:research_company` 路由里。任务化要求"同一次调研"
既能被 HTTP 路由调用、也能被后台任务 handler 调用（`handle_research_run`），
所以先把它下沉成服务函数——**检索逻辑一行都没有重写**，只是把 `run_company_research_with`
的三段调用（准备 → 两条网络路 → 收尾）连同落库/历史装配搬到服务层：

1. ``load_research_runtime``：读搜索配置与 Key（worker 里做完就归还请求连接）；
2. ``run_company_research_with``：两条网络路（协程回到事件循环，可被跨线程取消打断）；
3. 收尾：记搜索用量 + 写知识库条目 + 留一条历史快照。**三步失败都不影响本次结果**：
   用户已经付过搜索费，不能因为落库出错就把整屏调研丢掉。

``progress`` 是可选进度回调 ``(pct, 文案)``：路由不传（HTTP 响应一次给完），后台任务
传 ``ctx.set_progress``，页头任务条就能显示"正在检索 / 正在写简报 / 正在保存"。
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from ...runtime.blocking import run_sync
from ...schemas.research import ResearchCompanyRequest
from ..session_scope import fresh_session
from .company_research import (
    ResearchRuntime,
    record_research_usage,
    run_company_research_with,
)
from .company_research_history import record_run
from .company_research_store import research_entry_summary, save_research_entry

logger = logging.getLogger(__name__)

#: 进度回调：``(0–100, 一句阶段说明)``。
ProgressFn = Callable[[int, str], None]


def _step(progress: ProgressFn | None, pct: int, message: str) -> None:
    if progress is not None:
        progress(pct, message)


def _write_research_side_effects(result: dict[str, Any], job_id: int | None) -> Any:
    """用量记账 + 知识库落库：自己开会话，整体作为一个工作单元在 worker 里跑。

    ``record_research_usage`` 与 ``save_research_entry`` 都只接受 Session，而调用点
    不再持有请求会话，所以这里用独立会话把两件事一起做完（同一次调研的两条副作用
    本来就该同生共死，分开开会话反而容易出现"记了用量没落库"）。
    """
    with fresh_session() as db:
        record_research_usage(db, result["brief"])
        return save_research_entry(db, result, job_id=job_id)


async def run_company_research(
    payload: ResearchCompanyRequest,
    runtime: ResearchRuntime,
    *,
    progress: ProgressFn | None = None,
) -> dict[str, Any]:
    """跑一次公司与岗位背景调研，返回 ``{cards, brief, sources, notes, deep, usage, …}``。

     ``brief.status == "failed"`` 表示联网简报没做出来（无 Key / 余额不足 / 超时），
    此时卡片仍然照常返回：A 路已经搜过的资料不该因为 B 路失败而丢掉。

    ``ValueError`` 表示输入不可用（公司名为空、文本超长），由调用方翻成 400 / 任务失败。
    """
    # 配置快照由调用方在 worker 里解好传进来（``load_research_runtime`` 会关掉请求
    # 会话）；本函数不接收 Session，否则 Session 会跟着 async 调用落到事件循环线程上。
    _step(progress, 20, "正在检索公司资料")
    result = await run_company_research_with(
        runtime,
        company=payload.company,
        role=payload.role,
        jd=payload.jd,
        deep=payload.deep,
        parts=tuple(payload.parts),
    )
    _step(progress, 75, "正在保存调研用量")
    # I-21：用量与知识库落库一起做，自己开会话、在 worker 线程内完成。
    # 落库失败不影响本次结果：用户已经付过搜索费，不能因为写知识库出错就把整屏
    # 调研丢掉（用量记账同为增强项，失败只记日志）。
    _step(progress, 85, "正在写入知识库")
    try:
        entry = await run_sync(_write_research_side_effects, result, payload.job_id)
    except Exception:  # noqa: BLE001 - 落库是增强项
        logger.warning("调研结果落库失败 company=%r", payload.company, exc_info=True)
        entry = None
    # T07：每次调研各留一条历史（知识库仍原地覆盖）。``record_run`` 自己开会话、
    # 自己提交，这里的 try 只是第二道保险——历史写不进去不该让 200 变成 502。
    try:
        await run_sync(
            record_run,
            None,
            result=result,
            company_raw=payload.company,
            jd=payload.jd,
            job_id=payload.job_id,
            knowledge_entry_id=entry.id if entry is not None else None,
        )
    except Exception:  # noqa: BLE001 - 历史是增强项
        logger.warning("调研历史记录失败 company=%r", payload.company, exc_info=True)
    result["knowledge_entry"] = research_entry_summary(entry)
    _step(progress, 95, "调研结果已就绪")
    return result


__all__ = ["ProgressFn", "run_company_research"]
