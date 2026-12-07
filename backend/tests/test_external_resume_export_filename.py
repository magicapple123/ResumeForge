# SPDX-License-Identifier: Apache-2.0
"""Q5：导出外部简历原件时文件名三选一（原件名 / 当前名称 / 临时自定义）。

判据见规格 Q5（299-342）：默认 `current` 保持历史行为；`original` 用上传原件名；
`custom` 清洗后**自动补原扩展名**（已带则不重复）；空名 / 超长 422；字节与 MIME
完全不变；带 `revision_id` 时原件名取那一版。详情与版本列表都要回显 `original_name`，
否则前端弹窗没法预览"原件名"这一项。
"""

from __future__ import annotations

from urllib.parse import unquote

_BODY = b"Zhang San\nPython backend engineer with 5 years\n"


def upload(client, name: str = "resume.txt", content: bytes = _BODY) -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": (name, content, "text/plain")},
    )
    assert response.status_code == 201, response.text
    return response.json()


def disposition_name(response) -> str:
    """从 Content-Disposition 里取出文件名（兼容 filename= 与 filename*= 两种形态）。"""
    header = response.headers["content-disposition"]
    assert header.startswith("attachment"), header
    if "filename*=" in header.lower():
        encoded = header.split("''", 1)[1]
        return unquote(encoded)
    return header.split('filename="', 1)[1].split('"', 1)[0]


def download(client, resume_id: int, **params):
    return client.get(
        f"/api/external-resumes/{resume_id}/file",
        params={"download": "true", **params},
    )


def test_default_mode_is_the_current_name_plus_the_original_extension(client):
    """不传 `filename_mode` 时就是历史行为：简历通内展示名 + 原扩展名。"""
    row = upload(client, "uploaded.txt")
    client.patch(f"/api/external-resumes/{row['id']}", json={"name": "简历名称"})

    response = download(client, row["id"])

    assert response.status_code == 200
    assert disposition_name(response) == "简历名称.txt"
    # inline 预览不受影响。
    assert client.get(f"/api/external-resumes/{row['id']}/file").status_code == 200


def test_original_mode_uses_the_uploaded_file_name(client):
    row = upload(client, "uploaded.txt")
    client.patch(f"/api/external-resumes/{row['id']}", json={"name": "改名后"})

    response = download(client, row["id"], filename_mode="original")

    assert response.status_code == 200
    assert disposition_name(response) == "uploaded.txt"
    assert response.content == _BODY
    assert response.headers["content-type"].startswith("text/plain")


def test_current_mode_does_not_double_the_extension(client):
    """用户改名时自己写了 `.txt`，不该变成 `foo.txt.txt`。"""
    row = upload(client, "uploaded.txt")
    client.patch(f"/api/external-resumes/{row['id']}", json={"name": "foo.txt"})

    response = download(client, row["id"])

    assert disposition_name(response) == "foo.txt"


def test_custom_mode_appends_the_original_extension(client):
    row = upload(client, "uploaded.txt")

    plain = download(client, row["id"], filename_mode="custom", custom_name="临时名字")
    assert plain.status_code == 200
    assert disposition_name(plain) == "临时名字.txt"

    already = download(client, row["id"], filename_mode="custom", custom_name="已有.txt")
    assert disposition_name(already) == "已有.txt"
    # 字节始终是原件：自定义文件名不改内容。
    assert already.content == _BODY


def test_custom_mode_sanitizes_illegal_characters(client):
    """路径分隔符、引号与 CRLF 不能拼进头里（Content-Disposition 注入）。"""
    row = upload(client, "uploaded.txt")

    response = download(
        client,
        row["id"],
        filename_mode="custom",
        custom_name='a/b\\c:d*e?f"g<h>i|j\r\nk',
    )

    assert response.status_code == 200
    name = disposition_name(response)
    for bad in '/\\:*?"<>|':
        assert bad not in name, name
    assert "\r" not in name and "\n" not in name
    assert name.endswith(".txt")


def test_custom_mode_rejects_empty_and_too_long_names(client):
    row = upload(client, "uploaded.txt")

    empty = download(client, row["id"], filename_mode="custom", custom_name="   ")
    assert empty.status_code == 422, empty.text

    blank = download(client, row["id"], filename_mode="custom", custom_name="..")
    assert blank.status_code == 422, blank.text

    too_long = download(client, row["id"], filename_mode="custom", custom_name="名" * 300)
    assert too_long.status_code == 422, too_long.text


def test_unknown_mode_is_rejected(client):
    row = upload(client, "uploaded.txt")

    response = download(client, row["id"], filename_mode="whatever")

    assert response.status_code == 422


def test_detail_and_revisions_expose_the_original_name(client):
    row = upload(client, "uploaded.txt")
    detail = client.get(f"/api/external-resumes/{row['id']}").json()
    assert detail["original_name"] == "uploaded.txt"

    blocks = client.get(f"/api/external-resumes/{row['id']}/blocks").json()["blocks"]
    edited = client.post(
        f"/api/external-resumes/{row['id']}/edit",
        json={"block_id": blocks[0]["block_id"], "text": "second version line"},
    )
    assert edited.status_code == 200, edited.text

    revisions = client.get(f"/api/external-resumes/{row['id']}/revisions").json()["items"]
    assert revisions, revisions
    assert all(item["original_name"] == "uploaded.txt" for item in revisions), revisions


def test_history_revision_can_be_exported_under_its_original_name(client):
    row = upload(client, "first-version.txt", b"first version line\n")
    blocks = client.get(f"/api/external-resumes/{row['id']}/blocks").json()["blocks"]
    edited = client.post(
        f"/api/external-resumes/{row['id']}/edit",
        json={"block_id": blocks[0]["block_id"], "text": "second version line"},
    )
    assert edited.status_code == 200, edited.text
    oldest = client.get(f"/api/external-resumes/{row['id']}/revisions").json()["items"][-1]

    response = download(
        client,
        row["id"],
        revision_id=oldest["id"],
        filename_mode="original",
    )

    assert response.status_code == 200
    assert disposition_name(response) == "first-version.txt"
    assert b"first version line" in response.content
