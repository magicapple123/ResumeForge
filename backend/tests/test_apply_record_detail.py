# SPDX-License-Identifier: Apache-2.0
"""单条投递记录端点（整改 #36）。

首页「最近投出去的」点一行 → ``/apply?tab=records&record=N``；记录页拿这个 id
直接取单条并打开抽屉。这里钉三件事：

1. 存在 → 200，字段与列表出口**同一份**（含 ``track_id`` 等派生字段）；
2. 不存在 → 404；
3. 已进回收站 → 404（软删对读接口不可见，与 ``DELETE /records/{id}`` 同口径）。
"""

import pytest
from app.models.apply import (
    ITEM_STATUS_SUCCESS,
    TASK_KIND_APPLY,
    TASK_STATUS_COMPLETED,
    ApplyTask,
    ApplyTaskItem,
)
from app.models.profile import utcnow


@pytest.fixture
def record(db_session) -> ApplyTaskItem:
    task = ApplyTask(
        kind=TASK_KIND_APPLY,
        status=TASK_STATUS_COMPLETED,
        total=1,
        processed=1,
        succeeded=1,
    )
    db_session.add(task)
    db_session.commit()
    item = ApplyTaskItem(
        task_id=task.id,
        job_title="产品经理",
        company="示例公司",
        status=ITEM_STATUS_SUCCESS,
        finished_at=utcnow(),
    )
    db_session.add(item)
    db_session.commit()
    db_session.refresh(item)
    return item


def test_read_one_record_matches_list_shape(client, db_session, record):
    listed = client.get("/api/apply/records?page=1&page_size=50").json()["items"]
    assert len(listed) == 1
    list_row = listed[0]

    got = client.get(f"/api/apply/records/{record.id}")
    assert got.status_code == 200, got.text
    body = got.json()
    assert body["id"] == record.id
    assert body["job_title"] == "产品经理"
    # 与列表同一份组装：字段集合逐字一致（前端抽屉可以直接复用列表行的类型）。
    assert set(body) == set(list_row)
    assert body["track_id"] == list_row["track_id"]


def test_read_one_record_404_when_missing(client):
    assert client.get("/api/apply/records/999999").status_code == 404


def test_read_one_record_404_when_trashed(client, db_session, record):
    assert client.delete(f"/api/apply/records/{record.id}").status_code == 204
    db_session.expire_all()
    assert client.get(f"/api/apply/records/{record.id}").status_code == 404
