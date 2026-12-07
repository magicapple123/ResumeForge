# SPDX-License-Identifier: Apache-2.0
"""FastAPI 应用装配与生命周期配置。"""

import json
import logging
import sys
from contextlib import asynccontextmanager
from logging.handlers import RotatingFileHandler
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import (
    database,
    models,  # noqa: F401 - 确保全部模型注册到 Base.metadata
)
from .api import datasets, materials, ocr, resumes, skills
from .application_routers import install_routers
from .config import BACKEND_DIR, DATA_DIR, get_settings
from .database import run_sqlite_maintenance
from .database_migrations import run_database_migrations
from .middleware import (
    LoopbackOriginGuardMiddleware,
    NetDirectOverrideMiddleware,
    RequestContextMiddleware,
    RequestIdFilter,
    get_request_id,
)
from .middleware.dataset_request import DatasetRequestMiddleware
from .runtime.log_context import LogContextFilter
from .runtime.log_redact import RedactExceptionFilter

# 422 中文文案的唯一映射表放在中立层：HTTP 出口（本文件）与 action 契约层
# （``services.actions.spec.validate_input``）共用同一份，避免两侧文案分叉。
from .runtime.validation_copy import VALIDATION_MESSAGE_MAX_CHARS, validation_message
from .services import mail_lifecycle, startup_gate
from .services.agent_task_recovery import recover_running_tasks
from .services.ai_task_recovery import fail_orphaned_ai_tasks
from .services.apply import apply_service
from .services.apply.task_runner import get_task_runner
from .services.assistant.assistant_persistence import interrupt_orphaned_assistant_messages
from .services.assistant.assistant_run_registry import get_assistant_run_registry
from .services.data_backup import cleanup_temp_directories
from .services.job.job_match_background import (
    JobMatchBackgroundRunner,
    get_job_match_background_runner,
)
from .services.profile.errors import StoreError
from .services.resume.generate_recovery import fail_orphaned_generate_tasks
from .services.resume.resume_generate_runner import get_resume_generate_runner
from .services.webform import browser as webform_browser
from .services.webform import stop_live as stop_webform_live
from .static_spa import mount_static_spa

_LOG_FORMAT = "%(asctime)s %(levelname)s [%(name)s] [request_id=%(request_id)s] %(message)s"
# 滚动日志的单文件上限与份数：5MB×5 足够回溯近期排障，又不会吞掉磁盘。
_LOG_FILE_MAX_BYTES = 5 * 1024 * 1024
_LOG_FILE_BACKUP_COUNT = 5

# 启动器重定向的 stdout/stderr（runtime/*.log）没有大小上限，属于无界增长的
# 已知限制（RF-20）：滚动文件日志只覆盖应用内 handler；重定向文件由启动器
# 与维护脚本治理（scripts 归 RF-21），应用侧不截断进程级 stdout。


class JsonLogFormatter(logging.Formatter):
    """可选的 JSON 行日志格式（RF-20）：每行一个对象，便于机器采集与检索。

    固定键：time/level/logger/message/task_id/dataset_id/request_id；异常走
    exc 字段。脱敏不在这里做——异常文本由 ``RedactExceptionFilter``（handler
    级兜底）在格式化之前清洗进 ``record.exc_text``；本 formatter 优先使用
    ``exc_text``，仅在没有 filter 兜底时才自行 ``formatException``。
    """

    def format(self, record: logging.LogRecord) -> str:
        from datetime import UTC, datetime

        payload = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "task_id": getattr(record, "task_id", "-"),
            "dataset_id": getattr(record, "dataset_id", "-"),
            "request_id": getattr(record, "request_id", "-"),
        }
        if record.exc_info and not record.exc_text:
            # 没有脱敏 filter 兜底时自行渲染（有 filter 时 exc_text 已清洗就位）。
            record.exc_text = self.formatException(record.exc_info)
        if record.exc_text:
            payload["exc"] = record.exc_text
        return json.dumps(payload, ensure_ascii=False)


def _build_formatter() -> logging.Formatter:
    """按配置选格式：默认保持现行文本格式逐字节不变。"""
    if get_settings().log_json_format:
        return JsonLogFormatter()
    return logging.Formatter(_LOG_FORMAT)


def _log_level(name: str) -> int:
    """把配置里的日志级别名转成常量；无法识别时退回 INFO 而不是启动失败。"""
    level = logging.getLevelName(str(name).upper())
    return level if isinstance(level, int) else logging.INFO


_file_log_handler: logging.Handler | None = None


def attach_file_log_handler(log_dir: Path) -> logging.Handler | None:
    """把滚动文件日志挂到根 logger（幂等；已挂过时返回 None）。

    运行日志原先只有启动器重定向的 stdout/stderr（``runtime/*.log``），没有大小
    上限，长期挂机会无限膨胀。这里在数据目录下追加一份滚动文件；幂等保证测试里
    多次装配应用不会挂出一把 handlers。

    磁盘不可写（目录建不出/文件打不开）时只放弃文件日志、保留控制台输出——
    RF-20：日志是排障辅助，绝不能让启动因它失败。
    """
    global _file_log_handler
    if _file_log_handler is not None:
        return None
    try:
        log_dir.mkdir(parents=True, exist_ok=True)
        handler = RotatingFileHandler(
            log_dir / "backend.log",
            maxBytes=_LOG_FILE_MAX_BYTES,
            backupCount=_LOG_FILE_BACKUP_COUNT,
            encoding="utf-8",
        )
    except OSError:
        logging.getLogger(__name__).warning(
            "无法创建滚动日志文件（磁盘不可写？），运行日志仅保留控制台输出", exc_info=True
        )
        return None
    handler.setFormatter(_build_formatter())
    handler.addFilter(RequestIdFilter())
    handler.addFilter(LogContextFilter())
    handler.addFilter(RedactExceptionFilter())
    logging.getLogger().addHandler(handler)
    _file_log_handler = handler
    return handler


settings = get_settings()
logging.basicConfig(level=_log_level(settings.log_level), format=_LOG_FORMAT)
# HTTPX 的 INFO 摘要包含完整 URL，可能暴露助手联网搜索词。
# 业务层会另行记录不含查询参数的主机、状态码和请求 ID。
logging.getLogger("httpx").setLevel(logging.WARNING)
# fontTools 每裁一次字体会逐表打十几条 INFO（"GDEF dropped"…），而精确预览每改一次版式就要
# 排一遍 PDF、每份新内容还要再裁一次字体——这些行会把业务日志整段冲掉。
logging.getLogger("fontTools").setLevel(logging.WARNING)
for handler in logging.getLogger().handlers:
    handler.addFilter(RequestIdFilter())
    # RF-20：所有 handler 都注入后台线程的 task_id/dataset_id 关联字段
    # （LogContextFilter 与 RequestIdFilter 同一模式，缺省 "-"）。
    handler.addFilter(LogContextFilter())
    # PR-20 对称项：handler 级异常文本脱敏兜底——全仓 logger.exception 的
    # traceback 在格式化前统一清洗，未逐点接入 log_exception_redacted 的
    # 调用点（drill/resume_writing/apply task_runner 等）由此覆盖。
    handler.addFilter(RedactExceptionFilter())
    if settings.log_json_format:
        handler.setFormatter(JsonLogFormatter())
if settings.log_file_enabled:
    attach_file_log_handler(DATA_DIR / "logs")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # 启动顺序（2.0 起固定，不能调换）：版本闸门 → 数据集指针校验 → 迁移 → SQLite
    # 维护。闸门必须早于任何写库/建库动作：pre-2.0 库要先整包归档、校验通过后才允许
    # 建空库；反过来（先建库再备份）会把唯一路径覆盖成空库，不可逆。
    # 用属性访问而不是按值导入：切换数据集会重建 engine，按值引用会指向旧库。
    # 每一步都留一行日志。启动阶段是最容易"静默卡住"的地方：进程活着、端口没人监听、
    # 日志停在上一行——没有分段日志就只能靠猜（CI 的 macOS 作业上真发生过）。
    startup_logger = logging.getLogger(__name__)
    # 库太新/版本不可识别时抛 StartupGateError（零写入）；pre-2.0 库在这里整包归档、
    # 校验通过后才移走旧文件并重开空库，然后才轮到下面的迁移。
    startup_logger.info("启动自检：检查资料库版本闸门")
    startup_gate.enforce(database.engine)
    # PR-03：先校验数据集指针与可用库一致（切换崩溃窗口的确定性恢复），再谈迁移
    # ——指针指向的库打不开时回退主数据，避免应用起在一份坏库上到处 500。
    startup_logger.info("启动自检：校验数据集指针")
    try:
        # 函数级导入：services.datasets 依赖链重，且 lifespan 调用时机在装配完成后。
        from .services.datasets import recover_startup_pointer

        recover_startup_pointer()
    except Exception:  # noqa: BLE001 - 指针校验失败不阻断启动（database.py 已有回落）
        startup_logger.warning("数据集指针校验失败（不阻断启动）", exc_info=True)
    bind = database.engine
    startup_logger.info("启动自检：检查数据库版本")
    run_database_migrations(bind)
    # WAL 截断与统计刷新都可能因并发读者失败：维护是保险不是门槛，绝不阻断启动。
    startup_logger.info("启动自检：SQLite 例行维护")
    try:
        run_sqlite_maintenance(bind)
    except Exception:  # noqa: BLE001 - 维护失败不应阻断启动
        startup_logger.warning("SQLite 例行维护失败", exc_info=True)
    job_match_runner = get_job_match_background_runner()
    # 上次运行若中途退出，可能留下未应用的备份包与导出产物，它们不会再用到。
    startup_logger.info("启动自检：清理临时目录")
    cleanup_temp_directories(bind)
    # F18：面试录像按"单场保留天数"到期清理（0 = 不自动删）。放在启动阶段而不是
    # 定时任务：本地应用常年只在用的时候开着，定时器多半不会准点醒。清理失败不阻断启动
    # ——最坏是旧文件多留一阵，比"打不开应用"轻得多。
    try:
        from .services.interview.interview_camera import (
            cleanup_expired as cleanup_expired_recordings,
        )

        expired_recordings = cleanup_expired_recordings()
        if expired_recordings:
            startup_logger.info("清理过期面试录像 %d 个", expired_recordings)
    except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
        startup_logger.warning("清理过期面试录像失败", exc_info=True)
    # 应用重启后，把仍停留在"进行中"的投递/采集/匹配/简历生成任务标记为失败，
    # 避免出现幽灵进度（简历任务还会占住"只跑一个"的生成入口，见 RF-02）。
    startup_logger.info("启动自检：清理中断的投递任务")
    with database.SessionLocal() as session:
        try:
            apply_service.fail_orphaned_tasks(session)
        except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
            startup_logger.warning("清理中断的投递任务失败", exc_info=True)
        try:
            job_match_runner.fail_orphaned_task(session)
        except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
            startup_logger.warning("清理中断的岗位匹配任务失败", exc_info=True)
        try:
            fail_orphaned_generate_tasks(session)
        except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
            startup_logger.warning("清理中断的简历生成任务失败", exc_info=True)
        try:
            # 通用 AI 任务（0068）：进程中断后它们永远不会再被推进，前端会一直
            # 看到 running —— 必须在开始接收请求前收尾。
            fail_orphaned_ai_tasks(session)
        except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
            startup_logger.warning("清理中断的 AI 任务失败", exc_info=True)
        try:
            # T19：Agent 任务跨重启语义是 running → paused（不是 failed）：用户确认后
            # 从 resume_cursor 继续，已完成的步骤不重跑；等待审批的任务不在这里收尾。
            recover_running_tasks(session)
        except Exception:  # noqa: BLE001 - 恢复失败不应阻断启动
            startup_logger.warning("恢复中断的 Agent 任务失败", exc_info=True)
        try:
            interrupt_orphaned_assistant_messages(session)
        except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
            startup_logger.warning("清理中断的助手消息失败", exc_info=True)
    # I-04：助手记忆的启动补扫。抽取没有常驻定时器——用户关掉应用之后到点也没有进程
    # 在跑，所以"下次打开应用"就是能抽的最佳时机。放在迁移、SQLite 维护与孤儿任务收尾
    # 之后：孤儿 pending 行刚被标 failed，不会把补扫挡在"同会话在跑"上。
    startup_logger.info("启动自检：补登记待抽取的助手记忆")
    try:
        from .services.assistant.memory_extract import backfill_pending_extractions

        with database.SessionLocal() as session:
            backfilled = backfill_pending_extractions(session)
        if backfilled:
            startup_logger.info("补登记助手记忆抽取 %d 个会话", backfilled)
    except Exception:  # noqa: BLE001 - 补扫失败不能阻断启动
        startup_logger.warning("补登记助手记忆抽取失败（不阻断启动）", exc_info=True)
    # T01：写操作提案跨重启语义——内存 token 已随进程丢失，pending/approved 必须
    # 一律置 expired（否则会出现"界面上还能确认、后端却执行不了"的假象）；同时按
    # 隐私最小化清理过期提案的参数与预览。失败不阻断启动（最坏是多留几条旧状态）。
    from .services.assistant_tools import proposal_store

    try:
        proposal_store.expire_stale()
        proposal_store.purge_expired_payloads()
    except Exception:  # noqa: BLE001 - 清理失败不应阻断启动
        startup_logger.warning("清理未完成的写操作提案失败", exc_info=True)
    startup_logger.info("启动自检完成，开始接收请求")
    # 自动备份放后台调度线程（RF-05）：启动时先检查一次"是否到期"，之后每个
    # check_seconds 周期再查；快照可能几百 MB，不能让它卡住"开始接收请求"这一行。
    from .services.data_backup import scheduler as auto_backup_scheduler

    runtime_settings = get_settings()
    if runtime_settings.auto_backup_enabled:
        auto_backup_scheduler.start_scheduler(runtime_settings.auto_backup_check_seconds)
        # 唤醒一次：启动时立即做首轮到期检查（与旧行为一致），之后按周期调度。
        auto_backup_scheduler.trigger_check()
    # T26：提醒到期 → 任务卡（默认关；开启时启动低频扫描并唤醒一次补扫最近 24h）。
    from .services.agent_task_events import start_scheduler_if_enabled

    start_scheduler_if_enabled()
    # 关闭时不创建空线程：它没有备份工作，却会在请求/数据集切换时短暂争抢租约。
    # 用户文件副本的启动回填同样放后台：扫描的是 base64 大字段，但 best-effort、
    # 幂等，失败只记日志，绝不阻断启动或请求。
    from .services.user_files import schedule_backfill
    schedule_backfill()
    # Q10：BOSS 登录保活的自动拉起调度（仅应用运行时；从未保活过的安装不打扰）。
    from .services.apply import login_keepalive_scheduler
    login_keepalive_scheduler.start_scheduler()
    # 求职邮件中心：启动补齐 + 按配置间隔自动同步（详见 services/mail_lifecycle.py）。
    mail_lifecycle.start_mail_sync_scheduler()
    try:
        yield
    finally:
        mail_lifecycle.stop_mail_sync_scheduler()
        # 进程退出时收拢仍在后台跑的助手任务，保证释放连接与租约。
        await get_assistant_run_registry().shutdown()
        # LLM 共享连接池（AI 提速）：连接绑定在事件循环上，进程收尾时统一关闭。
        from .services.llm.client_pool import aclose_shared_clients

        await aclose_shared_clients()
        _shutdown_runtime_services(job_match_runner)


async def _store_error_handler(_request: Request, exc: Exception) -> JSONResponse:
    """资料域 StoreError → 统一错误契约 {detail, code, **extra}（409 额外带 revision）。

    不在每个路由里 try/except：三个新路由模块 20 多个端点各写一遍，错误码与响应形状
    迟早分叉。这里一层保证所有新接口同一套语义，且不把堆栈或完整资料带出去。
    """
    content: dict[str, object] = {
        "detail": getattr(exc, "detail", str(exc)),
        "code": getattr(exc, "code", "profile_store_error"),
    }
    content.update(getattr(exc, "extra", None) or {})
    return JSONResponse(status_code=int(getattr(exc, "status_code", 400)), content=content)


async def _validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
    """把 422 校验错误统一成中文、且**不回显输入原文**的 {detail: [...]} 契约。

    为什么用全局 handler：AI 与其它写入端点共享同一套 Pydantic 校验，逐端点翻译必然漏；
    这里只改文案与载荷形状（保留 detail 数组与 type/loc/msg 三个键），不动状态码与业务语义。
    刻意不返回 input/ctx：前者会整段回显用户正文（超长输入时响应体失控），后者可能带
    异常对象。自定义校验器的中文文案保留（它们是产品文案，不是 Pydantic 内置英文）。

    形参收宽到 Exception 是为了匹配 FastAPI 的 ExceptionHandler 契约（pyright 逆变检查）；
    本函数只注册在 RequestValidationError 上，运行时不会收到别的类型。
    """
    assert isinstance(exc, RequestValidationError)
    items = [
        {
            "type": str(error.get("type") or ""),
            "loc": list(error.get("loc") or ()),
            "msg": validation_message(error)[:VALIDATION_MESSAGE_MAX_CHARS],
        }
        for error in exc.errors()
    ]
    # 422 也要落日志（T31 诊断才查得到）：只记状态码/原路径/首个错误类型，不记输入原文与请求体。
    logging.getLogger(__name__).warning(
        "校验失败 status=422 path=%s type=%s", request.url.path, items[0]["type"] if items else "-"
    )
    return JSONResponse(status_code=422, content={"detail": items})


async def unhandled_exception(_request: Request, exc: Exception):
    """将未处理异常转换为不泄露内部细节的统一响应。"""
    request_id = get_request_id()
    logging.getLogger(__name__).exception("未处理的请求异常", exc_info=exc)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "服务器处理请求时发生内部错误，请查看后端日志",
            "request_id": request_id,
        },
    )


def health():
    return {"status": "ok", "name": settings.app_name, "version": settings.app_version}


def _shutdown_runtime_services(job_match_runner: JobMatchBackgroundRunner) -> None:
    """退出前收拢应用拥有的线程、监听器和专用浏览器。"""
    # 先停后台任务，避免浏览器关闭后工作线程还在发 CDP 请求。
    try:
        get_task_runner().shutdown()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭投递/采集任务运行器失败", exc_info=True)
    try:
        job_match_runner.shutdown()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭岗位匹配后台任务失败", exc_info=True)
    try:
        get_resume_generate_runner().shutdown()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭简历生成任务运行器失败", exc_info=True)
    try:
        from .services.data_backup import scheduler as auto_backup_scheduler

        auto_backup_scheduler.shutdown_scheduler()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭自动备份调度失败", exc_info=True)
    try:
        stop_webform_live()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭网申实时填表监听失败", exc_info=True)
    try:
        # 两个管理器都只会停止自己持有的浏览器句柄，不会按 PID 猜测或触碰外部窗口。
        apply_service.reset_browser_manager()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭投递专用浏览器失败", exc_info=True)
    try:
        webform_browser.reset_browser_manager()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logging.getLogger(__name__).warning("关闭网申专用浏览器失败", exc_info=True)
    from .services.apply import login_keepalive_scheduler

    login_keepalive_scheduler.stop_scheduler()


def _frontend_dist_dir() -> Path:
    """前端生产静态资产目录：源码形态是仓库根下 ``frontend/dist``。

    PyInstaller 等冻结形态下 ``__file__`` 会落在解包临时目录，那时资产应随可执行
    文件分发；当前发布链是源码分发（git archive），冻结分支只是不把路径拼错。
    """
    if getattr(sys, "frozen", False):
        frozen_dist = Path(sys.executable).resolve().parent / "frontend" / "dist"
        if frozen_dist.is_dir():
            return frozen_dist
    return BACKEND_DIR.parent / "frontend" / "dist"


def create_app() -> FastAPI:
    """创建并装配应用；保留工厂便于离线测试和未来多实例部署。"""
    app = FastAPI(title=settings.app_name, version=settings.app_version, lifespan=lifespan)
    # T02：请求级直连覆盖（`X-RF-Net-Direct: 1`）。放在最内层——它只写一个
    # ContextVar，越靠近路由越不会受其它中间件的任务/上下文切换影响。
    app.add_middleware(NetDirectOverrideMiddleware)
    app.add_middleware(DatasetRequestMiddleware)
    app.add_middleware(
        RequestContextMiddleware,
        max_body_bytes=settings.max_request_body_mb * 1024 * 1024,
        # 备份上传的体积随用户数据增长，且是流式落盘；其余接口维持原上限。
        larger_body_paths={
            datasets.IMPORT_PATH: settings.max_backup_upload_mb * 1024 * 1024,
            skills.IMPORT_PATH: settings.max_backup_upload_mb * 1024 * 1024,
            # 资料箱附件：端点按 10MB 校验单文件，全局 8MB 会让 8–10MB 的
            # PDF/Word 先被中间件拦下（提示语还写着 8MB，与真实原因不符）。
            materials.ATTACHMENT_UPLOAD_PATH: settings.max_attachment_upload_mb * 1024 * 1024,
            # OCR 任务直传原件：服务端上限 100 MiB，端点自己按 100MB 拦，
            # 这里只负责别让中间件先用 8MB 把它挡回去。
            ocr.TASK_PATH: settings.max_ocr_upload_mb * 1024 * 1024,
        },
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["*"],
        allow_headers=["*"],
        # 默认只有简单响应头能被前端读到：导出 PDF 的页数/上限、以及附件文件名都靠
        # 自定义头回传，不在这里放行的话跨源部署下前端永远读到 null。
        expose_headers=[
            resumes.PDF_PAGES_HEADER,
            resumes.PDF_PAGES_NEEDED_HEADER,
            resumes.PDF_PAGE_LIMIT_HEADER,
            # R1：这次 PDF 是哪个引擎排的、以及"按当前版式放不进所选页数"的如实标记。
            # 不放行的话，跨源部署下前端读到的是 null，等于没设。
            resumes.PDF_ENGINE_HEADER,
            resumes.RESUME_OVERFLOW_HEADER,
            # 1-D：这份文件按「最大篇幅」裁过没有、从哪一块开始没进去。常量定义在
            # ``api/resumes/export_routes.py``（本条改动的落点），不放行的话跨源部署下
            # 前端读到 null，"已按篇幅上限裁剪"的提示就永远不会出现。
            "X-Resume-Truncated",
            "X-Resume-Truncated-At",
            "Content-Disposition",
            "X-Content-Sha256",
            "X-Render-Config-Sha256",
            # 备份导出：包里已经有"附件缺失/与登记哈希不符"时在响应头如实标出
            # （RR-03），界面要能读到才知道不该说"完整备份成功"。
            "X-Backup-Incomplete",
            "X-Backup-Asset-Warnings",
            # 交付下载（RR-04）：本次字节的哈希（X-Content-Sha256，见上）、
            # 历史产物/源内容指纹，以及"这份字节是重放生成的"标记。
            "X-Artifact-Sha256",
            "X-Delivery-Replay",
            "X-Source-Content-Sha256",
            "X-Dataset-Scope",
        ],
    )
    # add_middleware 后添加的在更外层先执行：跨站防线放在最外层，跨站发来的简单写
    # 请求（不触发 CORS 预检、会直接到达）在进入任何后续处理前就被 403 短路；OPTIONS
    # 预检不属于被拦方法，CORS 协商行为完全不受影响。CORSMiddleware 自身的
    # allow_origins 列表管的是"响应头是否放行"，与这道防线互补、职责不同。
    app.add_middleware(LoopbackOriginGuardMiddleware)
    install_routers(app)
    # 422 参数校验统一中文文案 + 不回显输入原文（AI 端点与其它写入端点共用）。
    app.add_exception_handler(RequestValidationError, _validation_error_handler)
    app.add_exception_handler(Exception, unhandled_exception)
    # 资料大字段/组的存储层异常（F1）：统一映射为 {detail, code, **extra}。
    # Starlette 按异常 MRO 挑最近的处理器，子类（ValidationError / RevisionConflict…）
    # 会命中这里而不是上面的“服务器内部错误”；409 的 revision 在 extra 里原样带出。
    app.add_exception_handler(StoreError, _store_error_handler)
    app.add_api_route("/api/health", health, methods=["GET"])
    # RF-09 方案 A：dist 存在时由后端同源提供前端静态资产。mount_static_spa 会把
    # SPA 回退注册成 catch-all，必须排在全部路由（含上面的 /api/health）之后。
    mount_static_spa(app, _frontend_dist_dir())
    return app


app = create_app()
