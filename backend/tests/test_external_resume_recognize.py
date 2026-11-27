# SPDX-License-Identifier: Apache-2.0
"""#31 扫描件 / 图片型外部简历「识别文字」：接口契约与落库纪律。

- 已有文字 → 422；识别结果为空 → 422 且**不落 0 字版本**；
- 识别模型 / OCR 都未配置 → 400；
- 识别成功：写 ``source=recognize`` 新版本，警告固定带「机器识别，需核对」；
- 识别链路复用 ``interview_material``，本文件只桩住识别段，落库走真实 versions 服务。
"""

from __future__ import annotations

from app.schemas.setting import LLMConfig
from app.services.interview.interview_material import ExtractedMaterial
from app.services.ocr.policy import OcrContext

PNG_STUB = b"\x89PNG\r\n\x1a\n" + b"0" * 16


def _install_ready(monkeypatch, material: ExtractedMaterial | None, *, fail: bool = False) -> None:
    """桩住准备段的模型 / OCR 配置与识别段；落库段保持真实。"""
    monkeypatch.setattr(
        "app.api.external_resume_recognize.load_ocr_context",
        lambda _db: OcrContext(engine="vision", api_key=""),
    )
    monkeypatch.setattr(
        "app.api.external_resume_recognize.get_llm_config",
        lambda _db: LLMConfig(
            base_url="https://synthetic.invalid/v1", api_key="", model="synthetic-model"
        ),
    )
    monkeypatch.setattr(
        "app.api.external_resume_recognize.create_provider", lambda _config: object()
    )

    if fail:

        async def _raise(_name, _raw, *, provider, ocr):  # noqa: ANN001 - 协议对齐
            from app.services.interview.interview_material import IMAGE_NOT_RECOGNIZED

            raise ValueError(IMAGE_NOT_RECOGNIZED)

        monkeypatch.setattr("app.services.external_resume_recognize.recognize_source", _raise)
    else:

        async def _material(_name, _raw, *, provider, ocr):  # noqa: ANN001 - 协议对齐
            return material

        monkeypatch.setattr("app.services.external_resume_recognize.recognize_source", _material)


def _upload_image(client) -> dict:
    response = client.post(
        "/api/external-resumes",
        files={"file": ("scan.png", PNG_STUB, "image/png")},
    )
    assert response.status_code == 201, response.text
    resume = response.json()
    assert resume["has_text"] is False
    return resume


def test_recognize_writes_recognize_version(monkeypatch, client):
    material = ExtractedMaterial(
        name="scan.png",
        text="张三 后端开发 负责接口开发",
        warnings=["第 2 页识别不完整"],
        parser="vision",
    )
    _install_ready(monkeypatch, material)
    resume = _upload_image(client)

    response = client.post(f"/api/external-resumes/{resume['id']}/recognize-text")
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["resume"]["has_text"] is True
    assert body["resume"]["current_source"] == "recognize"
    assert body["revision"]["source"] == "recognize"
    assert body["parser"] == "vision"
    assert any("机器识别，需核对" in warning for warning in body["warnings"])

    revisions = client.get(f"/api/external-resumes/{resume['id']}/revisions").json()
    sources = [item["source"] for item in revisions["items"]]
    assert "recognize" in sources


def test_recognize_empty_result_keeps_no_new_version(monkeypatch, client):
    """模型 / OCR 回空：422，历史版本不增加 0 字版本。"""
    _install_ready(monkeypatch, None, fail=True)
    resume = _upload_image(client)
    before = client.get(f"/api/external-resumes/{resume['id']}/revisions").json()["total"]

    response = client.post(f"/api/external-resumes/{resume['id']}/recognize-text")
    assert response.status_code == 422, response.text

    after = client.get(f"/api/external-resumes/{resume['id']}/revisions").json()["total"]
    assert after == before
    assert client.get(f"/api/external-resumes/{resume['id']}").json()["has_text"] is False


def test_recognize_already_has_text_returns_422(client):
    """已有文字层的简历不重复识别。"""
    response = client.post(
        "/api/external-resumes",
        files={"file": ("resume.txt", "已有正文".encode(), "text/plain")},
    )
    assert response.status_code == 201, response.text
    resume = response.json()

    call = client.post(f"/api/external-resumes/{resume['id']}/recognize-text")
    assert call.status_code == 422, call.text


def test_recognize_no_model_configured_returns_400(client):
    """OCR Key 与大模型都没配：400 并指向设置，不触网。"""
    resume = _upload_image(client)
    response = client.post(f"/api/external-resumes/{resume['id']}/recognize-text")
    assert response.status_code == 400, response.text
