# SPDX-License-Identifier: Apache-2.0
"""求职进度的核心规则：合并键归一化、状态取舍、增删改查、统计与导出。

识别导入的计划 / 预览 / 确认合并已随旧链路整条下线，本文件不再覆盖那部分；
保留下来的是手工写入路径与投递台接合点的口径。

这个模块唯一会误导用户的地方是**状态**：一个错的「面试中」会让人按面试去准备。
所以状态取舍用例重点全在这条上——尤其是"乱序通知不该把进度打回去"。
"""

from datetime import date

import pytest
from app.models.tracker import (
    SOURCE_APPLY,
    STATUS_APPLIED,
    STATUS_INTERVIEW,
    STATUS_OFFER,
    STATUS_REJECTED,
    STATUS_SCREENING,
    STATUS_UNKNOWN,
    normalize_key,
    resolve_status,
)
from app.schemas.tracker import TrackCreate, TrackRecordIn, TrackUpdate
from app.services.tracker import (
    create_track,
    delete_track,
    export_rows,
    list_tracks,
    record_applied,
    summarize,
    to_csv,
    to_json,
    update_track,
)
from pydantic import ValidationError


def _create(db_session, **overrides) -> TrackRecordIn:
    """按 TrackRecordIn 基线造一条手工记录，返回入库后的行。"""
    base = {
        "company": "示例科技",
        "title": "后端开发实习生",
        "status": STATUS_APPLIED,
    }
    base.update(overrides)
    payload = TrackCreate(**TrackRecordIn(**base).model_dump())
    return create_track(db_session, payload)


# ===== 归一化 =====


def test_normalize_key_ignores_spacing_case_and_fullwidth():
    assert normalize_key(" 示例 科技 ") == normalize_key("示例科技")
    assert normalize_key("ABC") == normalize_key("abc")
    assert normalize_key("ＡＢＣ") == normalize_key("abc")
    # 不同的东西不能被归一化成同一个：这两家是不同公司。
    assert normalize_key("示例科技") != normalize_key("示例科技有限公司")


# ===== 状态取舍 =====


def test_status_only_moves_forward():
    assert resolve_status(STATUS_INTERVIEW, STATUS_APPLIED) == STATUS_INTERVIEW
    assert resolve_status(STATUS_APPLIED, STATUS_SCREENING) == STATUS_SCREENING
    assert resolve_status(STATUS_INTERVIEW, STATUS_INTERVIEW) == STATUS_INTERVIEW


def test_rejection_always_wins():
    """拒信是决定性的：流程已经结束，之后不该再被任何通知复活。"""
    assert resolve_status(STATUS_OFFER, STATUS_REJECTED) == STATUS_REJECTED
    assert resolve_status(STATUS_INTERVIEW, STATUS_REJECTED) == STATUS_REJECTED
    assert resolve_status(STATUS_UNKNOWN, STATUS_REJECTED) == STATUS_REJECTED


def test_unknown_is_replaced_by_any_concrete_status():
    assert resolve_status(STATUS_UNKNOWN, STATUS_APPLIED) == STATUS_APPLIED
    assert resolve_status("", STATUS_SCREENING) == STATUS_SCREENING


def test_unknown_status_cannot_overwrite_a_concrete_one():
    # 模型把状态判成待确认时，不该把已有的明确状态抹掉。
    assert resolve_status(STATUS_INTERVIEW, STATUS_UNKNOWN) == STATUS_INTERVIEW


# ===== 与投递台的接合点 =====


def test_record_applied_creates_a_row_with_todays_date(db_session):
    from app.models.job import Job

    job = Job(title="后端开发实习生", company="示例科技")
    db_session.add(job)
    db_session.commit()

    record_applied(db_session, company="示例科技", title="后端开发实习生", job_id=job.id)
    db_session.commit()
    stored = list_tracks(db_session)[0]
    assert stored.status == STATUS_APPLIED
    assert stored.source == SOURCE_APPLY
    assert stored.applied_at == date.today().isoformat()
    assert stored.job_id == job.id


def test_record_applied_never_pulls_a_later_status_back(db_session):
    """用户已经手动推到「面试」了，投递台的批量任务又跑了一次同一个岗位。"""
    _create(db_session, status=STATUS_INTERVIEW)
    record_applied(db_session, company="示例科技", title="后端开发实习生")
    db_session.commit()
    assert list_tracks(db_session)[0].status == STATUS_INTERVIEW


def test_record_applied_skips_blank_snapshots(db_session):
    """岗位被删掉后条目上的快照可能是空的——别造一条「(空) · (空)」。"""
    record_applied(db_session, company="", title="后端开发")
    record_applied(db_session, company="示例科技", title="  ")
    db_session.commit()
    assert list_tracks(db_session) == []


def test_record_applied_records_resume_link_and_title(db_session):
    """投递条目带上简历时：进度落关联与标题快照（RF-17），快照列可直接读。"""
    from app.models.resume import ResumeRecord

    resume = ResumeRecord(title="后端岗位简历", content={})
    db_session.add(resume)
    db_session.commit()

    record_applied(
        db_session,
        company="示例科技",
        title="后端开发实习生",
        resume_id=resume.id,
        resume_title=resume.title,
    )
    db_session.commit()
    stored = list_tracks(db_session)[0]
    assert stored.resume_id == resume.id
    assert stored.resume_title == "后端岗位简历"


# ===== 增删改查与统计 =====


def test_crud_round_trip(db_session):
    created = _create(db_session)
    assert created.id
    assert created.company_key == normalize_key("示例科技")

    updated = update_track(
        db_session,
        created,
        TrackUpdate(company="示例科技", title="后端开发实习生", status=STATUS_OFFER, note="已接受"),
    )
    assert updated.status == STATUS_OFFER
    assert delete_track(db_session, created.id) is True
    assert delete_track(db_session, created.id) is False


def test_list_filters_and_orders_by_stage(db_session):
    _create(db_session, title="A 岗", status=STATUS_APPLIED)
    _create(db_session, title="B 岗", status=STATUS_INTERVIEW)
    _create(db_session, title="C 岗", status=STATUS_REJECTED)
    titles = [item.title for item in list_tracks(db_session)]
    # 面试排最前、结束的排最后：打开页面最想先看到还在推进的。
    assert titles[0] == "B 岗"
    assert titles[-1] == "C 岗"

    assert [item.title for item in list_tracks(db_session, status=STATUS_REJECTED)] == ["C 岗"]
    assert [item.title for item in list_tracks(db_session, keyword="A 岗")] == ["A 岗"]


def test_summarize_counts_each_stage_and_this_month(db_session):
    today = date.today().isoformat()
    _create(db_session, title="A 岗", status=STATUS_APPLIED, applied_at=today)
    _create(db_session, title="B 岗", status=STATUS_INTERVIEW, applied_at=today)
    _create(db_session, title="C 岗", status=STATUS_REJECTED, applied_at="2020-01-01")
    summary = summarize(db_session)
    assert summary["total"] == 3
    assert summary["status_counts"][STATUS_APPLIED] == 1
    assert summary["status_counts"][STATUS_INTERVIEW] == 1
    assert summary["active_count"] == 2  # 已投递 + 面试
    assert summary["rejected_count"] == 1
    assert summary["month_count"] == 2
    # 没有的状态也要出现在计数里，界面不用再补 0。
    assert summary["status_counts"][STATUS_OFFER] == 0


# ===== 导出 =====


def test_csv_export_has_a_bom_and_readable_status(db_session):
    _create(db_session, status=STATUS_INTERVIEW, note="换行\n备注")
    text = to_csv(list_tracks(db_session))
    # 不带 BOM 的 UTF-8 CSV 在 Excel 里中文是乱码，而这份文件最常见的用途就是丢进 Excel。
    assert text.startswith("﻿")
    assert "面试" in text
    # 换行必须被压平，否则一条记录会被拆成两行。
    assert "换行 备注" in text
    assert len(text.splitlines()) == 2


def test_json_export_carries_labels_not_raw_codes(db_session):
    import json

    _create(db_session, status=STATUS_OFFER)
    payload = json.loads(to_json(list_tracks(db_session)))
    assert payload["总数"] == 1
    assert payload["记录"][0]["状态"] == "Offer"


def test_export_rows_cover_every_column(db_session):
    _create(db_session)
    rows = export_rows(list_tracks(db_session))
    assert len(rows) == 1
    assert len(rows[0]) == 9


# ===== Schema 校验 =====


def test_records_must_identify_a_position():
    with pytest.raises(ValidationError):
        TrackRecordIn(title="后端开发")
    with pytest.raises(ValidationError):
        TrackRecordIn(company="示例科技")


def test_unknown_status_and_bad_dates_are_rejected():
    with pytest.raises(ValidationError):
        TrackRecordIn(company="A", title="B", status="大概吧")
    with pytest.raises(ValidationError):
        TrackRecordIn(company="A", title="B", status_date="2026-02-31")
    with pytest.raises(ValidationError):
        TrackRecordIn(company="A", title="B", applied_at="2026/09/18")
    # 留空是允许的：很多通知里根本没有日期。
    assert TrackRecordIn(company="A", title="B").status_date == ""


def test_retired_failure_keys_are_dropped_from_a_copy_of_the_payload():
    """兼容垫片要**静默丢弃** 0070 那三个键，且不能原地改调用方传进来的对象。

    旧客户端升级前还会把这三列塞进 payload；本模型是 ``extra="forbid"``，没有垫片
    就是 422（对外契约的断崖式变更）。同时钉住"只丢这三个键"：其它未知键仍要报错。
    """
    from types import MappingProxyType

    from app.schemas.tracker import RETIRED_TRACK_FAILURE_KEYS

    payload = {
        "company": "示例科技",
        "title": "后端开发",
        "failure_step": "filling",
        "failure_target": "chat_input",
        "failure_reason": "页面改版",
    }
    snapshot = dict(payload)

    record = TrackRecordIn.model_validate(payload)
    assert record.company == "示例科技"
    # 调用方的 dict 一个键都没少（复制一份再过滤，不是 pop 掉原对象）。
    assert payload == snapshot
    # 传进来的是只读 Mapping 也不能炸（说明垫片不依赖"能改"）。
    assert TrackRecordIn.model_validate(MappingProxyType(payload)).title == "后端开发"
    with pytest.raises(ValidationError):
        TrackRecordIn.model_validate({**snapshot, "failure_stage": "filling"})
    assert frozenset({"failure_step", "failure_target", "failure_reason"}) == (
        RETIRED_TRACK_FAILURE_KEYS
    )
