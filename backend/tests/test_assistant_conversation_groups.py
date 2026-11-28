# SPDX-License-Identifier: Apache-2.0
"""条目 34：会话分组是派生视图，组级重命名 / 解散各走一条 UPDATE，且不跨 surface / 回收站。"""


def _conversation(client, title: str, surface: str = "page") -> dict:
    response = client.post(
        "/api/assistant/conversations", json={"title": title, "surface": surface}
    )
    assert response.status_code == 201
    return response.json()


def _set_group(client, conversation_id: int, name: str, surface: str = "page") -> dict:
    response = client.patch(
        f"/api/assistant/conversations/{conversation_id}?surface={surface}",
        json={"group_name": name},
    )
    assert response.status_code == 200
    return response.json()


def _list(client, surface: str = "page") -> list[dict]:
    response = client.get(f"/api/assistant/conversations?surface={surface}")
    assert response.status_code == 200
    return response.json()


def test_rename_group_updates_all_page_members_and_not_floating(client):
    first = _conversation(client, "字节一面")
    second = _conversation(client, "字节二面")
    floating = _conversation(client, "浮球里的字节", surface="floating")
    for item in (first, second):
        _set_group(client, item["id"], "字节")
    _set_group(client, floating["id"], "字节", surface="floating")

    response = client.post(
        "/api/assistant/conversations/groups/rename?surface=page",
        json={"from": "字节", "to": "字节跳动"},
    )
    assert response.status_code == 200
    assert response.json() == {"affected": 2}

    page_groups = {item["group_name"] for item in _list(client)}
    assert page_groups == {"字节跳动"}
    assert _list(client, "floating")[0]["group_name"] == "字节"


def test_rename_into_existing_group_merges_without_losing_conversations(client):
    first = _conversation(client, "A 组会话")
    second = _conversation(client, "B 组会话")
    _set_group(client, first["id"], "A")
    _set_group(client, second["id"], "B")

    response = client.post(
        "/api/assistant/conversations/groups/rename", json={"from": "A", "to": "B"}
    )
    assert response.status_code == 200
    assert response.json()["affected"] == 1

    merged = [item for item in _list(client) if item["group_name"] == "B"]
    assert {item["id"] for item in merged} == {first["id"], second["id"]}


def test_dissolve_group_clears_name_but_keeps_conversations(client):
    first = _conversation(client, "要解散的会话 1")
    second = _conversation(client, "要解散的会话 2")
    _set_group(client, first["id"], "临时组")
    _set_group(client, second["id"], "临时组")

    response = client.post(
        "/api/assistant/conversations/groups/dissolve?surface=page", json={"name": "临时组"}
    )
    assert response.status_code == 200
    assert response.json()["affected"] == 2

    listed = _list(client)
    assert {item["id"] for item in listed} >= {first["id"], second["id"]}
    assert all(
        item["group_name"] == "" for item in listed if item["id"] in {first["id"], second["id"]}
    )


def test_rename_same_group_is_noop_and_schema_rejects_blank(client):
    item = _conversation(client, "原名")
    _set_group(client, item["id"], "字节")

    same = client.post(
        "/api/assistant/conversations/groups/rename", json={"from": "字节", "to": "字节"}
    )
    assert same.status_code == 200
    assert same.json()["affected"] == 0

    blank = client.post(
        "/api/assistant/conversations/groups/rename", json={"from": "字节", "to": "   "}
    )
    assert blank.status_code == 422
