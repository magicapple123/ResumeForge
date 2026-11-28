# SPDX-License-Identifier: Apache-2.0
"""#22 外部简历岗位化建议：接口契约 + fragment 逐字校验。

只给建议不改字：
- 无文字 / 未绑岗位 / 超预算 → 422；模型未配置 → 400；
- 模型返回的 fragment 必须能在简历正文逐字找到，定位不到的整条丢弃并带 warning；
- 服务层纯函数 `_parse_items` 的命中 / 丢弃口径单独钉住。
"""

from __future__ import annotations

import json

import pytest
from app.models.job import Job
from app.schemas.setting import LLMConfig
from app.services import external_resume_suggestions as suggestions


class _FakeProvider:
    """按固定 JSON 应答的假调用器；不触网。"""

    def __init__(self, payload: dict) -> None:
        self._payload = payload

    async def chat(self, messages, *, thinking: bool = True):  # noqa: ANN001 - 与 provider 协议对齐
        return json.dumps(self._payload, ensure_ascii=False)


def _install_provider(monkeypatch, payload: dict) -> None:
    provider = _FakeProvider(payload)
    monkeypatch.setattr(
        "app.api.external_resume_suggestions.get_llm_config",
        lambda _db: LLMConfig(
            base_url="https://synthetic.invalid/v1", api_key="", model="synthetic-model"
        ),
    )
    monkeypatch.setattr(
        "app.api.external_resume_suggestions.create_provider", lambda _config: provider
    )


@pytest.fixture
def bound_resume(client, db_session):
    """挂了岗位、有正文的外部简历。"""
    job = Job(
        title="后端开发", company="示例科技", description="负责后端接口", requirements="熟悉 Python"
    )
    db_session.add(job)
    db_session.commit()
    response = client.post(
        "/api/external-resumes",
        files={
            "file": (
                "resume.txt",
                "张三 后端开发 负责接口开发".encode(),
                "text/plain",
            )
        },
        data={"job_id": str(job.id)},
    )
    assert response.status_code == 201, response.text
    return job, response.json()


def test_suggestions_keep_only_matching_fragment(monkeypatch, client, bound_resume):
    """命中片段保留；定位不到的整条丢弃，并累计一条省略警告。"""
    _install_provider(
        monkeypatch,
        {
            "suggestions": [
                {
                    "priority": "high",
                    "issue": "关键词偏弱",
                    "suggestion": "在经历里补充具体技术栈",
                    "fragment": "后端开发",
                },
                {
                    "priority": "low",
                    "issue": "另一条",
                    "suggestion": "补充量化结果",
                    "fragment": "这段原文根本不存在",
                },
            ]
        },
    )
    _job, record = bound_resume
    response = client.post(f"/api/external-resumes/{record['id']}/suggestions")
    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body["items"]) == 1
    assert body["items"][0]["fragment"] == "后端开发"
    assert any("定位到原文片段" in warning for warning in body["warnings"])


def test_no_text_returns_422(monkeypatch, client):
    """扫描件 / 图片型简历没有文字层：建议无从对照，422 且不落新版本。"""
    _install_provider(monkeypatch, {"suggestions": []})
    response = client.post(
        "/api/external-resumes",
        files={"file": ("scan.png", b"\x89PNG\r\n\x1a\n" + b"0" * 16, "image/png")},
    )
    assert response.status_code == 201, response.text
    resume = response.json()
    assert resume["has_text"] is False

    call = client.post(f"/api/external-resumes/{resume['id']}/suggestions")
    assert call.status_code == 422, call.text
    body = call.json()
    assert body["code"] == "no_text"
    assert body["detail"] == "这份简历没有提取到文字，无法生成岗位化建议"


def test_unbound_job_returns_422(monkeypatch, client):
    """没绑岗位：不存在"岗位化"，422。"""
    _install_provider(monkeypatch, {"suggestions": []})
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", "通用简历正文".encode(), "text/plain")},
    )
    assert response.status_code == 201, response.text
    resume = response.json()

    call = client.post(f"/api/external-resumes/{resume['id']}/suggestions")
    assert call.status_code == 422, call.text
    body = call.json()
    assert body["code"] == "no_job"
    assert body["detail"] == "先把这份简历关联到目标岗位，再生成岗位化建议"


def test_prepare_deleted_job_raises(monkeypatch, db_session, bound_resume):
    """关联岗位已被删除：服务层抛 job_deleted（接口层转 422）。"""
    from app.services import external_resumes as service

    _job, record = bound_resume
    row = service.get_external_resume(db_session, record["id"])
    monkeypatch.setattr(
        "app.services.external_resume_suggestions.trash.get_live",
        lambda _db, _model, _id: None,
    )
    with pytest.raises(suggestions.SuggestionsPreconditionError) as exc_info:
        suggestions.prepare_suggestions(db_session, row, provider=None, char_limit=100)
    assert exc_info.value.code == "job_deleted"


def test_job_without_jd_returns_422(monkeypatch, client, db_session):
    """岗位没有描述 / 任职要求：没有 JD 可对照，422 + job_no_jd。"""
    _install_provider(monkeypatch, {"suggestions": []})
    job = Job(title="后端开发", company="示例科技", description="", requirements="")
    db_session.add(job)
    db_session.commit()
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", "张三 后端开发".encode(), "text/plain")},
        data={"job_id": str(job.id)},
    )
    assert response.status_code == 201, response.text
    resume = response.json()

    call = client.post(f"/api/external-resumes/{resume['id']}/suggestions")
    assert call.status_code == 422, call.text
    body = call.json()
    assert body["code"] == "job_no_jd"
    assert body["detail"] == "岗位还没有填写描述，无法对照生成建议"


def test_no_model_configured_returns_400(client, bound_resume):
    """模型未配置：不让走到生成段，400 并指向设置。"""
    _job, record = bound_resume
    response = client.post(f"/api/external-resumes/{record['id']}/suggestions")
    assert response.status_code == 400, response.text


def test_parse_items_drops_non_matching_fragment():
    """服务层纯函数：片段不是正文子串就丢弃，命中数与丢弃数分别累计。"""
    payload = {
        "suggestions": [
            {"priority": "high", "issue": "A", "suggestion": "改 A", "fragment": "匹配段"},
            {"priority": "medium", "issue": "B", "suggestion": "改 B", "fragment": "查无此段"},
            {"issue": "缺优先级", "suggestion": "改 C", "fragment": "匹配段"},
        ]
    }
    items, dropped = suggestions._parse_items(
        json.dumps(payload, ensure_ascii=False), resume_text="正文里有匹配段"
    )
    assert len(items) == 2
    assert dropped == 1
    assert items[0].fragment == "匹配段"


def test_prepare_over_budget_raises(db_session, bound_resume):
    """合计字符超预算：准备段抛带 code 的前置异常（接口层转 422）。"""
    _job, record = bound_resume
    from app.services import external_resumes as service

    row = service.get_external_resume(db_session, record["id"])
    with pytest.raises(suggestions.SuggestionsPreconditionError, match="过长") as exc_info:
        suggestions.prepare_suggestions(db_session, row, provider=None, char_limit=1)
    assert exc_info.value.code == "too_long"
