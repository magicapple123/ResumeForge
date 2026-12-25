# SPDX-License-Identifier: Apache-2.0
"""share_packages 域的 action 契约（T28 收尾批）：list_share_packages。

只读：GET /api/share-packages ↔ 工具 list_share_packages。
路由 limit 默认 200，工具默认 20；tool_defaults 保住工具历史默认值。
"""

from __future__ import annotations

from typing import TYPE_CHECKING

from pydantic import BaseModel, ConfigDict, Field

from ....schemas.share_package import SharePackageBrief, SharePackageCreate, SharePackageOut
from ...privacy import RedactionOptions as PrivacyRedactionOptions
from ...share_package import (
    SharePackageError,
    create_share_package,
    list_share_package_briefs,
    share_package_out,
)
from ..legacy import tool_runner
from ..spec import ActionError, ActionOutcome, ActionSpec, ErrorCode, HttpRoute, permission_enum

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

    from ...assistant_tools.authorization import WritePreview

_DEFAULT_TOOL_LIMIT = 20

_SHARE_ERROR_CODES: dict[int, ErrorCode] = {
    404: "not_found",
    422: "invalid_input",
    409: "conflict",
    400: "invalid_request",
}


class ListSharePackagesInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    keyword: str = Field(default="", description="可选，标题关键词")
    limit: int = Field(default=200, ge=1, le=500, description="可选，默认 20")


def _run_list_share_packages(db: Session, payload: ListSharePackagesInput) -> ActionOutcome:
    """分享包列表：与 ``GET /api/share-packages`` 同一个服务函数。"""
    return ActionOutcome(
        data=list_share_package_briefs(db, keyword=payload.keyword, limit=payload.limit)
    )


#: 脱敏键 → 中文标签（键名与 schemas.export.RedactionOptions / privacy.RedactionOptions 一致）。
_REDACT_LABELS: tuple[tuple[str, str], ...] = (
    ("mask_name", "姓名"),
    ("mask_phone", "电话"),
    ("mask_email", "邮箱"),
    ("mask_company", "公司名"),
    ("mask_school", "学校"),
    ("mask_project", "项目名"),
    ("mask_product", "产品名"),
    ("mask_github", "GitHub"),
    ("mask_website", "个人主页"),
)


def _privacy_options(payload: SharePackageCreate) -> PrivacyRedactionOptions:
    """执行与预览共用的唯一脱敏选项构造（避免默认值各写一套）。"""
    return PrivacyRedactionOptions(**payload.redact_options.model_dump())


def _run_create_share_package(db: Session, payload: SharePackageCreate) -> ActionOutcome:
    """生成分享包：与 ``POST /api/share-packages`` 同一个服务函数。"""
    options = _privacy_options(payload)
    try:
        package = create_share_package(
            db,
            resume_id=payload.resume_id,
            permission=payload.permission,
            redact_options=options,
            include_photo=payload.include_photo,
        )
    except SharePackageError as exc:
        code = _SHARE_ERROR_CODES.get(exc.status_code, "invalid_request")
        raise ActionError(code, str(exc)) from exc
    import json

    out = share_package_out(package)
    brief = {
        "id": out.id,
        "title": out.title,
        "resume_id": out.resume_id,
        "permission": out.permission,
        "include_photo": payload.include_photo,
        "file_count": len(out.files),
    }
    return ActionOutcome(
        summary=f"已生成分享包「{out.title}」（权限 {payload.permission}）",
        text=json.dumps(brief, ensure_ascii=False),
        changed=True,
        data=out.model_dump(mode="json"),
    )


def _preview_create_share_package(db: Session, payload: SharePackageCreate) -> WritePreview:
    from ...assistant_tools.authorization import FieldChange, WritePreview

    options = _privacy_options(payload)
    active_labels = [label for key, label in _REDACT_LABELS if getattr(options, key, False)]
    redact_after = f"隐藏{'、'.join(active_labels)}" if active_labels else "不脱敏（保留全部信息）"
    changes = [
        FieldChange(
            field="分享权限",
            before=None,
            after="只读" if payload.permission == "read_only" else "可评论",
        ),
        FieldChange(field="包含照片", before=None, after="是" if payload.include_photo else "否"),
        FieldChange(field="脱敏处理", before=None, after=redact_after),
    ]
    return WritePreview(
        target=f"简历 #{payload.resume_id} 的离线分享包",
        scope="生成一份脱敏简历快照（不改动简历；不自动外发，结果给分享链接）",
        changes=changes,
    )


_ACTIONS: dict[str, ActionSpec] | None = None


def share_package_actions() -> dict[str, ActionSpec]:
    global _ACTIONS
    if _ACTIONS is not None:
        return _ACTIONS
    Permission = permission_enum()
    if _ACTIONS is not None:  # permission_enum 可能触发工具声明模块重入本构建器（首次 import 顺序）
        return _ACTIONS
    list_share_packages = ActionSpec(
        name="list_share_packages",
        description=(
            "列出已生成的离线分享包（脱敏后的简历快照，含标题/权限/文件数/生成时间）。"
            "用户问「我发过哪些分享包」时用它。"
        ),
        input_model=ListSharePackagesInput,
        permission=Permission.READ_ONLY,
        run=_run_list_share_packages,
        run_tool=tool_runner(
            "app.services.assistant_tools.report_tools", "_tool_list_share_packages"
        ),
        service_entry="share_package.list_share_package_briefs",
        tool_fields=("keyword", "limit"),
        tool_defaults=(("limit", _DEFAULT_TOOL_LIMIT),),
        ignore_unknown_arguments=True,
        http=HttpRoute(
            "GET", "/api/share-packages", list[SharePackageBrief], tags=("share-packages",)
        ),
    )
    create_share_package = ActionSpec(
        name="create_share_package",
        description=(
            "给指定简历生成一份脱敏的离线分享包（只读或可评论，可选是否带照片、脱敏范围）。"
            "结果只给本地分享 id/权限，不会自动外发。用户说「生成一份简历分享链接」"
            "「打包一份可发出去的简历」时用它；涉及照片与脱敏，保存前需用户确认。"
        ),
        input_model=SharePackageCreate,
        permission=Permission.REVERSIBLE_WRITE,
        run=_run_create_share_package,
        preview=_preview_create_share_package,
        service_entry="share_package.create_share_package",
        http=HttpRoute(
            "POST",
            "/api/share-packages",
            SharePackageOut,
            status_code=201,
            tags=("share-packages",),
        ),
    )
    _ACTIONS = {
        list_share_packages.name: list_share_packages,
        create_share_package.name: create_share_package,
    }
    return _ACTIONS


def actions() -> dict[str, ActionSpec]:
    return share_package_actions()


__all__ = ["ListSharePackagesInput", "actions", "share_package_actions"]
