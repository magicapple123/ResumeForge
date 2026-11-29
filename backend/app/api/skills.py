# SPDX-License-Identifier: Apache-2.0
"""助手技能接口：列出、查看详情、导入、创建、更新、启用/停用与删除。

导入走**裸二进制请求体**而不是 multipart（项目未装 `python-multipart`，且全仓上传
一律是「前端自行提交 + `Upload.LIST_IGNORE`」）。`Content-Type` 同时接受 zip 与 markdown，
两者不在 CORS 简单请求允许的类型里，跨站页面必须先发预检，预检只放行本机前端。

工作台的手工创建/编辑走普通 JSON：结构化的提示词与知识文件用 JSON 表达更自然，
也不必再绕一层文件上传。
"""

import asyncio
import logging
from urllib.parse import unquote
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..database import get_db, session_engine
from ..schemas.skill import (
    AssistantSkillCandidate,
    AssistantSkillImportOut,
    AssistantSkillInstallOut,
    AssistantSkillInstallRequest,
    AssistantSkillOut,
    AssistantSkillUpdate,
)
from ..services.actions import add_action_route
from ..services.actions.catalog import registered_action
from ..services.actions.pilots import pilot_actions
from ..services.assistant.assistant_skills import (
    PendingSkillError,
    delete_skill,
    set_skill_enabled,
    upsert_skill,
)
from ..services.assistant.skill_views import skill_out as _to_out
from ..services.data_backup import restore_directory
from ..services.skill_archive import (
    ParsedSkill,
    SkillImportError,
    parse_markdown_skill,
    parse_zip_skill,
)
from ..services.skill_install import (
    DOWNLOAD_DEADLINE_SECONDS,
    SkillCandidate,
    default_client_factory,
    download,
    download_github,
    install_candidate,
    license_warning,
    list_candidates,
)

logger = logging.getLogger(__name__)




router = APIRouter(prefix="/api/assistant/skills", tags=["assistant"])

# 中间件按这个常量放宽请求体上限；路由改名时必须同步，否则豁免会静默失效。
IMPORT_PATH = f"{router.prefix}/import"

_ZIP_CONTENT_TYPES = frozenset({"application/zip", "application/x-zip-compressed"})
_MARKDOWN_CONTENT_TYPES = frozenset({"text/markdown", "text/x-markdown", "text/plain"})

# 请求体是裸字节，原始文件名带不进来；前端用这个头补上（头只能放 latin-1，所以是 URL 编码的）。
FILENAME_HEADER = "x-skill-filename"
MAX_SOURCE_NAME_CHARS = 120


def _source_name(request: Request) -> str | None:
    """取出使用者那份文件的名字，只当显示名与兜底名称用。

    这个值来自客户端，所以在这里就剥掉路径部分和不可打印字符——它既会进数据库，也可能
    被当成"没有 frontmatter 时用什么名字"，不能让它带出目录。
    """
    raw = request.headers.get(FILENAME_HEADER, "").strip()
    if not raw:
        return None
    name = unquote(raw).replace("\\", "/").rsplit("/", 1)[-1]
    name = "".join(char for char in name if char.isprintable()).strip().strip(".")
    return name[:MAX_SOURCE_NAME_CHARS] or None


add_action_route(router, registered_action("list_skills"), route_path="")


@router.post("/import", response_model=AssistantSkillImportOut)
async def import_skill(request: Request, db: Session = Depends(get_db)):
    """导入一份技能：单个 .md（只有提示词）或一个 .zip（提示词 + 知识文件）。"""
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type in _ZIP_CONTENT_TYPES:
        suffix = ".zip"
    elif content_type in _MARKDOWN_CONTENT_TYPES:
        suffix = ".md"
    else:
        raise HTTPException(status_code=415, detail="需要 .md 提示词文件或 .zip 技能包")

    source_name = _source_name(request)
    # 定位落盘目录要读会话绑定的 engine，落库是同步写：两段都下沉线程池，
    # 事件循环只负责把上传的字节写进临时文件与 await 结果。
    staging = restore_directory(await run_in_threadpool(session_engine, db))
    staging.mkdir(parents=True, exist_ok=True)
    # 临时文件仍然用随机名，避免并发导入同名文件互相截断；真实文件名走 source_name。
    candidate = staging / f"{uuid4().hex}{suffix}"
    try:
        with candidate.open("wb") as target:
            async for chunk in request.stream():
                target.write(chunk)
        parser = parse_zip_skill if suffix == ".zip" else parse_markdown_skill
        # zip 解析/落库是同步 IO，下沉线程池避免阻塞事件循环。
        parsed = await run_in_threadpool(parser, candidate, source_name)
        skill = await run_in_threadpool(upsert_skill, db, parsed)
    except SkillImportError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    finally:
        candidate.unlink(missing_ok=True)

    logger.info(
        "已导入技能 name=%s 知识文件=%s 警告=%s", skill.name, len(skill.files), len(parsed.warnings)
    )
    return _import_out(skill, parsed)


def _import_out(skill, parsed: ParsedSkill) -> AssistantSkillImportOut:
    """把「技能 + 导入边界」拼成响应；``warnings`` 是要在界面上说清的部分。"""
    base = _to_out(skill)
    return AssistantSkillImportOut(**base.model_dump(), warnings=list(parsed.warnings))


def _download_install_source(payload: AssistantSkillInstallRequest):
    """按 source 分流下载（同步，跑在线程池里）。"""
    factory = default_client_factory
    if payload.source == "github":
        return download_github(payload.repo or "", payload.ref, client_factory=factory)
    return download(payload.url or "", client_factory=factory)


def _install_out_payload(
    label: str,
    candidates: list[SkillCandidate],
    imported: AssistantSkillImportOut | None,
    warnings: list[str] | None = None,
) -> AssistantSkillInstallOut:
    return AssistantSkillInstallOut(
        label=label,
        candidates=[_candidate_out(item) for item in candidates],
        imported=imported,
        warnings=list(warnings or []),
    )


def _candidate_out(item: SkillCandidate) -> AssistantSkillCandidate:
    return AssistantSkillCandidate(
        path=item.path,
        name=item.name,
        description=item.description,
        license=item.license,
        file_count=item.file_count,
        scripts=item.scripts,
        blocked=item.blocked,
        blocked_reason=item.blocked_reason,
    )


@router.post("/install", response_model=AssistantSkillInstallOut)
async def install_skill(payload: AssistantSkillInstallRequest, db: Session = Depends(get_db)):
    """从链接或 GitHub 安装技能包（#25）。

    不带 ``path`` 时：包里只有一个技能就直接装，有多个则**列出候选**让用户勾选
    （一个仓库常有多个技能，无脑全导会灌进一堆用不上的技能）。

    下载与解包可能几秒，全部下沉线程池：事件循环不能因为一次出网请求停住。
    外层 ``wait_for`` 是总截止兜底（线程取消不掉，``download`` 内部还会逐 chunk 复查）。
    """
    try:
        bundle = await asyncio.wait_for(
            run_in_threadpool(_download_install_source, payload),
            timeout=DOWNLOAD_DEADLINE_SECONDS,
        )
        candidates, warnings = await run_in_threadpool(list_candidates, bundle)
        selected = payload.path if payload.path else (candidates[0].path if len(candidates) == 1 else None)
        chosen = next((item for item in candidates if item.path == selected), None) if selected else None
        if chosen is not None and chosen.blocked:
            raise SkillImportError(chosen.blocked_reason or "这个候选技能不可安装")
        if selected is None:
            return _install_out_payload(bundle.label, candidates, None, warnings)
        parsed = await run_in_threadpool(install_candidate, bundle, selected)
        # GitHub 来源落库的来源名用 ``owner/repo``；tarball 地址尾部是 ``HEAD``，不能当来源名展示。
        if payload.source == "github" and payload.repo:
            parsed.source_name = payload.repo.strip()
    except TimeoutError:
        raise HTTPException(
            status_code=504,
            detail=f"下载超过 {DOWNLOAD_DEADLINE_SECONDS} 秒时限，已中止；可稍后重试或检查代理设置",
        ) from None
    except SkillImportError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    warning = license_warning(parsed.license)
    if warning:
        parsed.warnings.append(warning)
    skill = await run_in_threadpool(upsert_skill, db, parsed)
    logger.info(
        "已安装技能 name=%s 来源=%s 知识文件=%s", skill.name, bundle.label, len(skill.files)
    )
    return _install_out_payload(bundle.label, [], _import_out(skill, parsed), list(parsed.warnings))


add_action_route(router, registered_action("create_skill"), route_path="")


add_action_route(router, registered_action("get_skill"), route_path="/{skill_id}")


# T27 试点 3：PUT /api/assistant/skills/{skill_id} 由契约层生成（不可逆写，带 preview）。
# 注册位置仍由本文件里的调用点显式决定（原来的装饰器位置，保持注册顺序）。
add_action_route(router, pilot_actions()["update_skill"])


@router.patch("/{skill_id}", response_model=AssistantSkillOut)
def toggle_skill(skill_id: int, payload: AssistantSkillUpdate, db: Session = Depends(get_db)):
    """快速开关技能（助手页与设置页的 Switch 走这里）。"""
    if payload.enabled is None:
        raise HTTPException(status_code=422, detail="缺少要切换的启用状态")
    try:
        skill = set_skill_enabled(db, skill_id, payload.enabled)
    except PendingSkillError as exc:
        # #31D/#31F：待验证技能不可启用（409，前端据此提示先确认）。
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if skill is None:
        raise HTTPException(status_code=404, detail="技能不存在或已被删除")
    return _to_out(skill)


@router.delete("/{skill_id}", status_code=204)
def remove_skill(skill_id: int, db: Session = Depends(get_db)):
    if not delete_skill(db, skill_id):
        raise HTTPException(status_code=404, detail="技能不存在或已被删除")