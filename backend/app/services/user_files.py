# SPDX-License-Identifier: Apache-2.0
"""用户文件副本库（R6）。

数据库里的用户文件——资料箱附件（``material.files[].data_url``）、个人照片
（``user_profile.photo`` / ``profile_photo.image``）、岗位备注图（``job.note_images``）、
备选岗位截图（``candidate_job.images``）、助手消息附件（``chat_message.attachments``）——
都以 base64 data URL 存在 SQLite 列里。这里把同一份内容**额外**落一份磁盘副本，
统一放在 ``<数据库同目录>/user_files/``（与 ``referral_images`` 同一套"以数据库文件
所在目录为根"的规则，测试库自动隔离），按 ``sha256`` 去重，供文件副本库页预览、
用系统程序打开。

写入永远是 best-effort：解析失败、磁盘失败一律只记 warning，绝不影响主流程。
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
import logging
import re
import threading
from pathlib import Path

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ..config import DATA_DIR
from ..models.user_file import UserFile
from .user_file_refs import (
    USER_FILE_SOURCE_TYPES,  # noqa: F401 - 再导出，守卫测试从本模块取常量
    count_material_refs,
)
from .user_file_repair import ensure_copies, ensure_copy  # noqa: F401 - ensure_copies 对外门面

logger = logging.getLogger(__name__)

# 副本目录名（相对数据库文件所在目录）：与 referral_images、share_packages 同级。
USER_FILES_DIRNAME = "user_files"

# sources_json 里最多保留多少条来源：超过后丢最旧的，防止一份数据被几十个入口
# 反复引用时把这一列撑成无底洞。
_SOURCES_MAX = 50

# 落盘原名里的非法字符（保留中文、字母数字与 ._-，其余换下划线）。
_UNSAFE_NAME_CHARS = re.compile(r"[^\w.\-\u4e00-\u9fff]+")

# 回填的分批大小：yield_per 的取数批量，避免一次把大表整表载入内存。
_BACKFILL_BATCH = 200


def user_files_dir(bind=None) -> Path:
    """副本目录：文件型 SQLite 落在数据库同目录，其余回退到数据目录。

    与 ``referral_service.referral_images_dir`` 完全同一套规则：测试库（独立的文件
    路径）自动隔离，内存库等回退到 ``DATA_DIR``。
    """
    url = getattr(bind, "url", None)
    database = getattr(url, "database", None)
    if database and database != ":memory:" and Path(database).is_absolute():
        return Path(database).resolve().parent / USER_FILES_DIRNAME
    return DATA_DIR / USER_FILES_DIRNAME


def _safe_original_name(name: str) -> str:
    """把用户给的原名压成可以安全落盘的一段文件名（不带目录、无非法字符）。"""
    cleaned = re.split(r"[/\\]", (name or "").strip())[-1]
    cleaned = _UNSAFE_NAME_CHARS.sub("_", cleaned).strip("._") or "file"
    return cleaned[:120]


def _stored_name(sha: str, original_name: str) -> str:
    """落盘名：``<sha 前 16 位>-<安全化原名>``，保留扩展名，总长不超 160。"""
    safe = _safe_original_name(original_name)
    stem, dot, extension = safe.rpartition(".")
    if not dot or not stem:
        stem, dot, extension = safe, "", ""
    return f"{sha[:16]}-{stem[:100]}{dot}{extension}"[:160]


def _merge_source(row: UserFile, source_type: str, source_ref: str) -> None:
    """把一个来源并入该行的 ``sources_json``（JSON 数组，去重追加，超限丢最旧）。"""
    entry = {"source_type": source_type, "source_ref": source_ref}
    try:
        sources = json.loads(row.sources_json or "[]")
        if not isinstance(sources, list):
            sources = []
    except ValueError:
        sources = []
    if entry in sources:
        return
    sources.append(entry)
    row.sources_json = json.dumps(sources[-_SOURCES_MAX:], ensure_ascii=False)


def save_from_bytes(
    db: Session,
    content: bytes,
    *,
    original_name: str,
    mime: str,
    source_type: str,
    source_ref: str,
) -> int | None:
    """把一份字节内容登记为用户文件副本，返回 user_file 行 id（空内容返回 None）。

    同 ``sha256`` 已有行：把新来源并入 ``sources_json``，并**校验磁盘副本**
    （P5：缺失、大小不符或哈希不符就按这份原件补写）——此前命中即直接返回，于是
    "行在、文件没了"永远补不回来，「我的文件」预览永久 404、导出永久报缺失。
    否则写盘（磁盘上已有同 sha 文件时不重写）并插入一行。``original_name`` 会做
    服务端安全化，客户端给的任何路径成分都不会进落盘名。

    调用方通常忽略返回值；资料箱附件上传要拿 id 存进 ``material.files[].file_id``。
    """
    if not content:
        return None
    sha = hashlib.sha256(content).hexdigest()
    existing = db.execute(select(UserFile).where(UserFile.sha256 == sha)).scalar_one_or_none()
    if existing is not None:
        _merge_source(existing, source_type, source_ref)
        ensure_copy(user_files_dir(db.get_bind()), existing, content)
        db.commit()
        return int(existing.id)

    safe_name = _safe_original_name(original_name)
    disk_name = _stored_name(sha, safe_name)
    directory = user_files_dir(db.get_bind())
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / disk_name
    if not target.exists():
        target.write_bytes(content)

    row = UserFile(
        sha256=sha,
        disk_name=disk_name,
        original_name=safe_name[:255],
        mime=(mime or "application/octet-stream").strip()[:120] or "application/octet-stream",
        size=len(content),
        source_type=(source_type or "")[:40],
        source_ref=(source_ref or "")[:120],
    )
    _merge_source(row, source_type, source_ref)
    db.add(row)
    db.commit()
    logger.info("已保存用户文件副本 id=%s name=%s size=%s", row.id, row.original_name, row.size)
    return int(row.id)


def delete_user_file(db: Session, row: UserFile) -> None:
    """删掉一份副本行；磁盘文件只有"同 sha 的行都删光了"才删。

    按 sha256 去重意味着多行可能指向同一个 ``disk_name``：先删行再数同行，最后才动磁盘，
    否则会把另一行还在用的文件提前删掉（预览 404、导出缺失）。

    引用检查**不在本函数**：它属于业务（谁在引用这张图），由调用方先判定再调用这里。
    """
    disk_name = row.disk_name
    sha = row.sha256
    db.delete(row)
    db.flush()
    remaining = db.execute(select(UserFile.id).where(UserFile.sha256 == sha)).first()
    if remaining is None:
        path = user_files_dir(db.get_bind()) / disk_name
        try:
            path.unlink(missing_ok=True)
        except OSError:
            # 磁盘删不掉不该让接口失败：行已经没了，文件只是占空间，记一条 warning 即可。
            logger.warning("删除用户文件副本的磁盘文件失败：%s", disk_name, exc_info=True)
    db.commit()


def _decode_data_url(data_url: str) -> tuple[bytes, str]:
    """把 data URL（或无 ``data:`` 前缀的裸 base64）解码成字节与声明的 MIME。"""
    value = (data_url or "").strip()
    if not value:
        raise ValueError("空 data URL")
    mime = ""
    if value.casefold().startswith("data:"):
        header, separator, payload = value.partition(",")
        mime = header[5:].split(";", 1)[0].strip()
        if not separator or not payload:
            raise ValueError("data URL 缺少内容")
    else:
        payload = value
    content = base64.b64decode("".join(payload.split()), validate=False)
    if not content:
        raise ValueError("data URL 解码为空")
    return content, mime


def save_from_data_url(
    db: Session,
    data_url: str,
    *,
    source_type: str,
    source_ref: str,
    fallback_name: str = "",
    fallback_mime: str = "",
) -> None:
    """把一个 data URL（兼容裸 base64）保存为副本；解析失败只记 warning。"""
    try:
        content, mime = _decode_data_url(data_url)
    except (ValueError, binascii.Error, TypeError):
        logger.warning(
            "用户文件副本：data URL 解析失败，已跳过（source=%s:%s）", source_type, source_ref
        )
        return
    name = fallback_name or f"file-{sha_prefix(content)}"
    save_from_bytes(
        db,
        content,
        original_name=name,
        mime=mime or fallback_mime or "application/octet-stream",
        source_type=source_type,
        source_ref=source_ref,
    )


def sha_prefix(content: bytes) -> str:
    """没有原名时给副本起名的短指纹（仅用于展示，判重仍靠完整 sha256）。"""
    return hashlib.sha256(content).hexdigest()[:8]


def find_material_file(db: Session, material_id: int, name: str) -> UserFile | None:
    """反查某条资料的某个附件对应的副本行（只读；用于给历史附件补 file_id）。

    历史数据里 ``material.files`` 没有 ``file_id``，但图片的 data_url 早被
    ``_save_file_copies`` 落过副本。读取详情时按来源 + 安全化后的原名反查，命中就
    在**响应里**补上 id（不写库）——老图片因此也能用「另存为」，不必重新上传。

    判据与 ``GET /api/user-files/lookup`` 同源（source_ref 同时匹配首次来源列与
    ``sources_json``）；原名比较用落盘安全化后的形态（``save_from_bytes`` 存的就是它）。
    只有一个候选且名字对不上时也认它：历史入口改造过原名，但这份资料确实只有一份副本。
    """
    ref = f"material:{int(material_id)}"
    rows = (
        db.query(UserFile)
        .filter(UserFile.source_type == "material")
        .filter(
            or_(
                UserFile.source_ref == ref,
                UserFile.sources_json.contains(f'"{ref}"'),
            )
        )
        .order_by(UserFile.id.asc())
        .all()
    )
    safe_name = _safe_original_name(name)
    for row in rows:
        if row.original_name == safe_name:
            return row
    return rows[0] if len(rows) == 1 else None

def _file_out(row: UserFile, refs: int = 0) -> dict:
    """回显结构：刻意不含 sha256 与 disk_name——它们是实现细节，不是给界面的。"""
    return {
        "id": row.id,
        "original_name": row.original_name,
        "mime": row.mime,
        "size": row.size,
        "source_type": row.source_type,
        "source_ref": row.source_ref,
        # #43 引用计数：这份原件被多少条未删除资料引用；删除/清理前必须先看它。
        "refs": refs,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def file_copy_refs(db: Session, file_id: int) -> int:
    """#43 副本被资料箱引用的条数（引用计数闸门的单一实现，删除前必须先调它）。"""
    return count_material_refs(db, file_id)


def list_file_copies(
    db: Session,
    *,
    page: int,
    page_size: int,
    source_type: str = "",
    keyword: str = "",
) -> dict:
    """文件副本库的分页列表（分页 / 来源过滤 / 原名模糊匹配 / 视图组装都在这里）。

    为什么放服务层：GET /api/user-files 只该做参数校验，而"分页 + 过滤"的口径
    与副本域其他读取入口是同一份，放在路由里等于让服务层再写一遍。
    """
    query = db.query(UserFile)
    if source_type.strip():
        query = query.filter(UserFile.source_type == source_type.strip())
    if keyword.strip():
        query = query.filter(UserFile.original_name.like(f"%{keyword.strip()}%"))
    total = query.count()
    rows = (
        query.order_by(UserFile.id.desc()).offset((page - 1) * page_size).limit(page_size).all()
    )
    items = [_file_out(row, refs=file_copy_refs(db, int(row.id))) for row in rows]
    return {"items": items, "total": total}


def lookup_file_copies(
    db: Session,
    *,
    source_type: str,
    source_ref: str = "",
    name: str = "",
) -> dict:
    """按来源精确反查文件副本（供岗位备注图等原入口直接取 raw 链接）。

    为什么放服务层：source_ref 同时匹配首次来源列与 sources_json 是副本表的唯一
    反查口径，路由只该把查询参数原样交下来。
    """
    query = db.query(UserFile).filter(UserFile.source_type == source_type.strip())
    if source_ref.strip():
        ref = source_ref.strip()
        query = query.filter(
            or_(UserFile.source_ref == ref, UserFile.sources_json.contains(f'"{ref}"'))
        )
    if name.strip():
        query = query.filter(UserFile.original_name == name.strip())
    rows = query.order_by(UserFile.id.asc()).all()
    return {"items": [{"id": row.id, "original_name": row.original_name} for row in rows]}


def backfill_missing_copies(db: Session) -> int:
    """幂等回填：扫描各表里的 data URL 字段补齐磁盘副本，返回处理的条目数。

    每个来源逐行逐条 try/except：任何一条坏了只跳过自己，不中断整轮。重复回填
    是安全的——同 sha 的保存会合并来源而不是加行。
    """
    processed = 0
    processed += _backfill_material_files(db)
    processed += _backfill_profile_photos(db)
    processed += _backfill_job_note_images(db)
    processed += _backfill_candidate_images(db)
    processed += _backfill_chat_attachments(db)
    return processed


def _backfill_material_files(db: Session) -> int:
    from ..models.material import Material

    processed = 0
    rows = db.query(Material).yield_per(_BACKFILL_BATCH)
    for material in rows:
        for item in material.files or []:
            if not isinstance(item, dict):
                continue
            data_url = str(item.get("data_url") or "")
            if not data_url:
                continue
            try:
                save_from_data_url(
                    db,
                    data_url,
                    source_type="material",
                    source_ref=f"material:{material.id}",
                    fallback_name=str(item.get("name") or ""),
                    fallback_mime=str(item.get("mime_type") or ""),
                )
                processed += 1
            except Exception:  # noqa: BLE001 - 单条失败不中断回填
                logger.warning(
                    "回填资料附件副本失败 material:%s", material.id, exc_info=True
                )
    return processed


def _backfill_profile_photos(db: Session) -> int:
    from ..models.profile import UserProfile

    processed = 0
    rows = db.query(UserProfile).yield_per(_BACKFILL_BATCH)
    for profile in rows:
        photo = str(profile.photo or "")
        if not photo:
            continue
        try:
            save_from_data_url(
                db,
                photo,
                source_type="photo",
                source_ref=f"profile:{profile.id}",
                fallback_name=f"profile-{profile.id}",
            )
            processed += 1
        except Exception:  # noqa: BLE001 - 单条失败不中断回填
            logger.warning("回填个人照片副本失败 profile:%s", profile.id, exc_info=True)
    return processed


def _backfill_job_note_images(db: Session) -> int:
    from ..models.job import Job

    processed = 0
    rows = db.query(Job).yield_per(_BACKFILL_BATCH)
    for job in rows:
        for index, data_url in enumerate(job.note_images or []):
            if not data_url:
                continue
            try:
                save_from_data_url(
                    db,
                    str(data_url),
                    source_type="job_note",
                    source_ref=f"job:{job.id}",
                    fallback_name=f"job-{job.id}-note-{index + 1}",
                )
                processed += 1
            except Exception:  # noqa: BLE001 - 单条失败不中断回填
                logger.warning("回填岗位备注图副本失败 job:%s", job.id, exc_info=True)
    return processed


def _backfill_candidate_images(db: Session) -> int:
    from ..models.material import CandidateJob

    processed = 0
    rows = db.query(CandidateJob).yield_per(_BACKFILL_BATCH)
    for candidate in rows:
        for index, data_url in enumerate(candidate.images or []):
            if not data_url:
                continue
            try:
                save_from_data_url(
                    db,
                    str(data_url),
                    source_type="candidate_image",
                    source_ref=f"candidate_job:{candidate.id}",
                    fallback_name=f"candidate-{candidate.id}-{index + 1}",
                )
                processed += 1
            except Exception:  # noqa: BLE001 - 单条失败不中断回填
                logger.warning(
                    "回填备选岗位截图副本失败 candidate_job:%s", candidate.id, exc_info=True
                )
    return processed


def _backfill_chat_attachments(db: Session) -> int:
    from ..models.assistant import ChatMessage

    processed = 0
    rows = db.query(ChatMessage).yield_per(_BACKFILL_BATCH)
    for message in rows:
        for item in message.attachments or []:
            if not isinstance(item, dict):
                continue
            data_url = str(item.get("data_url") or "")
            if not data_url:
                continue
            try:
                save_from_data_url(
                    db,
                    data_url,
                    source_type="chat_attachment",
                    source_ref=f"chat_message:{message.id}",
                    fallback_name=str(item.get("name") or ""),
                    fallback_mime=str(item.get("mime_type") or ""),
                )
                processed += 1
            except Exception:  # noqa: BLE001 - 单条失败不中断回填
                logger.warning(
                    "回填助手附件副本失败 chat_message:%s", message.id, exc_info=True
                )
    return processed


def schedule_backfill(path: Path | None = None) -> None:
    """在后台线程里跑一次回填，绝不抛错、绝不阻断调用方。

    ``path`` 为空时对**当前激活库**（``database.SessionLocal``）回填；给了路径
    （例如刚导入的数据集文件）则临时建引擎跑完即释放。切换/导入完成后各调一次，
    覆盖"数据集迁移后副本再生"。
    """

    def _run() -> None:
        try:
            if path is None:
                from .. import database as app_database

                with app_database.SessionLocal() as session:
                    backfill_missing_copies(session)
            else:
                from ..database import build_engine, database_url_for

                engine = build_engine(database_url_for(path))
                try:
                    with Session(engine) as session:
                        backfill_missing_copies(session)
                finally:
                    engine.dispose()
        except Exception:  # noqa: BLE001 - 后台线程绝不能把服务拖垮
            logger.warning("用户文件副本回填线程异常退出", exc_info=True)

    threading.Thread(target=_run, name="resumeforge-user-files-backfill", daemon=True).start()
