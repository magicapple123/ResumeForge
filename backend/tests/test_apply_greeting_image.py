# SPDX-License-Identifier: Apache-2.0
"""T8 招呼语附带图片（一）：解析顺序、本地拒绝、临时文件清理、审计落库。

**全程不碰网络、不碰真站**。执行链（真 runner + 记录型假 CDP）在
``test_apply_greeting_image_chain.py``；共用的假件在 ``greeting_image_support.py``。

真站的三项未知（「发送图片」按钮 DOM、内嵌 input vs 系统文件选择器、是否需要二次确认）
见 ``services/sites/boss_apply_image.py`` 开头——**本文件证明不了它们**，整卡状态因此是
``blocked``。

覆盖的判据（对应台账第 10 条与 02-tasks.md 的验收清单）：
1. 解析顺序：行内 ``image_ids`` → 全局 ``greeting_image_id`` → 不发图；
2. 超 2 MB / 超 4 张在本地就明确拒绝（**不**偷偷降采样把图压到能发）；
3. 临时文件在成功路径与异常路径**都**被删掉（目录里不残留用户截图）；
4. 审计：四要素都落库，且日志里**不抄文件名**。
"""

from __future__ import annotations

from pathlib import Path

import pytest
from app.models.user_file import UserFile
from app.services.apply.greeting_image import (
    GreetingImageError,
    GreetingImageSetting,
    get_greeting_image_setting,
    normalize_image_ids,
    record_image_result,
    resolve_image_ids,
    save_greeting_image_setting,
    stage_greeting_images,
)
from app.services.user_files import user_files_dir
from greeting_image_support import (
    gif_bytes,
    item_of,
    jpeg_bytes,
    noise_png_bytes,
    png_bytes,
    store,
    temp_dirs,
    transparent_png_bytes,
    webp_bytes,
)
from test_apply_task_runner import _setup_task

# ===== 1. 解析顺序：行内 > 全局 > 不发 =====


def test_inline_image_ids_win_over_the_global_default():
    """行内有值就用行内的，且**不看**总开关：那是用户对这一条岗位的显式选择。"""
    setting = GreetingImageSetting(enabled=True, image_id=3)

    assert resolve_image_ids([7, 9], setting) == [7, 9]
    assert resolve_image_ids(["7"], GreetingImageSetting(enabled=False, image_id=3)) == [7]


def test_the_global_default_is_used_only_when_the_row_has_none():
    setting = GreetingImageSetting(enabled=True, image_id=3)

    assert resolve_image_ids([], setting) == [3]
    assert resolve_image_ids(None, setting) == [3]


def test_the_global_default_is_ignored_while_the_toggle_is_off():
    """默认关是**真**默认：只设了图、没打开开关，就不发。"""
    assert resolve_image_ids([], GreetingImageSetting(enabled=False, image_id=3)) == []


def test_nothing_is_sent_when_neither_source_is_set():
    assert resolve_image_ids([], GreetingImageSetting()) == []
    assert resolve_image_ids(None, GreetingImageSetting()) == []


def test_image_ids_are_normalized_deduplicated_and_keep_their_order():
    """库里的 JSON 是用户可编辑的脏数据：脏值丢掉、重复去掉、顺序保留。"""
    assert normalize_image_ids([5, "5", 0, -2, True, "x", None, 5, 9]) == [5, 9]
    assert normalize_image_ids(None) == []
    assert normalize_image_ids([]) == []


def test_the_setting_defaults_to_off_and_no_default_image(db_session):
    setting = get_greeting_image_setting(db_session)

    assert setting.enabled is False
    assert setting.image_id is None


def test_saving_a_setting_refuses_an_image_that_no_longer_exists(db_session):
    """存一个不存在的 id 会让失败晚到投递那一刻，而设置页完全看不出来 → 当场拒绝。"""
    with pytest.raises(GreetingImageError) as excinfo:
        save_greeting_image_setting(db_session, enabled=True, image_id=999999)

    assert "已不在文件副本库里" in str(excinfo.value)
    assert get_greeting_image_setting(db_session) == GreetingImageSetting()


def test_saving_a_setting_round_trips_through_the_kv_table(db_session):
    file_id = store(db_session, png_bytes(), "截图.png", "image/png")

    save_greeting_image_setting(db_session, enabled=True, image_id=file_id)

    assert get_greeting_image_setting(db_session) == GreetingImageSetting(True, file_id)


# ===== 2. 落临时文件 + 本地拒绝（超 2 MB / 超 4 张 / 非图片）=====


def test_staging_writes_one_temp_file_per_image_and_cleanup_removes_the_directory(db_session):
    before = temp_dirs()
    first = store(db_session, png_bytes(8, 8), "图一.png", "image/png")
    second = store(db_session, png_bytes(10, 10), "图二.png", "image/png")

    staging = stage_greeting_images(db_session, [first, second])

    assert temp_dirs() - before == {staging.directory.name}
    assert staging.paths() and all(Path(path).exists() for path in staging.paths())
    # PNG 在暂存前已转 JPEG：临时文件扩展名必须是 .jpg，不能再交 .png 给站点控件。
    assert sorted(path.suffix for path in staging.directory.iterdir()) == [".jpg", ".jpg"]
    assert staging.file_ids() == [first, second]

    staging.cleanup()

    assert temp_dirs() - before == set()
    assert not staging.directory.exists()


def test_more_than_four_images_are_rejected_before_anything_is_staged(db_session):
    before = temp_dirs()
    ids = [
        store(db_session, png_bytes(8, 8 + index), f"图{index}.png", "image/png")
        for index in range(5)
    ]

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, ids)

    assert "一次最多上传 4 个图片" in str(excinfo.value)
    assert temp_dirs() - before == set(), "被拒之前不该先建临时目录"


def test_an_image_over_two_megabytes_is_rejected_instead_of_shrunk(db_session):
    """**不偷偷降采样**：超限就是超限（台账第 10 条禁止为"能发"绕开 attachments 的体积限制）。"""
    content = noise_png_bytes(1100)
    assert len(content) > 2 * 1024 * 1024, "样本本身必须真的超过 2 MB，否则这条用例什么都没验"
    file_id = store(db_session, content, "大截图.png", "image/png")

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, [file_id])

    assert "不能超过 2 MB" in str(excinfo.value)


# ===== 2b. 站点控件只收 jpg/gif：PNG/WebP 暂存前转 JPEG =====


def _staged_path(staging, index: int = 0) -> Path:
    return Path(staging.paths()[index])


def test_png_is_transcoded_to_jpeg_before_staging(db_session):
    file_id = store(db_session, png_bytes(10, 10), "图.png", "image/png")

    staging = stage_greeting_images(db_session, [file_id])
    try:
        path = _staged_path(staging)
        assert path.suffix == ".jpg"
        assert path.read_bytes()[:3] == b"\xff\xd8\xff"
    finally:
        staging.cleanup()


def test_webp_is_transcoded_to_jpeg_before_staging(db_session):
    file_id = store(db_session, webp_bytes(10, 10), "图.webp", "image/webp")

    staging = stage_greeting_images(db_session, [file_id])
    try:
        path = _staged_path(staging)
        assert path.suffix == ".jpg"
        assert path.read_bytes()[:3] == b"\xff\xd8\xff"
    finally:
        staging.cleanup()


def test_jpeg_is_passed_through_unchanged(db_session):
    original = jpeg_bytes(10, 10)
    file_id = store(db_session, original, "图.jpg", "image/jpeg")

    staging = stage_greeting_images(db_session, [file_id])
    try:
        path = _staged_path(staging)
        assert path.suffix == ".jpg"
        assert path.read_bytes() == original
    finally:
        staging.cleanup()


def test_gif_is_passed_through_unchanged(db_session):
    original = gif_bytes(10, 10)
    file_id = store(db_session, original, "图.gif", "image/gif")

    staging = stage_greeting_images(db_session, [file_id])
    try:
        path = _staged_path(staging)
        assert path.suffix == ".gif"
        assert path.read_bytes() == original
    finally:
        staging.cleanup()


def test_transparent_png_is_flattened_on_white_before_jpeg(db_session):
    file_id = store(db_session, transparent_png_bytes(10, 10), "透明.png", "image/png")

    staging = stage_greeting_images(db_session, [file_id])
    try:
        from PIL import Image

        with Image.open(_staged_path(staging)) as image:
            assert image.mode == "RGB"
            assert image.getpixel((0, 0)) == (255, 255, 255)
    finally:
        staging.cleanup()


def test_unreadable_image_is_rejected_with_an_actionable_message(db_session):
    """文件头对得上 BMP、内容却解不开：转码失败必须翻成面向用户的错误，不能静默超时。"""
    broken = b"BM" + b"\x00" * 64
    file_id = store(db_session, broken, "坏图.bmp", "image/bmp")

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, [file_id])

    assert "解码" in str(excinfo.value) or "格式" in str(excinfo.value)


def test_a_non_image_copy_is_rejected_with_a_readable_reason(db_session):
    file_id = store(db_session, b"just some notes\n", "笔记.txt", "text/plain")

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, [file_id])

    assert "不是图片" in str(excinfo.value)


def test_the_temp_directory_is_removed_when_a_later_image_fails(db_session):
    """**异常路径的真覆盖**：第一张合格、第二张读不出来 → 整目录必须消失。"""
    before = temp_dirs()
    good = store(db_session, png_bytes(), "好图.png", "image/png")
    broken = store(db_session, png_bytes(9, 9), "坏图.png", "image/png")
    stored = db_session.query(UserFile).filter_by(id=broken).one()
    (user_files_dir(db_session.get_bind()) / stored.disk_name).unlink()

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, [good, broken])

    assert "磁盘副本读不出来" in str(excinfo.value)
    assert temp_dirs() - before == set(), "异常路径也必须把临时目录删干净"


# ===== 2c. 边界：原图 ≤2 MB、转 JPEG 后 >2 MB（按降采样阶梯压进 / 压不进如实拒） =====


def _checker_png(side: int) -> bytes:
    """1px 黑白棋盘 PNG：PNG 体积极小（可压缩），重编码 JPEG(q88) 反而可超 2 MB。"""
    import io

    from PIL import Image

    row_even = bytes([255, 255, 255, 0, 0, 0]) * (side // 2)
    row_odd = bytes([0, 0, 0, 255, 255, 255]) * (side // 2)
    image = Image.frombytes("RGB", (side, side), (row_even + row_odd) * (side // 2))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def _direct_jpeg_bytes(raw: bytes) -> bytes:
    import io

    from PIL import Image

    buffer = io.BytesIO()
    with Image.open(io.BytesIO(raw)) as image:
        image.convert("RGB").save(buffer, format="JPEG", quality=88, optimize=False)
    return buffer.getvalue()


def test_png_within_two_mb_is_downscaled_when_jpeg_transcode_exceeds_two_mb(db_session) -> None:
    """原图 PNG ≈60 KB ≤ 2 MB，但直接转 JPEG 已 > 2 MB → 允许按降采样阶梯压进 2 MB。"""
    raw = _checker_png(2048)
    assert len(raw) <= 2 * 1024 * 1024
    assert len(_direct_jpeg_bytes(raw)) > 2 * 1024 * 1024, "样本必须让直出 JPEG 超 2 MB"

    file_id = store(db_session, raw, "棋盘大图.png", "image/png")
    staging = stage_greeting_images(db_session, [file_id])
    try:
        path = _staged_path(staging)
        assert path.suffix == ".jpg"
        written = path.read_bytes()
        assert len(written) <= 2 * 1024 * 1024
        from PIL import Image

        with Image.open(path) as image:
            assert image.format == "JPEG"
            # 2048 降到 1800 档（_DOWNSCALE_STEPS 第二档）才压进 2 MB。
            assert max(image.size) == 1800
    finally:
        staging.cleanup()


def test_transcode_that_cannot_fit_two_mb_is_rejected_honestly(db_session, monkeypatch) -> None:
    """降采样阶梯走完仍 > 2 MB → convert_to_jpeg 抛错，暂存链路如实拒绝且不留临时目录。"""
    from app.services import image_conversion

    monkeypatch.setattr(image_conversion, "_DOWNSCALE_STEPS", (2400,))
    raw = _checker_png(2048)
    file_id = store(db_session, raw, "棋盘大图.png", "image/png")
    before = temp_dirs()

    with pytest.raises(GreetingImageError) as excinfo:
        stage_greeting_images(db_session, [file_id])

    assert "转码后仍超过 2 MB" in str(excinfo.value)
    assert temp_dirs() - before == set()


def test_format_fallback_copy_matches_the_real_upload_formats(monkeypatch) -> None:
    """兜底格式报错必须与真实入口一致：png/jpg/webp/gif 可传、发送前自动转 jpg/gif。"""
    from types import SimpleNamespace

    from app.services.apply import greeting_image as module

    monkeypatch.setattr(module, "_EXTENSION_BY_MIME", {})
    row = SimpleNamespace(original_name="怪图.png", disk_name="x.png", mime="image/png")

    with pytest.raises(GreetingImageError) as excinfo:
        module._prepare_bytes(row, png_bytes(8, 8))  # type: ignore[arg-type]

    message = str(excinfo.value)
    assert "png/jpg/webp/gif" in message
    assert "自动转为" in message
    assert "只支持 jpg/gif" not in message


# ===== 3. 审计：四要素都落库，且不往日志里抄文件名 =====


def test_record_image_result_writes_the_audit_quadruple(db_session) -> None:
    task = _setup_task(db_session, 1)
    item = item_of(db_session, task)
    item.queue_item_id = 4242
    db_session.commit()

    record_image_result(
        db_session,
        item,
        status="upload_failed",
        detail="找不到上传控件",
        file_ids=[7, 8],
    )

    item = item_of(db_session, task)
    assert (item.queue_item_id, item.image_status, item.image_target) == (
        4242,
        "upload_failed",
        "greeting_image",
    )
    assert item.image_file_ids == [7, 8]
    assert item.image_finished_at is not None


def test_the_result_is_exposed_to_the_records_api(db_session) -> None:
    """记录行要带出图片结果（``sent`` / ``upload_failed`` / ``skipped``）与一句诊断。"""
    from app.services.apply._records import _record_out

    task = _setup_task(db_session, 1)
    item = item_of(db_session, task)
    item.image_status = "upload_failed"
    item.image_target = "greeting_image"
    item.image_detail = "已把图片交给页面，但没有看到图片消息出现在会话里"
    db_session.commit()

    out = _record_out(item, jd_changed=False)

    assert out.image_status == "upload_failed"
    assert out.image_target == "greeting_image"
    assert "没有看到图片消息" in out.image_detail


def test_the_audit_log_never_copies_a_file_name(db_session, caplog) -> None:
    """日志里只写 id：文件名常常就是「张三-简历截图.png」，落进日志等于抄了一份个人信息。"""
    import logging

    from app.services.apply import greeting_image as module

    task = _setup_task(db_session, 1)
    item = item_of(db_session, task)
    item.queue_item_id = 4243
    db_session.commit()

    with caplog.at_level(logging.INFO, logger=module.__name__):
        record_image_result(db_session, item, status="sent", detail="已发出 1 张", file_ids=[7])

    assert "queue_item_id=4243" in caplog.text
    assert "result=sent" in caplog.text
    # 四要素里的 file_id 是 id，不是名字：任何 `.png` 文件名都不该出现在这行日志里。
    assert ".png" not in caplog.text
