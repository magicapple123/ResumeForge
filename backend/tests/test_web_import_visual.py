# SPDX-License-Identifier: Apache-2.0
"""视觉重抓接口（#17 契约 C）：截图 → 既有识图链路 → 与 /preview 同构的一行。

全部离线：假 CDP 客户端返回固定 PNG 字节，假 provider 返回固定 JSON；DNS 用
``fake_public_dns`` 固定下来，**SSRF 防护本身仍在被测路径上**（不替换防护函数，
否则"重定向到内网被拒"这条断言会通过但什么也没证明）。不启动真浏览器、不访问外网。
"""

from __future__ import annotations

import base64
import json
from typing import Any

import pytest
from app.api.job_import_url import router as from_url_router
from app.api.jobs import router as jobs_router
from app.database import get_db
from app.schemas.setting import LLMConfig
from app.services.ocr import OcrContext
from app.services.recognition_route import recognition_setup
from app.services.web_fetch import visual_capture, visual_extract
from fastapi import FastAPI
from fastapi.testclient import TestClient

JOB_URL = "https://jobs.example.com/campus/position/1"

#: 页面正文（供锚定用）。故意与模型抄录略有不同：真实页面比抄录更啰嗦。
PAGE_TEXT = (
    "后端开发工程师 示例科技 北京 25-40K\n"
    "岗位职责\n负责核心系统的设计与开发，保障线上稳定性。\n"
    "任职要求\n熟悉 Python 与 MySQL。"
)

#: 模型回复：先抄录截图文字（视觉通路必须交抄录，否则锚定会判失败），再给字段。
VISION_REPLY = json.dumps(
    {
        "transcription": (
            "后端开发工程师\n示例科技\n北京\n25-40K\n岗位职责\n"
            "负责核心系统的设计与开发，保障线上稳定性。\n任职要求\n熟悉 Python 与 MySQL。"
        ),
        "title": "后端开发工程师",
        "company": "示例科技",
        "location": "北京",
        "salary": "25-40K",
        "description": "负责核心系统的设计与开发，保障线上稳定性。",
        "requirements": "熟悉 Python 与 MySQL。",
    },
    ensure_ascii=False,
)

#: 详情容器命中时的矩形（1200×2400 → 高度会被截到 1600）。
CONTAINER_RECT = {
    "x": 0,
    "y": 120,
    "width": 1200,
    "height": 2400,
    "selector": "[class*='job-detail']",
    "pageWidth": 1440,
    "pageHeight": 3000,
}
#: 没有容器可命中时的整页矩形。
WHOLE_PAGE_RECT = {
    "x": 0,
    "y": 0,
    "width": 1440,
    "height": 900,
    "selector": "",
    "pageWidth": 1440,
    "pageHeight": 900,
}


def _png(scale: float) -> bytes:
    """固定 PNG 头 + 按比例变化的填充：体积随 ``clip.scale`` 缩小，模拟真实缩放。"""
    return b"\x89PNG\r\n\x1a\n" + b"0" * int(20_000 * scale)


class FakeCdpClient:
    """只实现截图路径真正用到的方法（与 ``browser_engine`` 的假客户端同一形状）。"""

    def __init__(
        self,
        *,
        final_url: str = JOB_URL,
        text: str = PAGE_TEXT,
        rect: dict[str, Any] | None = None,
        navigate_error: str = "",
        png_factory=_png,
    ) -> None:
        self.final_url = final_url
        self.text = text
        self.rect = CONTAINER_RECT if rect is None else rect
        self.navigate_error = navigate_error
        self.png_factory = png_factory
        self.tabs: list[str] = []
        self.navigated: list[str] = []
        self.commands: list[tuple[str, dict[str, Any] | None]] = []
        self.closed = False

    def new_tab(self, url: str = "about:blank") -> str:
        self.tabs.append(url)
        return "tab-visual"

    def navigate(self, url: str, *, timeout: float | None = None) -> dict[str, Any]:
        self.navigated.append(url)
        return {"errorText": self.navigate_error} if self.navigate_error else {}

    def evaluate(self, expression: str, *, timeout: float | None = None) -> Any:
        if "readyState" in expression:
            return {"readyState": "complete", "textLength": len(self.text), "linkCount": 3}
        if "location.href" in expression:
            return self.final_url
        if "getBoundingClientRect" in expression:
            return self.rect
        return self.text

    def send(
        self, method: str, params: dict[str, Any] | None = None, *, timeout: float | None = None
    ) -> dict[str, Any]:
        self.commands.append((method, params))
        if method == "Page.captureScreenshot":
            scale = float((params or {}).get("clip", {}).get("scale") or 1.0)
            return {"data": base64.b64encode(self.png_factory(scale)).decode("ascii")}
        return {}

    def close(self) -> None:
        self.closed = True

    @property
    def captures(self) -> list[dict[str, Any]]:
        return [params for method, params in self.commands if method == "Page.captureScreenshot"]


class FakeManager:
    """第一次取客户端用于抓取，之后取的那个用于发 ``Target.closeTarget``。"""

    def __init__(self, client: FakeCdpClient) -> None:
        self._client = client
        self._closer = FakeCdpClient()
        self.client_calls = 0

    def is_active(self) -> bool:
        return True

    def client(self, *, target_id: str | None = None) -> FakeCdpClient:
        self.client_calls += 1
        return self._client if self.client_calls == 1 else self._closer


class FakeProvider:
    def __init__(self, reply: str = VISION_REPLY) -> None:
        self.reply = reply
        self.calls: list[Any] = []

    async def chat(self, messages: Any, *, thinking: bool = False, **_kwargs: Any) -> str:
        self.calls.append(messages)
        return self.reply


def _setup(
    *,
    model: str = "deepseek-flash",
    provider: FakeProvider | None = None,
    ocr_key: str = "",
    ocr_engine: str = "auto",
):
    """用真实的能力表构造一份识别上下文（视觉/OCR 判据必须走真实现）。"""
    config = LLMConfig(base_url="https://api.deepseek.com", model=model, api_key="test-key")
    return recognition_setup(
        config,
        provider if provider is not None else FakeProvider(),
        OcrContext(engine=ocr_engine, api_key=ocr_key),
    )


@pytest.fixture(autouse=True)
def public_dns(fake_public_dns):
    """默认所有用例都固定 DNS：视觉重抓会做两次真实的 SSRF 校验。"""
    return fake_public_dns


@pytest.fixture
def client(db_session):
    test_app = FastAPI()
    # 先挂从链接导入的路由，再挂岗位路由：后者用来建一条岗位做「已在库」断言。
    test_app.include_router(from_url_router)
    test_app.include_router(jobs_router)

    def override_get_db():
        yield db_session

    test_app.dependency_overrides[get_db] = override_get_db
    with TestClient(test_app, client=("127.0.0.1", 50000)) as test_client:
        yield test_client


@pytest.fixture
def cdp(monkeypatch):
    """注入假 CDP 客户端与识别上下文；返回可调整的对象给各用例。"""

    class Harness:
        client = FakeCdpClient()
        manager = FakeManager(client)
        setup = _setup()
        provider = setup.provider

        def install(self, monkeypatch: pytest.MonkeyPatch) -> None:
            monkeypatch.setattr(visual_capture, "_default_manager", lambda _db: self.manager)
            # 关掉"等首屏 XHR 渲染"的静置：假页面是同步就绪的，等待只是白等 2 秒/用例。
            monkeypatch.setattr(visual_capture, "PAGE_SETTLE_SECONDS", 0.0)
            monkeypatch.setattr(
                visual_extract, "prepare_visual_recognition", lambda _db: self.setup
            )

    harness = Harness()
    harness.install(monkeypatch)
    yield harness


def _visual(client, **payload: Any):
    body = {"url": JOB_URL, "engine": "auto"}
    body.update(payload)
    return client.post("/api/jobs/import/from-url/visual", json=body)


def test_visual_returns_row_parsed_from_screenshot(client, cdp):
    response = _visual(client, fields={"company": "用户乱填的公司"})
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["method"] == "visual"
    assert body["model"] == "deepseek-flash"
    # 截图实际尺寸：容器宽 1200、高度被 MAX_CAPTURE_HEIGHT=1600 截断。
    assert body["image"] == {"width": 1200, "height": 1600, "bytes": len(_png(1.0))}
    assert any("对照截图核对" in item for item in body["warnings"])

    row = body["row"]
    assert row["data"]["title"] == "后端开发工程师"
    assert row["data"]["company"] == "示例科技"  # 模型值优先于用户提示
    assert row["data"]["description"].startswith("负责核心系统")
    assert row["data"]["requirements"] == "熟悉 Python 与 MySQL。"
    assert row["data"]["source_url"] == JOB_URL
    # 页面没写类型 → 按 URL 频道保守推断，并如实带 inferred 标记（不猜成"社招"）。
    assert row["data"]["job_type"] == "校招"
    assert row["job_type_inferred"] is True
    # 四态：详情字段来自这次截图，所以是 filled，不是 not_fetched。
    assert row["field_states"]["description"] == "filled"
    assert row["field_states"]["requirements"] == "filled"
    # 职责与要求各自有值 → 是分开的两段，不能显示「未区分职责/要求」。
    assert row["jd_split"] is True
    assert row["existing_job_id"] is None
    assert row["summary"]

    # 截图确实走了新标签页，并且抓完关掉了临时标签。
    assert cdp.client.tabs == ["about:blank"]
    assert cdp.client.navigated == [JOB_URL]
    assert cdp.client.closed is True
    assert ("Target.closeTarget", {"targetId": "tab-visual"}) in cdp.manager._closer.commands


def test_visual_leaves_unrecognized_fields_empty(client, cdp):
    """「字段留空不猜」：模型没给的 posted_at 必须留空，用户填的值只补空位。"""
    reply = json.loads(VISION_REPLY)
    reply.pop("location")
    reply.pop("salary")
    cdp.setup = _setup(provider=FakeProvider(json.dumps(reply, ensure_ascii=False)))

    body = _visual(client, fields={"salary": "面议", "posted_at": "2026-11-01"}).json()
    assert body["row"]["data"]["salary"] == "面议"  # 用户自己填的，保留
    assert body["row"]["data"]["posted_at"] == "2026-11-01"
    assert body["row"]["data"].get("location", "") == ""  # 没人给也没人识别 → 留空


def test_visual_rejects_invalid_url_with_400(client, cdp):
    response = _visual(client, url="ftp://jobs.example.com/position/1")
    assert response.status_code == 400
    assert "http" in response.json()["detail"]
    # 一个浏览器动作都没发生。
    assert cdp.client.navigated == []


def test_visual_rejects_empty_url_with_400_and_chinese_detail(client, cdp):
    """空链接是"URL 不合法"的最常见形态：要 400 + 可展示文案，不是 pydantic 的 422。"""
    response = _visual(client, url="   ")
    assert response.status_code == 400, response.text
    assert isinstance(response.json()["detail"], str)
    assert cdp.client.navigated == []


def test_visual_reports_unopenable_page_with_422(client, cdp):
    cdp.client = FakeCdpClient(navigate_error="net::ERR_NAME_NOT_RESOLVED")
    cdp.manager = FakeManager(cdp.client)
    response = _visual(client)
    assert response.status_code == 422, response.text
    assert "打不开" in response.json()["detail"]


def test_visual_reports_empty_page_with_422_before_screenshotting(client, cdp):
    cdp.client = FakeCdpClient(text="请登录", rect=WHOLE_PAGE_RECT)
    cdp.manager = FakeManager(cdp.client)
    response = _visual(client)
    assert response.status_code == 422, response.text
    assert "没有可识别的岗位内容" in response.json()["detail"]
    assert cdp.client.captures == []  # 空白页不该白截一张图


def test_visual_without_vision_and_ocr_is_422_and_never_calls_the_model(client, cdp):
    provider = FakeProvider()
    cdp.setup = _setup(model="deepseek-v4-pro", provider=provider, ocr_key="", ocr_engine="auto")

    response = _visual(client)
    assert response.status_code == 422, response.text
    detail = response.json()["detail"]
    assert "不支持图片输入" in detail
    assert "deepseek-v4-pro" in detail
    assert "OCR" in detail  # 两条出路必须都写出来
    assert provider.calls == []
    # 判定在截图之前：不能发就别让用户白等一次截图。
    assert cdp.client.navigated == []
    assert cdp.client.captures == []


def test_visual_shrinks_screenshot_above_the_size_budget(client, cdp):
    """超过 4 MB 的 PNG 必须缩到上限以内，并如实回报缩小后的尺寸。"""
    cdp.client = FakeCdpClient(png_factory=lambda scale: b"0" * int(6_000_000 * scale))
    cdp.manager = FakeManager(cdp.client)

    response = _visual(client)
    assert response.status_code == 200, response.text
    image = response.json()["image"]
    assert image["bytes"] <= visual_capture.MAX_PNG_BYTES
    assert image["width"] < 1200 and image["height"] < 1600
    scales = [float(params["clip"]["scale"]) for params in cdp.client.captures]
    assert len(scales) > 1 and scales[0] == 1.0  # 先按原尺寸试，超限才缩


def test_visual_rejects_redirect_to_internal_address(client, cdp):
    """浏览器内部重定向不经过本进程：落地后必须重新校验，且不能把内容截出来。"""
    cdp.client = FakeCdpClient(final_url="http://127.0.0.1:8005/api/health")
    cdp.manager = FakeManager(cdp.client)

    response = _visual(client)
    assert response.status_code == 400, response.text
    detail = response.json()["detail"]
    assert "不允许抓取" in detail
    assert "127.0.0.1" not in detail  # 不回显内网地址
    assert cdp.client.captures == []


def test_visual_reports_browser_failure_with_502(client, cdp, monkeypatch):
    """浏览器起不来是"抓取失败"（502），文案里不能带出内部异常原文。"""

    def boom(_db):
        raise RuntimeError("投递浏览器没有启动：C:\\Users\\me\\profile 被占用")

    monkeypatch.setattr(visual_capture, "_default_manager", boom)
    response = _visual(client)
    assert response.status_code == 502, response.text
    detail = response.json()["detail"]
    assert "视觉重抓失败" in detail
    assert "C:\\Users" not in detail and "RuntimeError" not in detail


def test_visual_reports_model_failure_with_502(client, cdp):
    """模型调用失败 → 502，detail 是"可展示的中文 + 一句服务商原因"。"""

    class BrokenProvider(FakeProvider):
        async def chat(self, messages: Any, *, thinking: bool = False, **_kwargs: Any) -> str:
            from app.services.llm.base import LLMError

            raise LLMError("（HTTP 401）API Key 无效")

    cdp.setup = _setup(provider=BrokenProvider())
    response = _visual(client)
    assert response.status_code == 502, response.text
    detail = response.json()["detail"]
    assert detail.startswith("模型识别失败")
    assert "API Key 无效" in detail


def test_visual_marks_job_already_in_library(client, cdp):
    created = client.post(
        "/api/jobs",
        json={
            "title": "后端开发工程师",
            "company": "示例科技",
            "source_url": JOB_URL,
        },
    )
    assert created.status_code in (200, 201), created.text
    body = _visual(client).json()
    assert body["row"]["existing_job_id"] == created.json()["id"]
