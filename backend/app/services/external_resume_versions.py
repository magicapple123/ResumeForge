# SPDX-License-Identifier: Apache-2.0
"""外部简历的历史版本链（#5）：写新版本、列版本、恢复到旧版本。

**版本语义是"只增不改"**：每次编辑 / 恢复都新增一条
``external_resume_revision``，谁也不删历史。``external_resume.file_id`` 永远指向
**最新**那份；``original_file_id`` 保留首次上传那份（"回到原件"）。

**为什么每次都写新 `user_file`**：`user_file` 是内容寻址（sha256）的共享登记，同一份
内容可能被资料照片 / 聊天附件引用，覆盖文件会连累别的入口。编辑产物写成一个新
`user_file` 正好复用它既有的去重、安全命名与备份收集。

**编辑后必须重新提取正文**：`text / text_chars / has_text` 是"用于面试"和文本检查的
输入，不刷新的话用户改完字，面试材料拿到的还是旧正文。
"""

from __future__ import annotations

import logging
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from typing import Any

from pypdf import PdfReader
from sqlalchemy.orm import Session

from ..models.apply import ApplyQueueItem, ApplyTaskItem
from ..models.external_resume import (
    SOURCE_EDIT,
    SOURCE_RECOGNIZE,
    SOURCE_RESTORE,
    SOURCE_UPLOAD,
    ExternalResume,
    ExternalResumeRevision,
)
from ..models.user_file import UserFile
from .document_text_parse import clean_pdf_text
from .external_resumes import SOURCE_TYPE, prepare_upload
from .user_files import save_from_bytes, user_files_dir

logger = logging.getLogger(__name__)

# 相邻两版都是编辑时，字数涨过这个倍数就标"可能已损坏"（#13 L1）。
_SUSPICIOUS_TEXT_GROWTH = 1.5


class RevisionFileMissing(Exception):
    """历史版本的文件在磁盘上缺失 / 路径越界（对外 404）。"""


def revision_of(
    row: ExternalResume, *, text: str, file_id: int, source: str
) -> ExternalResumeRevision:
    """构造一条版本快照（不落库）：字数与"有没有文字"从正文现算，不信任调用方。"""
    return ExternalResumeRevision(
        resume_id=int(row.id),
        file_id=int(file_id),
        text_chars=len(text),
        has_text=bool(text.strip()),
        source=source,
    )


def list_revisions(db: Session, row: ExternalResume) -> list[ExternalResumeRevision]:
    """按时间倒序列出历史版本（同一时刻再按 id 倒序，保证顺序稳定）。"""
    return (
        db.query(ExternalResumeRevision)
        .filter(ExternalResumeRevision.resume_id == row.id)
        .order_by(ExternalResumeRevision.created_at.desc(), ExternalResumeRevision.id.desc())
        .all()
    )


def get_revision(
    db: Session, row: ExternalResume, revision_id: int
) -> ExternalResumeRevision | None:
    """取属于这份外部简历的某个版本；别的简历的版本一律当不存在。"""
    return (
        db.query(ExternalResumeRevision)
        .filter(
            ExternalResumeRevision.id == revision_id,
            ExternalResumeRevision.resume_id == row.id,
        )
        .one_or_none()
    )


def path_of_file(db: Session, file_id: int) -> Path:
    """按 `user_file` 取磁盘路径；路径必须仍落在副本目录内。"""
    user_file = db.get(UserFile, file_id)
    if user_file is None:
        raise RevisionFileMissing("这一版的文件已不存在")
    directory = user_files_dir(db.get_bind()).resolve()
    candidate = (directory / user_file.disk_name).resolve()
    if candidate.parent != directory or not candidate.is_file():
        raise RevisionFileMissing("这一版的文件已不存在")
    return candidate


def _apply_version(
    db: Session,
    row: ExternalResume,
    *,
    file_id: int,
    source: str,
    text: str,
) -> ExternalResumeRevision:
    """把 `row` 指向这一版并追加一条历史（不 commit，由调用方统一提交）。"""
    row.file_id = int(file_id)
    row.text = text
    row.text_chars = len(text)
    revision = revision_of(row, text=text, file_id=file_id, source=source)
    db.add(revision)
    return revision


def record_upload(
    db: Session, row: ExternalResume, *, file_id: int, text: str
) -> ExternalResumeRevision:
    """上传时补第一版：`original_file_id` 与 `file_id` 都指向它。"""
    row.original_file_id = int(file_id)
    revision = revision_of(row, text=text, file_id=file_id, source=SOURCE_UPLOAD)
    db.add(revision)
    return revision


def persist_edit(
    db: Session,
    row: ExternalResume,
    *,
    content: bytes,
    original_name: str,
    mime: str,
) -> tuple[ExternalResumeRevision, list[str]]:
    """把编辑产物写成新版本并刷新正文，返回（新版本, 提取警告）。"""
    text, warnings = _extract(original_name or row.name, content)
    # #17 防御：旧版本有正文、新产物却提取不出任何文字，说明解析链路出了问题。
    # 这时绝不写 0 字新版本——在落盘 / 改 `file_id` / 追加版本之前就抛出去，
    # 原件、历史版本与当前记录都保持原样；接口层把 `ValueError` 映射成 422。
    if (row.text_chars or 0) > 0 and not text.strip():
        raise ValueError(
            "编辑后的文件没有提取到文字，原件与历史版本均未修改；请重试，或下载原件用本地工具修改"
        )
    save_from_bytes(
        db,
        content,
        original_name=original_name or row.name or "外部简历",
        mime=mime,
        source_type=SOURCE_TYPE,
        source_ref=f"edit:{row.id}",
    )
    digest = sha256(content).hexdigest()
    user_file = db.query(UserFile).filter(UserFile.sha256 == digest).one_or_none()
    if user_file is None:
        raise ValueError("编辑后的文件保存失败，请重试")

    revision = _apply_version(db, row, file_id=user_file.id, source=SOURCE_EDIT, text=text)
    db.commit()
    db.refresh(row)
    db.refresh(revision)
    logger.info(
        "外部简历已保存新版本 id=%s revision=%s chars=%s", row.id, revision.id, revision.text_chars
    )
    return revision, warnings


def persist_recognize(
    db: Session, row: ExternalResume, *, text: str
) -> tuple[ExternalResumeRevision, list[str]]:
    """把机器识别出的文字写成 ``source=recognize`` 的新版本（#31）。

    识别产物是纯文本：落一份 ``.txt`` 副本，版本链的"按文件重新提取正文"才不会断
    （对比 / 自愈链路都从那一版自己的文件取字）。**空结果绝不落库**——在改 `file_id` /
    追加版本之前就抛出去，原件与历史版本保持原样；接口层把 ``ValueError`` 映射成 422。
    """
    body = (text or "").strip()
    if not body:
        raise ValueError("识别结果为空，原件与历史版本均未修改；请重试或换更清晰的原件")
    stem = (row.name or "外部简历").rsplit(".", 1)[0] or "外部简历"
    save_from_bytes(
        db,
        body.encode("utf-8"),
        original_name=f"{stem}-recognized.txt",
        mime="text/plain",
        source_type=SOURCE_TYPE,
        source_ref=f"recognize:{row.id}",
    )
    digest = sha256(body.encode("utf-8")).hexdigest()
    user_file = db.query(UserFile).filter(UserFile.sha256 == digest).one_or_none()
    if user_file is None:
        raise ValueError("识别结果保存失败，请重试")

    revision = _apply_version(db, row, file_id=user_file.id, source=SOURCE_RECOGNIZE, text=body)
    db.commit()
    db.refresh(row)
    db.refresh(revision)
    logger.info(
        "外部简历识别文字已存新版本 id=%s revision=%s chars=%s",
        row.id,
        revision.id,
        revision.text_chars,
    )
    return revision, []


def restore(
    db: Session, row: ExternalResume, revision: ExternalResumeRevision
) -> tuple[ExternalResumeRevision, list[str]]:
    """恢复到某一版：**再写一条** `source=restore` 的新版本，不改写历史。"""
    path = path_of_file(db, revision.file_id)
    content = path.read_bytes()
    text, warnings = _extract(_extract_name(db, row, revision.file_id), content)
    new_revision = _apply_version(
        db, row, file_id=revision.file_id, source=SOURCE_RESTORE, text=text
    )
    db.commit()
    db.refresh(row)
    db.refresh(new_revision)
    logger.info("外部简历已恢复到 revision=%s（新版本 %s）", revision.id, new_revision.id)
    return new_revision, warnings


def revision_text(db: Session, row: ExternalResume, revision: ExternalResumeRevision) -> str:
    """取某一版历史版本的**正文**（用户点「对比」时才调）。

    版本表只存 ``text_chars`` / ``has_text``，不存正文：一份简历的正文可能有几万字，
    每个版本复制一份等于把同一段话在库里存 N 遍（编辑只改一段，95% 的字是重复的）。
    所以这里按需从那一版自己的文件里重新提取一次——成本是一次 pypdf / docx 解析，
    只发生在"打开对比"这一下，不在列表里。提取不出来时返回空串（前端按"这一版没有
    可比的正文"处理），绝不拿当前版本的正文冒充历史版本的内容。
    """
    path = path_of_file(db, revision.file_id)
    text, _warnings = _extract(_extract_name(db, row, revision.file_id), path.read_bytes())
    return text


# ── #36：版本汇总与手动清理 ──────────────────────────────────────────────

#: 不可删原因码（协议值，前端按它取译文）：当前版本 / 原件版本 / 被投递引用。
BLOCK_CURRENT = "current"
BLOCK_ORIGINAL = "original"
BLOCK_REFERENCED = "referenced"


class RevisionDeleteBlocked(Exception):
    """清理旧版本时存在不可删的版本：对外 409，``detail`` 面向用户。"""

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = 409


def reference_count(db: Session, resume_id: int) -> int:
    """这份简历被多少条投递记录引用（队列行 + 未软删的已执行条目）。

    投递快照只记简历 id、不记版本号，所以这是**简历级**计数：一旦这份简历进过投递，
    旧版本链整体按被引用处理（见 ``_block_reason``）。
    """
    queued = db.query(ApplyQueueItem).filter(ApplyQueueItem.external_resume_id == resume_id).count()
    tasks = (
        db.query(ApplyTaskItem)
        .filter(ApplyTaskItem.external_resume_id == resume_id)
        .filter(ApplyTaskItem.deleted_at.is_(None))
        .count()
    )
    return queued + tasks


def _block_reason(row: ExternalResume, revision: ExternalResumeRevision, ref_count: int) -> str:
    """这一版为什么不可删；空串表示可删。判定顺序：当前 > 原件 > 被引用。"""
    if int(revision.file_id) == int(row.file_id):
        return BLOCK_CURRENT
    if row.original_file_id is not None and int(revision.file_id) == int(row.original_file_id):
        return BLOCK_ORIGINAL
    if ref_count > 0:
        return BLOCK_REFERENCED
    return ""


def suspicious_ids(summaries: list[dict[str, Any]]) -> set[int]:
    """L1 体检（#13）：相邻两版都是 ``edit``，却出现"字数暴涨 >50%"或"从有字到没字"。

    2026-11-28 的事故版本正是这个形态（2,729 → 4,465 字，+63.6%）。只读已存字段，
    不解析 PDF——详情页每次打开都重解析会把坏文件（一次 14 s）拖成卡死。
    **这是提示不是判定**：正常编辑也可能一次补很多字，措辞用「可能已损坏」。
    """
    ordered = sorted(
        summaries,
        key=lambda item: (item["revision"].created_at, int(item["revision"].id)),
    )
    flagged: set[int] = set()
    previous = None
    for summary in ordered:
        revision = summary["revision"]
        if previous is not None and previous.source == "edit" and revision.source == "edit":
            lost_text = bool(previous.has_text) and not bool(revision.has_text)
            grew_text = int(previous.text_chars or 0) > 0 and int(
                revision.text_chars or 0
            ) > int(previous.text_chars) * _SUSPICIOUS_TEXT_GROWTH
            if lost_text or grew_text:
                flagged.add(int(revision.id))
        previous = revision
    return flagged


def revision_summaries(db: Session, row: ExternalResume) -> tuple[list[dict[str, Any]], int, int]:
    """版本汇总：每行带占用字节 / 可删性 / 原因码 / 引用计数；外加总版数与去重占用。

    字节按 ``file_id`` 去重求和——恢复会让两条版本指向同一个文件，重复计会把占用
    翻倍。文件行缺失（磁盘镜像被清）时大小按 0，不影响列表。
    """
    revisions = list_revisions(db, row)
    refs = reference_count(db, row.id)
    file_ids = {int(rev.file_id) for rev in revisions}
    size_by_file: dict[int, int] = {}
    if file_ids:
        files = db.query(UserFile).filter(UserFile.id.in_(file_ids)).all()
        size_by_file = {int(f.id): int(f.size or 0) for f in files}

    items: list[dict[str, Any]] = []
    seen_files: set[int] = set()
    total_bytes = 0
    for revision in revisions:
        size = size_by_file.get(int(revision.file_id), 0)
        if int(revision.file_id) not in seen_files:
            total_bytes += size
            seen_files.add(int(revision.file_id))
        reason = _block_reason(row, revision, refs)
        items.append(
            {
                "revision": revision,
                "size_bytes": size,
                "deletable": reason == "",
                "blocked_reason": reason,
                "ref_count": refs,
            }
        )
    return items, len(revisions), total_bytes


def cleanup_revisions(db: Session, row: ExternalResume, revision_ids: list[int]) -> int:
    """删除勾选的旧版本行；当前 / 原件 / 被引用的版本一律拒绝（409）。

    只删 ``external_resume_revision`` 行，**不动** `user_file` 磁盘镜像：文件可能被
    其它版本或资料引用，物理回收走资料箱自己的链路。
    """
    revisions = {rev.id: rev for rev in list_revisions(db, row)}
    refs = reference_count(db, row.id)

    blocked: list[str] = []
    targets: list[ExternalResumeRevision] = []
    for revision_id in dict.fromkeys(revision_ids):
        revision = revisions.get(revision_id)
        if revision is None:
            raise RevisionDeleteBlocked(f"版本 {revision_id} 不存在，刷新后再试。")
        reason = _block_reason(row, revision, refs)
        if reason:
            blocked.append(str(revision_id))
        else:
            targets.append(revision)

    if blocked:
        raise RevisionDeleteBlocked(
            f"选中的版本里有当前版本、原件或被投递引用的版本，不能删除：版本 {', '.join(blocked)}。"
        )

    for revision in targets:
        db.delete(revision)
    db.commit()
    return len(targets)


def _extract_name(db: Session, row: ExternalResume, file_id: int) -> str:
    """提取正文时该用哪个名字。

    `external_resume.name` 是**用户可改的显示名**（"黄岑果-阿里云-…-20261124" 这类），
    常常没有扩展名；而提取链路（`prepare_upload` / "是不是 PDF"）要靠扩展名分派。
    拿显示名去提取，短文档会被判成"没有文字层"，恢复之后正文就变成 0 字——实测 data
    副本里 id=8 恢复到上传版时正是这样。所以优先用**那一版文件自己的** `original_name`。
    """
    user_file = db.get(UserFile, file_id)
    if user_file is not None and (user_file.original_name or "").strip():
        return user_file.original_name
    return row.name


def _looks_like_pdf(name: str, content: bytes) -> bool:
    """是不是 PDF：先看内容魔数，再看后缀。

    只看后缀不够稳（显示名可能没有后缀，见 `_extract_name`）；只看魔数也不够全
    （有些导出的 PDF 头部带 BOM / 前导空白）。两条任一成立即可，代价最多是一次
    pypdf 直读——它在读不出来时会自己回落到空正文。
    """
    if content[:5] == b"%PDF-":
        return True
    return (name or "").lower().endswith(".pdf")


def _extract(name: str, content: bytes) -> tuple[str, list[str]]:
    """编辑产物重新提取正文；提取不出来时留空串并给一条警告（不吞掉整次保存）。

    `prepare_upload` 的 PDF 路径带"整页不足 30 字就按扫描页处理"的口径（那是给上传
    判断扫描件的），短文档会被它判成空正文。编辑产物不一样——我们刚刚在同一份文件上
    逐个字形读过、还写过覆盖层，它**确定**有文字层。所以这里在空正文时按 pypdf 再直读
    一遍（不做扫描页判定），避免"改完字、正文却变空"。
    """
    try:
        prepared = prepare_upload(name or "外部简历", content)
    except ValueError as exc:
        logger.info("编辑后的文件无法提取正文：%s", exc)
        return "", [f"新文件暂时无法提取正文：{exc}"]
    text = prepared.text
    if not text.strip() and _looks_like_pdf(name, content):
        text = _pdf_text_without_scan_heuristics(content)
    return text, list(prepared.warnings)


def _pdf_text_without_scan_heuristics(content: bytes) -> str:
    """按页直读 PDF 文字（pypdf 直读，不再预归一化 ``/Encoding``）。

    早先这里先把 ``/Encoding`` 改写成 ``/Identity-H`` 才能读到 fpdf2 导出件的字；换
    PDFium 之后归一化整条路径已删除，pypdf 直接读原始字节即可——它按 ``/ToUnicode``
    取字，不依赖 ``/Encoding`` 的名字。这类文件 pypdf 会在每个字前多吐一个 NUL，
    所以正文要过 :func:`clean_pdf_text`。
    """
    try:
        reader = PdfReader(BytesIO(content), strict=False)
        return "\n".join(
            clean_pdf_text(page.extract_text() or "") for page in reader.pages
        ).strip()
    except Exception:  # noqa: BLE001 - 读不出来就维持空正文，上面的警告已经说明
        logger.info("编辑产物直读正文失败", exc_info=True)
        return ""


__all__ = [
    "BLOCK_CURRENT",
    "BLOCK_ORIGINAL",
    "BLOCK_REFERENCED",
    "RevisionDeleteBlocked",
    "RevisionFileMissing",
    "cleanup_revisions",
    "get_revision",
    "list_revisions",
    "path_of_file",
    "persist_edit",
    "persist_recognize",
    "record_upload",
    "reference_count",
    "restore",
    "revision_of",
    "revision_summaries",
    "revision_text",
]
