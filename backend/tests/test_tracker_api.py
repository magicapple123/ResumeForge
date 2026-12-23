# SPDX-License-Identifier: Apache-2.0
"""求职进度的 HTTP 面：路由顺序、CRUD、导出与错误码。

识别导入（两步：``/parse`` 预览、``/apply`` 确认写入）已随旧链路整条下线，
本文件不再覆盖；``/parse`` / ``/apply`` 应返回 404。
"""

import json

VALID = {
    "company": "示例科技",
    "title": "后端开发实习生",
    "status": "applied",
    "applied_at": "2026-09-18",
}


# ===== 路由与 CRUD =====


def test_fixed_paths_are_not_swallowed_by_the_id_route(client):
    """``/export`` 走自己的处理函数；已下线的 ``/parse`` / ``/apply`` 不再有 POST 处理器。"""
    assert client.get("/api/tracker/export").status_code == 200
    assert client.post("/api/tracker/parse", json={"text": "没有公司名的一段话"}).status_code in (
        404,
        405,
    )
    assert client.post("/api/tracker/apply", json={"items": []}).status_code in (404, 405)


def test_create_read_update_delete(client):
    created = client.post("/api/tracker", json=VALID)
    assert created.status_code == 201
    track_id = created.json()["id"]
    assert created.json()["company"] == "示例科技"

    fetched = client.get(f"/api/tracker/{track_id}")
    assert fetched.status_code == 200

    updated = client.put(
        f"/api/tracker/{track_id}",
        json={**VALID, "status": "interview", "stage_note": "二面"},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "interview"

    assert client.delete(f"/api/tracker/{track_id}").status_code == 204
    assert client.get(f"/api/tracker/{track_id}").status_code == 404
    assert client.delete(f"/api/tracker/{track_id}").status_code == 404


def test_list_returns_items_and_funnel_counts(client):
    client.post("/api/tracker", json=VALID)
    client.post("/api/tracker", json={**VALID, "title": "算法实习生", "status": "offer"})

    body = client.get("/api/tracker").json()
    assert body["total"] == 2
    assert body["offer_count"] == 1
    assert body["active_count"] == 1
    # 没有的状态也要出现在计数里，界面不用再补 0。
    assert body["status_counts"]["rejected"] == 0


def test_list_truncates_note_and_evidence_but_detail_keeps_full_text(client):
    """列表的 note/evidence 是预览（截断加省略号），全文只在详情接口——主读路径不拖大字段。"""
    long_note = "很长的备注" * 100  # 500 字 > TRACK_NOTE_PREVIEW_CHARS(200)
    created = client.post("/api/tracker", json={**VALID, "note": long_note})
    assert created.status_code == 201
    track_id = created.json()["id"]

    listed = client.get("/api/tracker").json()["items"][0]
    assert listed["note"].endswith("…")
    assert len(listed["note"]) == 200 + 1  # 截断位 + 省略号

    detail = client.get(f"/api/tracker/{track_id}").json()
    assert detail["note"] == long_note


def test_invalid_filters_are_rejected(client):
    assert client.get("/api/tracker", params={"status": "不存在"}).status_code == 422
    assert client.get("/api/tracker/export", params={"status": "不存在"}).status_code == 422
    assert client.get("/api/tracker/export", params={"format": "xml"}).status_code == 422


def test_a_record_needs_company_and_title(client):
    assert client.post("/api/tracker", json={"title": "后端开发"}).status_code == 422


# ===== 已废弃失败列的向后兼容垫片（QA R1）=====

# 0070 的三个自由文本失败列；真实现已换成 0073 的投递任务项稳定码。
RETIRED_FAILURE_KEYS = {"failure_step", "failure_target", "failure_reason"}
LEGACY_FAILURE_PAYLOAD = {
    "failure_step": "filling",
    "failure_target": "chat_input",
    "failure_reason": "页面改版，选择器失效",
}


def _track_columns(db_session) -> set[str]:
    """当前库里 ``application_track`` 的列名（用来证明这三列无处可落）。"""
    from sqlalchemy import inspect

    return {
        column["name"] for column in inspect(db_session.get_bind()).get_columns("application_track")
    }


def test_create_tolerates_retired_failure_keys_and_stores_none_of_them(client, db_session):
    """旧客户端仍会 POST 那三列：**静默丢弃**——201 而不是 422，且一处都不落库。

    ``TrackRecordIn`` 是 ``extra="forbid"``：没有垫片时这三个键会从"被接收"变成 422，
    那是对外契约的断崖式变更。垫片只丢这三个键，其它未知键仍然 422（见下一条用例）。
    """
    created = client.post("/api/tracker", json={**VALID, **LEGACY_FAILURE_PAYLOAD})
    assert created.status_code == 201
    body = created.json()
    assert RETIRED_FAILURE_KEYS.isdisjoint(body)

    track_id = body["id"]
    # 详情与列表都不吐出这三列（契约里已经没有它们）。
    assert RETIRED_FAILURE_KEYS.isdisjoint(client.get(f"/api/tracker/{track_id}").json())
    assert RETIRED_FAILURE_KEYS.isdisjoint(client.get("/api/tracker").json()["items"][0])
    # 库里也没有这三列：不是"存了空串"，而是根本没有落点。
    assert RETIRED_FAILURE_KEYS.isdisjoint(_track_columns(db_session))


def test_update_tolerates_retired_failure_keys(client):
    """PUT 与 POST 同一条契约：整体替换时带上旧键也不能 422。"""
    created = client.post("/api/tracker", json=VALID)
    track_id = created.json()["id"]

    updated = client.put(
        f"/api/tracker/{track_id}",
        json={**VALID, "status": "interview", **LEGACY_FAILURE_PAYLOAD},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "interview"
    assert RETIRED_FAILURE_KEYS.isdisjoint(updated.json())


def test_the_shim_does_not_relax_extra_forbid(client):
    """垫片只认这三个名字：换个近义键仍然 422（``extra="forbid"`` 的严格性没被放宽）。"""
    assert (
        client.post("/api/tracker", json={**VALID, "failure_stage": "filling"}).status_code == 422
    )


# ===== 导出 =====


def test_csv_export_downloads_with_a_filename(client):
    client.post("/api/tracker", json=VALID)
    response = client.get("/api/tracker/export", params={"format": "csv"})
    assert response.status_code == 200
    assert "attachment" in response.headers["Content-Disposition"]
    assert "text/csv" in response.headers["content-type"]
    # BOM：没有它 Excel 打开中文列名是乱码。
    assert response.text.startswith("﻿")
    assert "示例科技" in response.text


def test_json_export_uses_readable_labels(client):
    client.post("/api/tracker", json={**VALID, "status": "offer"})
    response = client.get("/api/tracker/export", params={"format": "json"})
    body = json.loads(response.text)
    assert body["总数"] == 1
    assert body["记录"][0]["状态"] == "Offer"


def test_export_follows_the_current_filter(client):
    client.post("/api/tracker", json=VALID)
    client.post("/api/tracker", json={**VALID, "title": "算法实习生", "status": "offer"})
    response = client.get("/api/tracker/export", params={"format": "json", "status": "offer"})
    body = json.loads(response.text)
    assert body["总数"] == 1
    assert body["记录"][0]["岗位"] == "算法实习生"


# ===== 导出流式化（批次 C4）=====


def test_csv_export_streaming_matches_to_csv_byte_for_byte(client, db_session):
    """流式端点的产物必须与一次性 ``to_csv`` 字节级一致（语义与产物兼容优先）。"""
    from app.services.tracker import list_tracks, to_csv

    client.post("/api/tracker", json=VALID)
    client.post(
        "/api/tracker", json={**VALID, "company": "备注\r\n含换行", "note": "第一行\n第二行"}
    )

    response = client.get("/api/tracker/export", params={"format": "csv"})
    expected = to_csv(list_tracks(db_session, limit=None))
    assert response.text == expected


def test_csv_export_streams_a_large_list(client, db_session):
    """600 条（超过列表 500 兜底）导出：文件名计数、行数与内容完整。"""
    from app.models.tracker import ApplicationTrack

    rows = [
        ApplicationTrack(
            company=f"公司{i:03d}",
            company_key=f"公司{i:03d}",
            title="批量岗",
            title_key="批量岗",
            status="applied",
            applied_at="2026-09-18",
            stage_note="",
            next_action="",
            next_action_date=None,
            note=f"备注 {i}",
        )
        for i in range(600)
    ]
    db_session.add_all(rows)
    db_session.commit()

    response = client.get("/api/tracker/export", params={"format": "csv"})
    assert response.status_code == 200
    assert "attachment" in response.headers["Content-Disposition"]
    assert (
        "%E6%B1%82%E8%81%8C%E8%BF%9B%E5%BA%A6-600%E6%9D%A1"
        in response.headers["Content-Disposition"]
    )
    # BOM + 表头 + 600 条数据行；TestClient 会把流式 body 聚齐。
    lines = response.text.lstrip("﻿").splitlines()
    assert len(lines) == 601
    assert lines[0].startswith("公司,岗位,状态")
    # 排序与列表一致（阶段序 → updated_at/id 倒序）：最后写入的（公司599）在最前。
    assert lines[-1] == "公司000,批量岗,已投递,,2026-09-18,,,,备注 0"
    assert lines[1] == "公司599,批量岗,已投递,,2026-09-18,,,,备注 599"


# ===== 申请状态回读已整条移除（原条目 4）=====


def test_the_probe_endpoints_are_gone(client):
    """四个回读端点全部消失：路由不存在 → 404/405，而不是 422（那是参数错，说明还在）。

    保留一个"能调用但永远失败"的端点比删掉更糟：用户会以为只是网络问题而反复重试。
    """
    for call in (
        lambda: client.get("/api/tracker/probe/settings"),
        lambda: client.put("/api/tracker/probe/settings", json={}),
        lambda: client.post("/api/tracker/probe", json={}),
        lambda: client.post("/api/tracker/probe/page", json={}),
        lambda: client.post("/api/tracker/probe/daily", json={}),
    ):
        assert call().status_code in (404, 405), "回读端点仍然存在"


def test_the_probe_schemas_are_gone_from_the_module():
    """schema 也要跟着删干净：留着半套 schema 会让下一个人以为回读只是"暂时关了"。"""
    from app.schemas import tracker as tracker_schemas

    assert not [name for name in dir(tracker_schemas) if name.startswith("TrackProbe")]
    assert not [name for name in dir(tracker_schemas) if "Probe" in name]
