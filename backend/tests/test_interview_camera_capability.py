# SPDX-License-Identifier: Apache-2.0
"""Q-12：镜头分析的"能力结论过期"判定。

单独成文件的理由：`test_interview_camera.py` 已贴 500 行预算（`test_file_size_budget.py`
是硬闸门），而这一组用例测的是另一条契约——**报告里存的是"当时怎么判的"**，
读取侧只做"现在能不能重跑"的补充判断，绝不改写历史 error。

两条口径钉在这里：
1. 写入时把 `vision_declared` 与能力表版本 `capabilities_version` 一起落进报告；
2. 读取时只有当"当时判不支持（False）+ 现在支持 + 老报告没判过"三者同时成立，
   才附 `capability_now_supported: True`，且**不改 `error`、不原地改 ORM 里的 dict**。
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest
from app.models.interview import InterviewSession
from app.services.interview import interview_camera as camera
from app.services.llm.capabilities import CAPABILITIES_VERSION
from tests.interview_target_support import start_interview as _start

# 最小 JPEG：normalize_image_attachment 只校验文件头与体积，不解码像素。
_JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 256 + b"\xff\xd9"


def _data_url(payload: bytes = _JPEG) -> str:
    import base64

    return "data:image/jpeg;base64," + base64.b64encode(payload).decode("ascii")


def _frame(**overrides) -> dict:
    values = {
        "face_visible": True,
        "gaze_at_camera": True,
        "head_stable": True,
        "framing_ok": True,
        "lighting_ok": True,
        "note": "",
    }
    values.update(overrides)
    return values


class _VisionProvider:
    """假 provider：只实现 chat，配置里带 model（能力判定读它）。"""

    config = SimpleNamespace(model="vision-test")

    def __init__(self, reply: str = "", *, error: Exception | None = None) -> None:
        self.reply = reply
        self.error = error

    async def chat(self, messages, *, thinking: bool = True) -> str:
        if self.error:
            raise self.error
        return self.reply


@pytest.fixture()
def session_id(client, db_session, monkeypatch):
    monkeypatch.setattr("app.api.interview._require_provider", lambda _db: (_VisionProvider(), "m"))

    async def ask(_turn):
        return "讲讲你最近做的一个项目", "", False

    monkeypatch.setattr("app.api.interview._ask_next_question", ask)
    response = _start(client, db_session)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_camera_report_records_what_the_declaration_was(client, session_id, monkeypatch):
    """报告里要留下"当时怎么判的"：vision_declared + 能力表版本。"""
    monkeypatch.setattr(
        "app.api.interview_camera._require_provider", lambda _db: (_VisionProvider(), "m")
    )
    monkeypatch.setattr(
        "app.api.interview_camera.resolve_capabilities",
        lambda _config: SimpleNamespace(vision=False),
    )
    response = client.post(
        f"/api/interview/{session_id}/camera-frames",
        json={"frames": [_data_url()] * 3},
    )
    assert response.status_code == 200, response.text
    payload = response.json()["camera"]
    assert payload["vision_declared"] is False
    assert payload["capabilities_version"] == CAPABILITIES_VERSION


def test_camera_report_records_declaration_when_vision_is_supported(
    client, session_id, monkeypatch
):
    provider = _VisionProvider(json.dumps({"frames": [_frame()] * 4}, ensure_ascii=False))
    monkeypatch.setattr("app.api.interview_camera._require_provider", lambda _db: (provider, "m"))
    monkeypatch.setattr(
        "app.api.interview_camera.resolve_capabilities",
        lambda _config: SimpleNamespace(vision=True),
    )
    response = client.post(
        f"/api/interview/{session_id}/camera-frames",
        json={"frames": [_data_url()] * 4},
    )
    assert response.status_code == 200, response.text
    assert response.json()["camera"]["vision_declared"] is True


def test_capability_now_supported_only_flags_stale_negative_conclusions():
    stale = {
        "score": 70,
        "camera": {"vision_declared": False, "error": "当时不支持", "score": None},
    }
    marked = camera.capability_now_supported(stale, vision_now=True)
    assert marked["camera"]["capability_now_supported"] is True
    # 原 error 一字不改：那是当时的事实，改写它会让人以为报告是刚跑出来的。
    assert marked["camera"]["error"] == "当时不支持"
    # 不能原地改：``session.report`` 就是 ORM 里的同一个 dict。
    assert "capability_now_supported" not in stale["camera"]

    # 现在仍然不支持 → 不加标记
    assert camera.capability_now_supported(stale, vision_now=False) is stale
    # 当时就支持的 → 不是"过期结论"，不加标记
    fresh = {"camera": {"vision_declared": True}}
    assert camera.capability_now_supported(fresh, vision_now=True) is fresh
    # 老报告没有这个字段 → 不推断
    legacy = {"camera": {"error": "未知"}}
    assert camera.capability_now_supported(legacy, vision_now=True) is legacy
    # 没有镜头段 → 原样返回
    assert camera.capability_now_supported({"score": 1}, vision_now=True) == {"score": 1}


def test_detail_read_marks_stale_camera_conclusion(client, db_session, session_id, monkeypatch):
    """读取侧重判：报告说"当时不支持"，而现在这个端点支持 → 补标记、保留原 error。"""
    session = db_session.get(InterviewSession, session_id)
    session.report = {
        "score": 70,
        "summary": "稳",
        "camera": {
            "vision_declared": False,
            "capabilities_version": 1,
            "insufficient": True,
            "score": None,
            "error": "当时模型未声明支持图像分析",
        },
    }
    db_session.commit()

    monkeypatch.setattr(
        "app.services.interview.interview_read.get_llm_config",
        lambda _db: SimpleNamespace(base_url="https://api.example.com/v1", model="m"),
    )
    monkeypatch.setattr(
        "app.services.interview.interview_read.resolve_capabilities",
        lambda _config: SimpleNamespace(vision=True),
    )
    body = client.get(f"/api/interview/{session_id}").json()
    assert body["report"]["camera"]["capability_now_supported"] is True
    assert body["report"]["camera"]["error"] == "当时模型未声明支持图像分析"

    # 反证：现在也还是不支持时不得出现这个标记（否则就是在骗用户"可以重跑"）。
    monkeypatch.setattr(
        "app.services.interview.interview_read.resolve_capabilities",
        lambda _config: SimpleNamespace(vision=False),
    )
    body = client.get(f"/api/interview/{session_id}").json()
    assert "capability_now_supported" not in body["report"]["camera"]
