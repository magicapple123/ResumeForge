# SPDX-License-Identifier: Apache-2.0
"""技能包归档成员读取（zip / tar.gz）。

从 ``skill_install`` 拆出：下载与候选扫描留在出网层，这里只负责把归档里的文本 / 脚本
成员读出来、按上限分流。被跳过的成员记成 ``(路径, 原因)``，不连坐整包。
"""

from __future__ import annotations

import io
import tarfile
import zipfile

from ..schemas.skill import MAX_SKILL_FILE_CHARS
from .skill_members import SkillImportError, SkillSourceTooLarge, member_kind

# 解压后的总预算（压缩包可以很小而解压极大）。超预算按"包太大"拒绝，不逐成员放水。
MAX_UNPACKED_BYTES = 64 * 1024 * 1024

MemberList = list[tuple[str, bytes]]
SkippedList = list[tuple[str, str]]


def _member_cap() -> int:
    return MAX_SKILL_FILE_CHARS * 4


def _read_zip_members(data: bytes) -> tuple[MemberList, SkippedList]:
    kept: MemberList = []
    skipped: SkippedList = []
    total = 0
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for info in archive.infolist():
            if info.is_dir():
                continue
            path = info.filename.replace("\\", "/")
            if member_kind(path) is None:
                skipped.append((path, "二进制或不支持的文件类型，已跳过"))
                continue
            if info.file_size > _member_cap():
                # 单个成员超限不再连坐整包：记为跳过，所在候选标 blocked。
                skipped.append((path, f"{path} 超过单个文件上限，已跳过"))
                continue
            with archive.open(info) as handle:
                raw = handle.read(_member_cap() + 1)
            total += len(raw)
            if len(raw) > _member_cap() or total > MAX_UNPACKED_BYTES:
                raise SkillSourceTooLarge("技能包解压后过大，已拒绝导入")
            kept.append((path, raw))
    return kept, skipped


def _read_tar_members(data: bytes) -> tuple[MemberList, SkippedList]:
    kept: MemberList = []
    skipped: SkippedList = []
    total = 0
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as archive:
        for info in archive.getmembers():
            if not info.isfile():
                continue
            path = info.name.replace("\\", "/")
            if member_kind(path) is None:
                skipped.append((path, "二进制或不支持的文件类型，已跳过"))
                continue
            if info.size > _member_cap():
                skipped.append((path, f"{path} 超过单个文件上限，已跳过"))
                continue
            handle = archive.extractfile(info)
            if handle is None:
                skipped.append((path, "文件读不出内容（权限或链接成员），已跳过"))
                continue
            with handle:
                raw = handle.read(_member_cap() + 1)
            total += len(raw)
            if len(raw) > _member_cap() or total > MAX_UNPACKED_BYTES:
                raise SkillSourceTooLarge("技能包解压后过大，已拒绝导入")
            kept.append((path, raw))
    return kept, skipped


def read_members(data: bytes, kind: str) -> tuple[MemberList, SkippedList]:
    """按归档形态读出**文本与脚本**成员（二进制直接跳过，不读进内存）。

    ``skipped`` 是 ``(路径, 原因)``：被跳过的成员不进候选，原因随警告展示给用户。
    """
    if kind == "zip":
        try:
            return _read_zip_members(data)
        except zipfile.BadZipFile as exc:
            raise SkillImportError("下载到的文件不是有效的 zip 压缩包") from exc
    if kind == "tar":
        try:
            return _read_tar_members(data)
        except tarfile.TarError as exc:
            raise SkillImportError("下载到的文件不是有效的 tar.gz 压缩包") from exc
    raise SkillImportError("只支持 .zip 与 .tar.gz 技能包")


__all__ = ["MemberList", "SkippedList", "read_members"]
