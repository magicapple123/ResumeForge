# SPDX-License-Identifier: Apache-2.0
"""ISSUE-007 P1-2 / P1-3 返工：api_key 预检、from_main 不送 list 子路径、正文锁基准。"""

from __future__ import annotations

import copy
import json

from app.schemas.setting import LLMConfig
from tests.document_test_support import entries_of
from tests.test_bilingual_variants import (
    _create_resume,
    _create_variant,
    _install_provider,
    _summary_path,
    _var_url,
)


def _prompt_segments(prompt: str) -> list[str]:
    for line in prompt.splitlines():
        if line.startswith("["):
            return json.loads(line)
    raise AssertionError("批量提示词里没有片段 JSON")


_LIST_CONTENT = {
    "name": "张示例",
    "summary": "负责合成数据的采集",
    "experience": [
        {
            "id": "expobj0001",
            "company": "示例科技有限公司",
            "role": "后端实习生",
            "description": ["把离线评测脚本接入 CI", "维护合成数据接口"],
            "point_ids": {"description": ["pnt0000001", "pnt0000002"]},
        }
    ],
}


class _EchoProvider:
    """按提示词里的片段数组回等长译文，并记录每批送模型的段。"""

    def __init__(self) -> None:
        self.batches: list[list[str]] = []

    async def chat(self, messages, *, thinking: bool = True):
        segments = _prompt_segments(messages[-1]["content"])
        self.batches.append(segments)
        return json.dumps(
            {"translations": [f"EN-{index}" for index in range(len(segments))]},
            ensure_ascii=False,
        )


_LIST_VALUES = ["把离线评测脚本接入 CI", "维护合成数据接口"]


def _resume_with_list_field(client) -> int:
    """创建简历并把经历要点换成一个真正的 v2 `kind=="list"` 字段（带 values）。"""
    resume_id = _create_resume(client, _LIST_CONTENT)
    main = client.get(f"/api/resumes/{resume_id}").json()
    doc = main["content"]
    entry = entries_of(doc, "experience")[0]
    entry["items"] = [item for item in entry["items"] if item.get("text") not in _LIST_VALUES]
    entry["items"].append(
        {"kind": "list", "id": "it_desc000001", "key": "description", "values": _LIST_VALUES}
    )
    saved = client.put(
        f"/api/resumes/{resume_id}/content",
        json={"content": doc, "expected_revision": main["revision"]},
    )
    assert saved.status_code == 200, saved.text
    assert any(
        item.get("kind") == "list"
        for item in entries_of(saved.json()["content"], "experience")[0]["items"]
    )
    return resume_id


def test_from_main_translate_skips_list_subpaths(client, monkeypatch):
    resume_id = _resume_with_list_field(client)
    variant = _create_variant(client, resume_id, language="en-US")
    provider = _EchoProvider()
    _install_provider(monkeypatch, provider)

    resp = client.post(
        _var_url(resume_id, variant["id"], "/translate"),
        json={"target_language": "en-US", "from_main": True},
    )
    assert resp.status_code == 200, resp.text
    sent = [text for batch in provider.batches for text in batch]
    # list 子项（前端 isAdoptableItem 不收）不再送模型，field/text 照常翻。
    assert "把离线评测脚本接入 CI" not in sent
    assert "维护合成数据接口" not in sent
    assert "负责合成数据的采集" in sent
    assert "后端实习生" in sent


def test_translatable_paths_list_items_flag_keeps_legacy_default(client):
    from app.services.resume.bilingual_variants import translatable_paths

    doc = client.get(f"/api/resumes/{_resume_with_list_field(client)}").json()["content"]
    legacy = translatable_paths(doc)
    assert any(path.endswith((".0", ".1")) for path in legacy)
    aligned = translatable_paths(doc, list_items=False)
    assert aligned and not any(path.endswith((".0", ".1")) for path in aligned)


def test_translate_returns_400_when_api_key_missing(client, monkeypatch):
    resume_id = _create_resume(client)
    variant = _create_variant(client, resume_id, language="en-US")
    built: list[LLMConfig] = []
    monkeypatch.setattr(
        "app.api.resumes.get_llm_config",
        lambda db: LLMConfig(
            base_url="https://synthetic.invalid/v1", api_key="", model="synthetic-model"
        ),
    )
    monkeypatch.setattr("app.api.resumes.create_provider", lambda config: built.append(config))

    resp = client.post(
        _var_url(resume_id, variant["id"], "/translate"),
        json={"target_language": "en-US", "from_main": True},
    )
    assert resp.status_code == 400, resp.text
    assert "尚未配置大模型 API" in resp.json()["detail"]
    assert built == []


def test_adopt_from_main_ignores_stale_variant_content_lock(client, db_session):
    """旧变体带 lock_content，from_main 以主稿为底稿写入其它字段不应误报 409。"""
    from app.models.versions import ResumeVariant

    resume_id = _create_resume(client, _LIST_CONTENT)
    variant = _create_variant(client, resume_id, language="en-US")
    row = db_session.get(ResumeVariant, variant["id"])
    stale = copy.deepcopy(row.content)
    entry = entries_of(stale, "experience")[0]
    entry["lock_content"] = True
    for item in entry["items"]:
        if item.get("kind") == "text":
            item["text"] = "旧变体里的译文要点"
    row.content = stale
    db_session.commit()

    main = client.get(f"/api/resumes/{resume_id}").json()
    resp = client.post(
        _var_url(resume_id, variant["id"], "/adopt"),
        json={
            "items": [{"path": _summary_path(main["content"]), "text": "Translated summary"}],
            "from_main": True,
        },
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["applied_paths"] == [_summary_path(main["content"])]
    after = client.get(f"/api/resumes/{resume_id}").json()
    assert after["content"] == main["content"]
    assert after["revision"] == main["revision"]
