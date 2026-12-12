# SPDX-License-Identifier: Apache-2.0
"""内置 AI 任务执行体（``kind → handler``）。

两个 handler，代表两种形态：

- :func:`handle_job_match` —— **自跑**型：模型调用在本任务线程里发起、可被取消打断，
  结果写回业务表（``apply_service.persist_match``）。这是本轮把「单条岗位适配」从
  "请求-响应一体"（连接一断就白跑、且完全没有取消入口）改成任务化的落点。
- :func:`handle_resume_generate` —— **监管**型：简历生成已有成熟的
  ``resume_generate_task`` + ``ResumeGenerateRunner``（含终态原子仲裁、快照冻结、
  预算与用量日志），本 handler 不复制那条链路，只跟随既有任务并映射成统一状态。
  取消时**顺手取消底层任务**——否则前端显示"已取消"而后端还在烧 token，
  这正是"取消只是改状态"的典型症状。

下一轮接入岗位解读 / 风险扫描 / AI 改写 / 网申填写时，只需在本文件加一个 handler 并在
末尾 ``register_ai_task_handler`` 一行，**API 层与前端登记表都不用改**。

（本轮已按这条路线接完那四个入口，实现放在 ``ai_task_handlers_ai_entries.py``：
它们是同一种"自跑"形态，各占五六十行，与本文件里的两个范本放一起会顶过 500 行预算。）
"""

from __future__ import annotations

import logging
from typing import Any

from ..models.ai_task import (
    AI_TASK_KIND_JOB_MATCH,
    AI_TASK_KIND_RAG_WARMUP,
    AI_TASK_KIND_RESUME_GENERATE,
)
from ..models.job import Job
from ..models.resume import (
    GENERATE_STATUS_CANCELLED,
    GENERATE_STATUS_COMPLETED,
    GENERATE_STATUS_FAILED,
    ResumeGenerateTask,
)
from ..services import trash
from ..services.apply import apply_service
from ..services.job.job_match import (
    analyze_match_with_retry,
    job_payload,
    local_match_result,
)
from ..services.job.job_match_context import match_source_texts, profile_is_empty
from ..services.job.job_match_sources import match_source_snapshot, source_matches
from ..services.llm import create_provider
from ..services.llm.client_pool import aclose_clients_for_current_loop
from ..services.settings_service import get_llm_config
from .ai_task_registry import (
    AiTaskCanceled,
    AiTaskHandlerError,
    handler_payload_field,
    register_ai_task_handler,
)

logger = logging.getLogger(__name__)

#: 监管型 handler 的轮询间隔（秒）。0.4s 与前端 1.5s 轮询叠加后仍足够跟手，
#: 又不至于把 SQLite 读炸。
_WATCH_INTERVAL_SECONDS = 0.4
#: 每接收多少字符推进一格进度。模型输出总长未知（**不是**百分比），
#: 这里只给出一个"在动"的渐近刻度，且封顶 95——真到 100 由终态落库时写。
_RESUME_CHARS_PER_PERCENT = 200
_RESUME_PROGRESS_CAP = 95


def _positive_int(value: Any) -> int | None:
    """把可能是 str/int 的标识收敛成正整数；其余（bool、负数、脏串）一律 ``None``。"""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str):
        text = value.strip()
        if text.isdigit():
            parsed = int(text)
            return parsed if parsed > 0 else None
    return None


# ===== 自跑型：单条岗位适配 =====


def handle_job_match(ctx: Any) -> None:
    """单条岗位匹配度分析：读岗位 + 资料 → 调模型 → 落库 → 交回 ``{"job_id": id}``。"""
    job_id = _positive_int(handler_payload_field(ctx.payload, "job_id"))
    if job_id is None:
        raise AiTaskHandlerError("缺少岗位标识")
    force = bool(handler_payload_field(ctx.payload, "force"))
    selected = handler_payload_field(ctx.payload, "resume_id")
    resume_id = _positive_int(selected)
    if selected is not None and resume_id is None:
        raise AiTaskHandlerError("简历标识无效，请重新选择简历")

    ctx.set_progress(5, "正在准备岗位匹配分析")
    session = ctx.session
    job = session.get(Job, job_id)
    if job is None or trash.is_deleted(job):
        raise AiTaskHandlerError("岗位不存在或已被删除")

    try:
        profile, profile_text, resume_text = match_source_texts(session, job, resume_id=resume_id)
        source = match_source_snapshot(session, job, resume_id, personal_text=profile_text)
    except ValueError as exc:
        raise AiTaskHandlerError(str(exc)) from exc
    if not force:
        # 已有结论就不重算：与 POST /jobs/{id}/match-analysis 的非 force 语义一致，
        # 避免用户重复点「分析」白烧一次模型调用。
        existing = apply_service.latest_match(session, job_id)
        if existing is not None and source_matches(existing.result, source):
            ctx.set_progress(100, "已存在匹配分析结果")
            ctx.set_result({"job_id": job_id})
            return

    if profile_is_empty(profile) and not resume_text.strip():
        raise AiTaskHandlerError("个人资料为空，无法做匹配分析")
    job_data = job_payload(job)
    config = get_llm_config(session)
    configured = bool(config.base_url.strip() and config.model.strip())

    ctx.check_canceled()
    ctx.set_progress(15, "正在对照岗位要求与你的资料")

    if not configured:
        # 未配置大模型：本地规则降级（与既有同步端点同一行为），不阻断流程。
        result = local_match_result(job_data)
        model_name = ""
    else:
        provider = create_provider(config)
        ctx.set_progress(30, "正在调用模型分析匹配度")
        box: dict[str, Any] = {}

        async def run() -> None:
            try:
                box["result"] = await analyze_match_with_retry(
                    provider, job_data, profile_text, resume_text
                )
            finally:
                # 本任务线程的事件循环即将关闭：先关掉属于它的 HTTP 客户端。
                await aclose_clients_for_current_loop()

        # 经 RunnerEventLoopHandle 驱动：cancel() 才能跨线程打断挂起的模型调用。
        ctx.drive(run())
        result = box.get("result")
        if result is None:
            raise AiTaskHandlerError("模型没有返回匹配分析结果")
        model_name = config.model

    ctx.check_canceled()
    ctx.set_progress(85, "正在保存分析结果")
    stored_job = session.get(Job, job_id)
    if stored_job is None or trash.is_deleted(stored_job):
        raise AiTaskHandlerError("岗位不存在或已被删除")
    result = result.model_copy(update={"source": source})
    apply_service.persist_match(session, stored_job, result, model=model_name)
    session.commit()
    # 落点标识：前端据此生成 /jobs?job_id=<id>（不在这里拼路由）。
    ctx.set_result({"job_id": job_id})


# ===== 监管型：简历生成 =====


def _cancel_resume_task(resume_task_id: int) -> None:
    """取消底层简历生成（真的停：runner 的 _stop + 跨线程中止模型调用）。"""
    # 迟导入：resume_generate_runner 会 import 一批生成相关模块，别拖慢任务表初始化。
    from .resume.resume_generate_runner import (
        ResumeGenerateRunnerError,
        get_resume_generate_runner,
    )

    try:
        get_resume_generate_runner().cancel(resume_task_id)
    except ResumeGenerateRunnerError as exc:
        # 底层任务已不在运行（跑完了 / 后端重启过）：没有可停的东西，不视为错误。
        logger.info("取消底层简历生成任务时未找到运行中的执行体：%s", exc)


def _resume_progress(received_chars: int) -> int:
    """已接收字数 → 渐近刻度（**不是**百分比：总长未知，封顶 95）。"""
    estimate = 5 + max(0, received_chars) // _RESUME_CHARS_PER_PERCENT
    return min(_RESUME_PROGRESS_CAP, estimate)


def handle_resume_generate(ctx: Any) -> None:
    """跟随一个既有的简历生成任务，把它映射成统一任务状态。

    ``payload`` 形如 ``{"resume_task_id": 12}``——本 handler 不新建生成链路
    （那是 ``resume_generate_task`` + ``ResumeGenerateRunner`` 的职责），只做门面。
    """
    resume_task_id = _positive_int(handler_payload_field(ctx.payload, "resume_task_id"))
    if resume_task_id is None:
        raise AiTaskHandlerError("缺少简历生成任务标识")

    ctx.set_progress(1, "简历生成进行中")
    while True:
        if ctx.canceled:
            # **先真的停掉底层任务**再退出：只把自己标 canceled 会让后端继续烧 token。
            _cancel_resume_task(resume_task_id)
            raise AiTaskCanceled

        # 每轮另开会话读：底层 runner 在别的线程写同一个库，复用会话会读到陈旧对象。
        probe = ctx.open_session()
        try:
            task = probe.get(ResumeGenerateTask, resume_task_id)
            if task is None:
                raise AiTaskHandlerError("简历生成任务不存在或已被删除")
            status = task.status
            message = task.message or ""
            received_chars = task.received_chars or 0
            resume_id = task.resume_id
            error = task.error or ""
        finally:
            probe.close()

        if status == GENERATE_STATUS_COMPLETED:
            ctx.set_progress(100, message or "简历已生成")
            # 没有 resume_id 时交回空 dict：前端深链函数会返回 null，不渲染跳转按钮
            # （宁可少一颗按钮，也不要跳到一条不存在的简历）。
            ctx.set_result({"resume_id": resume_id} if resume_id else {})
            return
        if status == GENERATE_STATUS_FAILED:
            raise AiTaskHandlerError(error or "简历生成失败")
        if status == GENERATE_STATUS_CANCELLED:
            raise AiTaskCanceled

        ctx.set_progress(_resume_progress(received_chars), message or "正在生成简历")
        ctx.sleep(_WATCH_INTERVAL_SECONDS)


# ===== 自跑型：RAG 向量索引后台预热 =====


def handle_rag_warmup(ctx: Any) -> None:
    """后台预热语义检索的进程内向量索引（无用户可见产物）。

    为什么单独成任务：冷启动编码可能几十秒（真实模型），不能放在生成请求路径上
    （方案 §2.2 / 报告 D14）。生成请求超预算时只登记本任务并回退关键词链；
    本 handler 复用现成 ai_task 执行器补齐缺失向量，下一次生成直接命中缓存。

    只读当前组消费快照（`load_ai_consumed_profile`，与 AI 生成同一边界），
    **不读** `profile_entry` 全表、不把任何资料正文写日志/结果。
    """
    from ..runtime.dataset_scope import current_dataset_id
    from .profile.ai_profile import load_ai_consumed_profile
    from .rag import rag_service

    ctx.set_progress(10, "正在准备语义检索索引")
    consumed = load_ai_consumed_profile(ctx.session)
    ctx.check_canceled()
    ctx.set_progress(40, "正在编码资料条目")
    box: dict[str, Any] = {}

    async def run() -> None:
        try:
            box["stats"] = await rag_service.warm_rag_index(
                consumed, dataset_id=current_dataset_id()
            )
        finally:
            # 本任务线程的事件循环即将关闭：先关掉属于它的 HTTP 客户端。
            await aclose_clients_for_current_loop()

    ctx.drive(run())
    ctx.check_canceled()
    ctx.set_progress(100, "语义检索索引已就绪")
    ctx.set_result(dict(box.get("stats") or {}))


# ===== 注册（导入即生效，见 ai_task_registry._ensure_handlers_loaded） =====

register_ai_task_handler(AI_TASK_KIND_JOB_MATCH, handle_job_match)
register_ai_task_handler(AI_TASK_KIND_RESUME_GENERATE, handle_resume_generate)
register_ai_task_handler(AI_TASK_KIND_RAG_WARMUP, handle_rag_warmup)

# 本轮接入的另外四个入口（岗位解读 / 风险扫描 / 岗位化修改建议 / 网申字段识别）在
# 兄弟模块里——它们全是**自跑型**，按本文件的范本写，只是各占五六十行，放一起会把
# 承重的范本文件顶过 500 行预算。放在文件末尾导入：它只依赖注册表，导入即注册。
from . import ai_task_handlers_ai_entries as _ai_entries  # noqa: E402,F401

_ = _ai_entries  # 显式引用：导入的副作用（注册）才是本行存在的理由。

# #31A 助手语义记忆抽取（kind=assistant_memory_extract）：与上面同一形态的自跑任务，
# 实现放在兄弟模块，导入即注册。
from . import ai_task_handlers_memory as _memory  # noqa: E402,F401

_ = _memory  # 同上：导入的副作用（注册）才是本行存在的理由。

# Q3 外部简历的两支（岗位化建议 / 风险扫描）：输入是纯文本快照，单独一个兄弟模块；
# 同样"导入即注册"，且必须在任务表初始化时就被看见。
from . import ai_task_handlers_external_quality as _external_quality  # noqa: E402,F401

_ = _external_quality  # 同上。

# Q-10：润色 / 台账草稿 / 邮件写信 / 进度解析 / 求职信预览 / 题库生成 等自跑型入口，
# 单独一个兄弟模块；同样"导入即注册"。
from . import ai_task_handlers_q10  # noqa: E402,F401

_ = ai_task_handlers_q10  # 同上。

# Q-10 剩余批次按**领域**各占一个兄弟模块：邮件（分类）/ 面试（轮次·复盘·深挖·题目分析·
# 转写）/ 解析（OCR·资料·网申·JD·调研·URL 批量导入）。
# 拆成三个文件而不是塞进 q10，是为了让三个方向的改造互不触碰同一文件——同一文件被
# 多个改动并行编辑时，冲突几乎必然丢掉其中一方的注册行（那正是"功能静默不生效"的来源）。
from . import ai_task_handlers_mail as _mail  # noqa: E402,F401

_ = _mail  # 同上。

from . import ai_task_handlers_interview as _interview  # noqa: E402,F401

_ = _interview  # 同上。

from . import ai_task_handlers_parse as _parse  # noqa: E402,F401

_ = _parse  # 同上。

# #15 面试深挖 / #28 语音转写：各自一行注册、体量不大但语义独立（深挖是"多轮追问"，
# 转写是"外部 ASR + 音频经 payload 传输"），单独成文件，同样"导入即注册"。
# 注意：这几个文件**必须**在这里被导入，否则文件写了却不会注册——运行时表现成
# "未知任务类型"，而静态检查与单文件测试都不会报错（本条就是踩过这个坑之后加的）。
from . import ai_task_handlers_drill as _drill  # noqa: E402,F401

_ = _drill  # 同上。

from . import ai_task_handlers_transcribe as _transcribe  # noqa: E402,F401

_ = _transcribe  # 同上。

# #14 岗位 URL 批量抓取：原先队列活在前端模块级状态里，「停止」只能停客户端，
# 已发出的请求不会中断。任务化后逐条之间检查取消信号。
from . import ai_task_handlers_url_import as _url_import  # noqa: E402,F401

_ = _url_import  # 同上。

__all__ = ["handle_job_match", "handle_rag_warmup", "handle_resume_generate"]
