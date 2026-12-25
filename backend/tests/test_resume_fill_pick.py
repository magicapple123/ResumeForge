# SPDX-License-Identifier: Apache-2.0
"""「智能排版」可选 AI 挑选端点（/layout/fill-plan/pick）的边界与回落契约。

覆盖：未配置（含缺 api_key）400、非法 choice 422、模型异常/输出畸形/超时/创建失败
均为受控 4xx/5xx（绝不裸 500）、结构化输出强制 ``thinking=False``、提示词只含数值摘要。
"""

from __future__ import annotations

import asyncio
import time
from types import SimpleNamespace

from app.services.llm.base import LLMError


def _make_resume(client, **overrides) -> int:
    payload = {
        "title": "智能排版 AI 挑选测试",
        "content": {"name": "李四", "summary": "计算机专业应届生。"},
        "job_id": None,
        **overrides,
    }
    response = client.post("/api/resumes/manual", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


class _FakeProvider:
    def __init__(self, reply: str | Exception | float):
        self.reply = reply
        self.request_deadline_seconds = None
        self.messages = None
        self.thinking_args: list[bool] = []

    async def chat(self, messages, *, thinking: bool = True):
        self.messages = messages
        self.thinking_args.append(thinking)
        if isinstance(self.reply, (int, float)):
            await asyncio.sleep(float(self.reply))
            return '{"choice": "regular-2-section_gap", "reason": "迟到的结果"}'
        if isinstance(self.reply, Exception):
            raise self.reply
        return self.reply


_PICK_BODY = {
    "candidates": [
        {
            "key": "regular-2-section_gap",
            "label": "区块间距收到 0.95",
            "direction": "tighten",
            "tier": "regular",
            "changes": [{"key": "section_gap", "before": 1.45, "after": 0.95}],
            "pages_needed": 1,
            "last_fill": 0.9,
            "readability": "末页最饱满",
        },
        {
            "key": "expand-section_gap-1.65",
            "label": "区块间距放大到 1.65",
            "direction": "expand",
            "tier": "regular",
            "changes": [{"key": "section_gap", "before": 1.45, "after": 1.65}],
            "pages_needed": 1,
            "last_fill": 0.86,
            "readability": "略松",
        },
    ],
    "summary": {"template": "minimal", "page_limit": 1, "pages_needed": 1},
}


def _patch_model(monkeypatch, provider, *, api_key: str = "sk-test") -> None:
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: SimpleNamespace(base_url="http://x", model="m", api_key=api_key),
    )
    monkeypatch.setattr("app.api.resumes.create_provider", lambda config: provider)


def test_pick_returns_400_when_model_is_not_configured(client, monkeypatch):
    resume_id = _make_resume(client)
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: SimpleNamespace(base_url="", model="", api_key=""),
    )
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 400
    assert "尚未配置大模型 API" in response.json()["detail"]


def test_pick_returns_400_when_api_key_missing_and_never_calls_provider(client, monkeypatch):
    """只配了 base_url/model 但 api_key 为空：按未配置拒绝，绝不能拿空 key 调模型。"""
    resume_id = _make_resume(client)
    provider = _FakeProvider('{"choice": "regular-2-section_gap", "reason": "不该被调用"}')
    factory_calls: list[object] = []
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: SimpleNamespace(base_url="http://x", model="m", api_key="  "),
    )

    def _factory(config):
        factory_calls.append(config)
        return provider

    monkeypatch.setattr("app.api.resumes.create_provider", _factory)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 400
    assert "尚未配置大模型 API" in response.json()["detail"]
    assert factory_calls == []
    assert provider.thinking_args == []


def test_pick_create_provider_exception_maps_to_502_not_500(client, monkeypatch):
    """create_provider 在准备段抛异常也不能漏成裸 500（run_sync 在受控 try 内）。"""
    resume_id = _make_resume(client)
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: SimpleNamespace(base_url="http://x", model="m", api_key="sk-test"),
    )

    def _boom(config):
        raise RuntimeError("bad provider config")

    monkeypatch.setattr("app.api.resumes.create_provider", _boom)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 502
    assert "AI 挑选" in response.json()["detail"]


def test_pick_returns_choice_disables_thinking_and_keeps_prompt_numeric(client, monkeypatch):
    resume_id = _make_resume(client)
    provider = _FakeProvider('{"choice": "regular-2-section_gap", "reason": "末页最饱满"}')
    _patch_model(monkeypatch, provider)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 200, response.text
    assert response.json() == {"choice": "regular-2-section_gap", "reason": "末页最饱满"}
    from app.api.resumes.layout_fill_routes import PICK_DEADLINE_SECONDS

    assert provider.request_deadline_seconds == PICK_DEADLINE_SECONDS
    # 结构化输出必须关闭 thinking，否则慢模型 5s 内出不来 JSON。
    assert provider.thinking_args == [False]
    sent = provider.messages[1]["content"]
    assert "regular-2-section_gap" in sent
    assert "末页最饱满" in sent


def test_pick_hard_timeout_returns_controlled_error(client, monkeypatch):
    """模型迟迟不返回：asyncio.wait_for 硬超时兜底，映射为受控 502 供前端回落。"""
    from app.api.resumes import layout_fill_routes

    resume_id = _make_resume(client)
    monkeypatch.setattr(layout_fill_routes, "PICK_DEADLINE_SECONDS", 0.05)
    provider = _FakeProvider(1.5)
    _patch_model(monkeypatch, provider)
    started = time.monotonic()
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    elapsed = time.monotonic() - started
    assert response.status_code == 502
    assert "超时" in response.json()["detail"]
    assert elapsed < 1.2, f"超时预算未生效，耗时 {elapsed:.2f}s"


def test_pick_rejects_unknown_choice_with_422(client, monkeypatch):
    resume_id = _make_resume(client)
    provider = _FakeProvider('{"choice": "not-a-candidate", "reason": "乱选"}')
    _patch_model(monkeypatch, provider)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 422


def test_pick_maps_malformed_model_output_to_502(client, monkeypatch):
    resume_id = _make_resume(client)
    provider = _FakeProvider("抱歉，我无法选择")
    _patch_model(monkeypatch, provider)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 502


def test_pick_maps_llm_error_to_502(client, monkeypatch):
    resume_id = _make_resume(client)
    provider = _FakeProvider(LLMError("模型超时"))
    _patch_model(monkeypatch, provider)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 502


def test_pick_returns_404_for_missing_resume(client):
    response = client.post("/api/resumes/999999/layout/fill-plan/pick", json=_PICK_BODY)
    assert response.status_code == 404


def test_pick_rejects_more_than_three_candidates(client):
    resume_id = _make_resume(client)
    body = {"candidates": [_PICK_BODY["candidates"][0]] * 4}
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan/pick", json=body)
    assert response.status_code == 422


def test_pick_request_forbids_extra_fields_and_body_content(client):
    """extra=forbid：候选里塞正文/CSS 或多余顶层字段一律 422，不会进入提示词。"""
    resume_id = _make_resume(client)
    url = f"/api/resumes/{resume_id}/layout/fill-plan/pick"
    dirty = {
        "candidates": [{**_PICK_BODY["candidates"][0], "content": "机密正文"}],
    }
    assert client.post(url, json=dirty).status_code == 422
    assert client.post(url, json={**_PICK_BODY, "content": "整份简历"}).status_code == 422
