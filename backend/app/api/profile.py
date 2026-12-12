# SPDX-License-Identifier: Apache-2.0
"""个人资料接口：读取、整体更新与文本识别草稿。"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..runtime.blocking import run_sync
from ..schemas.photo import ProfilePhotoCreate, ProfilePhotoOut, ProfilePhotoUpdate
from ..schemas.profile import (
    ProfileOut,
    ProfilePatch,
    ProfileTextParseDraftOut,
    ProfileTextParseRequest,
    ProfileUpdate,
)
from ..services.actions import add_action_route
from ..services.actions.catalog import registered_action
from ..services.actions.domains.profile import profile_actions
from ..services.profile.profile_photos import (
    add_photo,
    delete_photo,
    list_photos,
    rename_photo,
    set_primary_photo,
)
from ..services.profile.profile_save import (
    save_photo_copy,
    save_profile_with_photo,
)
from ..services.profile.profile_service import (
    patch_profile,
)
from ..services.profile.profile_text_parse import (
    ProfileParseAborted,
    ProfileParseInputError,
    prepare_materials,
    prepare_parse_llm,
)
from ..services.profile.profile_text_parse import (
    parse_profile_text_draft as parse_profile_text_draft_service,
)
from ._disconnect import client_gone, run_until_disconnect

router = APIRouter(prefix="/api/profile", tags=["profile"])
logger = logging.getLogger(__name__)


def _save_photo_copy(db: Session, data_url: str, source_ref: str, fallback_name: str) -> None:
    """兼容封装：实现在 ``services.profile.profile_save.save_photo_copy``。

    照片副本从 api 层下沉到服务层，是因为助手动作 ``update_profile`` 也要同一行为；
    这里保留同名薄封装，``app.api.profile._save_photo_copy`` 这个补丁落点不变。
    """
    save_photo_copy(db, data_url, source_ref, fallback_name)


# T28 Batch B：GET /api/profile 由契约层生成（ActionSpec 是参数/权限的唯一真源）。
# 注册位置仍在原装饰器处，保持路由顺序不变；响应模型仍是 ProfileOut（编辑视图全量）。
add_action_route(router, profile_actions()["get_profile"])


add_action_route(router, registered_action("update_profile"), route_path="")


def save_profile(payload: ProfileUpdate, db: Session = Depends(get_db)):
    """旧协议 PUT：映射后整体替换新模型条目，不再重建旧六表（F2 契约 §5.1）。

    薄壳：写库与照片副本都在 ``services.profile.profile_save.save_profile_with_photo``
    （助手动作 ``update_profile`` 的路由侧实现调同一个函数）。
    """
    return save_profile_with_photo(db, payload)


@router.patch("", response_model=ProfileOut)
def patch_profile_fields(payload: ProfilePatch, db: Session = Depends(get_db)):
    """**局部合并**：只改请求里出现过的字段，没出现的原样保留。

    与 ``PUT /api/profile`` 的分工（两个都留着，语义不同、互不替代）：

    - ``PUT`` 是**整体替换**：没传的字段落回默认值（空串 / 空数组）。它服务"这一页就是
      全部资料"的老界面，行为一字未改，向后兼容。
    - ``PATCH`` 是**合并**：只写传了的键。子资源数组按"整个数组替换"处理，
      所以显式传 ``"educations": []`` 是清空，不传才是"不动"。

    为什么要两套：只有 PUT 的时候，任何"只改一个字段"的调用方都被迫把整份资料读出来再
    整份写回去——中间任何一次并发编辑都会互相覆盖（"我在改手机号，另一处把简历教育经历
    存空了"）。PATCH 让"只改这一项"变成一个原子请求。
    """
    # PATCH 只写 model_fields_set 里出现过的键；同样映射到新条目而非旧子表。
    profile = patch_profile(db, payload)
    # 只有真的传了 photo 且非空才落磁盘副本（没传时 payload.photo 是默认空串，不会命中）。
    if payload.photo:
        _save_photo_copy(db, payload.photo, f"profile:{profile.id}", f"profile-{profile.id}")
    return profile


@router.get("/photos", response_model=list[ProfilePhotoOut])
def read_photos(db: Session = Depends(get_db)):
    """列出已保存的个人照片；当前使用的那张带 ``is_primary``。"""
    return list_photos(db)


@router.post("/photos", response_model=ProfilePhotoOut, status_code=201)
def create_photo(payload: ProfilePhotoCreate, db: Session = Depends(get_db)):
    try:
        photo = add_photo(db, payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    _save_photo_copy(db, payload.image, f"photo:{photo.id}", photo.name or f"photo-{photo.id}")
    return photo


@router.patch("/photos/{photo_id}", response_model=ProfilePhotoOut)
def update_photo(photo_id: int, payload: ProfilePhotoUpdate, db: Session = Depends(get_db)):
    """重命名照片，或把它设为当前使用的照片。

    没有"取消主照片"的语义：照片面板总要有且只有一张在用的照片，切换只能靠
    ``is_primary=true`` 指到另一张。
    """
    if payload.name is None and payload.is_primary is not True:
        raise HTTPException(status_code=422, detail="缺少要修改的照片字段")
    photo = None
    if payload.name is not None:
        photo = rename_photo(db, photo_id, payload.name)
        if photo is None:
            raise HTTPException(status_code=404, detail="照片不存在或已被删除")
    if payload.is_primary:
        photo = set_primary_photo(db, photo_id)
        if photo is None:
            raise HTTPException(status_code=404, detail="照片不存在或已被删除")
    return photo


@router.delete("/photos/{photo_id}", status_code=204)
def remove_photo(photo_id: int, db: Session = Depends(get_db)):
    if not delete_photo(db, photo_id):
        raise HTTPException(status_code=404, detail="照片不存在或已被删除")


@router.post(
    "/parse-text",
    response_model=ProfileTextParseDraftOut,
    response_model_exclude_none=True,
)
async def parse_profile_text_draft(
    payload: ProfileTextParseRequest, request: Request, db: Session = Depends(get_db)
):
    """把用户粘贴的个人资料（或截图、文档）拆成可编辑草稿，不写入数据库。

    实现已下沉到 ``services/profile/profile_text_parse.py``（Q-10 · #19）：后台任务
    handler 走**同一个**函数，两条路径的识别与兜底策略不可能分叉。``guard`` 保留
    原先"客户端断开就停下"的语义。
    """
    try:
        # 顺序是硬要求：**先**解析附件（损坏文档在此 422，provider 都还没创建），
        # **再**备 provider。两段都在线程池里跑，Session 不进事件循环线程。
        materials = await run_sync(prepare_materials, payload)
        setup = await run_sync(prepare_parse_llm, db)
        return await parse_profile_text_draft_service(
            payload,
            materials,
            setup,
            guard=lambda coro, what: run_until_disconnect(request, coro, what=what),
        )
    except ProfileParseInputError as exc:
        # 在路由层抛：只有 HTTPException 的 detail 会被前端原样展示。
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ProfileParseAborted:
        raise client_gone("个人资料识别") from None
