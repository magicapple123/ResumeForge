# SPDX-License-Identifier: Apache-2.0
"""``/api/mcp`` 的接口用例（台账 #28 §5）。

**自带一个 app**：本批次不允许改 ``application_routers.py``（路由表是别的泳道的写入点），
所以这里直接 ``include_router(mcp.router)`` 并覆盖 ``get_db``。这样用例验的是路由本身
（状态码、请求/响应字段、错误映射），而不是"有没有人替我注册"。

响应里不回显 env 的值——只有 ``env_keys``。stdio 服务器的令牌不该出现在浏览器、日志和
截图里，这条用 ``env_keys`` 与"值不出现"两个方向各钉一次。
"""

from __future__ import annotations

import pytest
from app.api import mcp as mcp_api
from app.database import SessionLocal, get_db
from fastapi import FastAPI
from fastapi.testclient import TestClient
from tests.mcp_fake_http import Recorder, serve


@pytest.fixture
def api_client():
    def override_get_db():
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app = FastAPI()
    app.include_router(mcp_api.router)
    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app, client=("127.0.0.1", 50000)) as client:
        yield client
    app.dependency_overrides.clear()


def _payload(**overrides):
    body = {
        "name": "demo",
        "transport": "http",
        "url": "http://127.0.0.1:8123/mcp",
        "enabled": True,
        "read_only": True,
    }
    body.update(overrides)
    return body


def test_create_list_and_delete(api_client):
    created = api_client.post("/api/mcp/servers", json=_payload())
    assert created.status_code == 201, created.text
    server = created.json()
    assert server["name"] == "demo"
    assert server["tools"] == []
    assert server["visible_tool_count"] == 0

    listed = api_client.get("/api/mcp/servers")
    assert listed.status_code == 200
    assert [item["name"] for item in listed.json()["servers"]] == ["demo"]

    removed = api_client.delete(f"/api/mcp/servers/{server['id']}")
    assert removed.status_code == 204
    assert api_client.get("/api/mcp/servers").json()["servers"] == []


def test_private_endpoint_is_rejected_with_readable_detail(api_client):
    response = api_client.post("/api/mcp/servers", json=_payload(url="http://169.254.169.254/x"))
    assert response.status_code == 400
    assert "链路本地" in response.json()["detail"]


def test_duplicate_name_is_rejected(api_client):
    assert api_client.post("/api/mcp/servers", json=_payload()).status_code == 201
    again = api_client.post("/api/mcp/servers", json=_payload())
    assert again.status_code == 400
    assert "已被占用" in again.json()["detail"]


def test_stdio_enable_requires_local_execution_confirmation(api_client):
    body = {
        "name": "local",
        "transport": "stdio",
        "command": "python",
        "args": ["-m", "demo_server"],
        "enabled": True,
    }
    rejected = api_client.post("/api/mcp/servers", json=body)
    assert rejected.status_code == 400
    assert "当前用户权限" in rejected.json()["detail"]

    accepted = api_client.post("/api/mcp/servers", json={**body, "accept_local_execution": True})
    assert accepted.status_code == 201, accepted.text
    created = accepted.json()
    # 完整命令行必须回显：用户要能随时看到自己同意了哪条命令。
    assert created["command_line"] == "python -m demo_server"


def test_stdio_disabled_does_not_require_confirmation(api_client):
    body = {"name": "local", "transport": "stdio", "command": "python", "enabled": False}
    assert api_client.post("/api/mcp/servers", json=body).status_code == 201


def test_env_values_are_never_echoed(api_client):
    body = {
        "name": "local",
        "transport": "stdio",
        "command": "python",
        "env": {"DEMO_TOKEN": "super-secret-value"},
        "enabled": False,
    }
    created = api_client.post("/api/mcp/servers", json=body)
    assert created.status_code == 201
    assert created.json()["env_keys"] == ["DEMO_TOKEN"]
    assert "super-secret-value" not in created.text
    assert "super-secret-value" not in api_client.get("/api/mcp/servers").text


def test_update_requires_existing_server(api_client):
    response = api_client.put("/api/mcp/servers/9999", json=_payload())
    assert response.status_code == 404


def test_update_transport_change_clears_tools(api_client):
    created = api_client.post("/api/mcp/servers", json=_payload()).json()
    api_client.put(
        f"/api/mcp/servers/{created['id']}/tools",
        json={"tools": [{"name": "get_weather", "read_only": True}]},
    )
    updated = api_client.put(
        f"/api/mcp/servers/{created['id']}",
        json=_payload(transport="stdio", command="python", url="", accept_local_execution=True),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["tools"] == []


def test_connection_test_lists_tools_without_calling_any(api_client):
    with serve() as (url, recorder):
        created = api_client.post("/api/mcp/servers", json=_payload(url=url)).json()
        response = api_client.post(f"/api/mcp/servers/{created['id']}/test")

    assert response.status_code == 200, response.text
    body = response.json()
    assert [item["name"] for item in body["tools"]] == ["get_weather"]
    assert body["hidden_write_tools"] == 1
    assert body["protocol_version"] == "2025-06-18"
    # 只做 initialize + tools/list，**没有任何 tools/call**。
    assert "tools/call" not in recorder.methods()


def test_connection_test_failure_keeps_last_error(api_client):
    recorder = Recorder()
    recorder.status = 500
    with serve(recorder) as (url, _state):
        created = api_client.post("/api/mcp/servers", json=_payload(url=url)).json()
        failed = api_client.post(f"/api/mcp/servers/{created['id']}/test")
        listed = api_client.get("/api/mcp/servers").json()["servers"][0]

    assert failed.status_code == 400
    assert "500" in failed.json()["detail"]
    assert "500" in listed["last_error"]
    assert listed["last_ok_at"] is None


def test_whitelist_round_trip_and_visible_count(api_client):
    with serve() as (url, _state):
        created = api_client.post("/api/mcp/servers", json=_payload(url=url)).json()

    saved = api_client.put(
        f"/api/mcp/servers/{created['id']}/tools",
        json={
            "tools": [
                {"name": "get_weather", "description": "天气", "input_schema": {"type": "object"}},
                {"name": "delete_city"},
            ]
        },
    )
    assert saved.status_code == 200
    body = saved.json()
    assert [item["name"] for item in body["tools"]] == ["get_weather", "delete_city"]
    # 只读模式下写工具不下发，所以可见数是 1。
    assert body["visible_tool_count"] == 1


def test_unknown_server_endpoints_return_404(api_client):
    assert api_client.post("/api/mcp/servers/9999/test").status_code == 404
    assert api_client.put("/api/mcp/servers/9999/tools", json={"tools": []}).status_code == 404
    assert api_client.delete("/api/mcp/servers/9999").status_code == 404
