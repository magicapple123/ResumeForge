# SPDX-License-Identifier: Apache-2.0
"""Q-10 #14：岗位 URL 批量抓取的服务端任务（``job_url_import``）。

四条硬要求，缺一不算完成：

1. 正常两条链接 → ``rows`` 两条、逐条进度上报、最终 100%；
2. **取消后不再抓后续 URL**——用计数假抓取断言"第 2、3 条一次都没发请求"，
   这是"停止抓取"从客户端状态变成服务端协作式信号的唯一可观测证据；
3. 单条失败进 ``failed``，整批仍 ``succeeded``（一条坏链接不拖垮整批）；
4. kind 已注册（导入即注册，未注册的 kind 会让 ``POST /ai-tasks`` 直接 400）。

全部离线：``import_service.JobFetcher`` 被假实现替换（与 ``test_web_import_api.py``
同一注入点，因此验的是真实抓取链路，而不是另写一份）。
"""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest
from app.models.ai_task import AI_TASK_KIND_JOB_URL_IMPORT
from app.services import ai_task_handlers_url_import as url_import
from app.services.ai_task_registry import AiTaskCanceled, get_ai_task_handler
from app.services.ai_task_runner import get_ai_task_runner, reset_ai_task_runner
from app.services.web_fetch import import_service
from app.services.web_fetch.errors import WebFetchError
from app.services.web_fetch.fetcher import FetchedPage, FetchedPages

TASK_PATH = "/api/ai-tasks"

URL_A = "https://jobs.example.com/a/1"
URL_B = "https://jobs.example.com/b/2"
URL_C = "https://jobs.example.com/c/3"


def _list_page(url: str, title: str) -> FetchedPage:
    return FetchedPage(
        url=url,
        status_code=200,
        content_type="application/json",
        text="",
        engine="http",
        fetched_on="2026-12-12",
        json_payloads=[
            {
                "data": {
                    "jobs": [
                        {
                            "jobTitle": title,
                            "cityName": "北京",
                            "salaryDesc": "25-40K",
                            "jobUrl": f"{url}/detail",
                            "companyName": "示例科技",
                        }
                    ]
                }
            }
        ],
    )


class CountingFetcher:
    """按 URL 返回预置页面；没预置的 URL 抛 ``WebFetchError``。

    ``calls`` 是**真实发出去的链接顺序**——"取消之后不再抓后续 URL"就断言它。
    ``gate`` 非空时，第一次 ``fetch_pages`` 会挂在这里，直到测试放行（模拟"正在抓的那一条"）。
    """

    pages: dict[str, Any] = {}
    calls: list[str] = []
    started = threading.Event()
    gate: threading.Event | None = None
    lock = threading.Lock()

    def __init__(self, _db=None, *, config=None, limiter=None) -> None:
        self.config = config
        self.limiter = limiter

    def close(self) -> None:
        """导入服务收尾会调 ``close()``（真实 JobFetcher 在这里归还连接池）。"""

    def fetch(self, url: str, *, engine: str | None = None) -> FetchedPage:
        with CountingFetcher.lock:
            CountingFetcher.calls.append(url)
        value = CountingFetcher.pages.get(url)
        if isinstance(value, Exception):
            raise value
        if value is None:
            raise WebFetchError("这个页面抓不到")
        return value  # type: ignore[return-value]

    def fetch_pages(
        self, url: str, *, pages: int = 1, engine: str | None = None, stop_after_first=None
    ) -> FetchedPages:
        CountingFetcher.started.set()
        gate = CountingFetcher.gate
        if gate is not None:
            # 挂着等测试放行：这一刻用户能看到"抓取中"，取消就该从这一刻生效。
            gate.wait(timeout=5)
        page = self.fetch(url, engine=engine)
        return FetchedPages(
            pages=(page,), pages_fetched=1, truncated=False, stop_reason="no_next", errors=()
        )


@pytest.fixture(autouse=True)
def _fake_fetch(monkeypatch):
    CountingFetcher.pages = {
        URL_A: _list_page(URL_A, "后端开发工程师"),
        URL_B: _list_page(URL_B, "前端开发工程师"),
        URL_C: _list_page(URL_C, "算法工程师"),
    }
    CountingFetcher.calls = []
    CountingFetcher.started = threading.Event()
    CountingFetcher.gate = None
    monkeypatch.setattr(import_service, "JobFetcher", CountingFetcher)
    yield
    CountingFetcher.gate = None
    reset_ai_task_runner()


def _create_task(client, payload: dict[str, Any], label: str = "") -> int:
    response = client.post(
        TASK_PATH, json={"kind": AI_TASK_KIND_JOB_URL_IMPORT, "payload": payload, "label": label}
    )
    assert response.status_code == 201, response.text
    return int(response.json()["id"])


def _wait(client, task_id: int, expected: str, timeout: float = 15.0) -> dict[str, Any]:
    deadline = time.monotonic() + timeout
    latest: dict[str, Any] = {}
    while time.monotonic() < deadline:
        response = client.get(f"{TASK_PATH}/{task_id}")
        assert response.status_code == 200, response.text
        latest = response.json()
        if latest["status"] == expected:
            return latest
        time.sleep(0.02)
    raise AssertionError(f"任务未在 {timeout}s 内进入 {expected}，最后状态：{latest}")


def _wait_thread_exited(task_id: int, timeout: float = 5.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not get_ai_task_runner().is_running(task_id):
            return
        time.sleep(0.02)
    raise AssertionError(f"任务 {task_id} 结束后执行线程仍未退出")


def test_job_url_import_kind_is_registered():
    """导入即注册：未登记会让 POST /ai-tasks 直接 400（前端拿不到任务）。"""
    assert get_ai_task_handler(AI_TASK_KIND_JOB_URL_IMPORT) is url_import.handle_job_url_import


def test_two_urls_return_two_rows_and_progress_reaches_full(client):
    task_id = _create_task(client, {"urls": [URL_A, URL_B]}, "抓取 2 条岗位链接")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["requested"] == 2
    assert ref["total"] == 2
    assert [row["data"]["title"] for row in ref["rows"]] == ["后端开发工程师", "前端开发工程师"]
    assert ref["failed"] == []
    # 逐链接诊断：前端据此显示"第 N 条抓了几页、识别出几条"。
    assert [entry["index"] for entry in ref["entries"]] == [0, 1]
    assert [entry["count"] for entry in ref["entries"]] == [1, 1]
    # 进度确实按条上报到最后一条，而不是只写终态 100。
    assert done["progress"] == 100
    assert done["message"] == "已抓取 2/2"


def test_cancel_between_urls_stops_further_fetches(client):
    """取消后**不再发新请求**：第 2、3 条链接一次都没被抓。"""
    CountingFetcher.gate = threading.Event()
    task_id = _create_task(client, {"urls": [URL_A, URL_B, URL_C]}, "抓取 3 条岗位链接")
    # 第 1 条已经在抓（挂在假抓取的 gate 上）：这正是用户点「停止抓取」的时刻。
    assert CountingFetcher.started.wait(timeout=10)

    response = client.post(f"{TASK_PATH}/{task_id}/cancel")
    assert response.status_code == 200, response.text
    canceled = _wait(client, task_id, "canceled")
    assert canceled["error"] == "已取消"

    # 放行在飞的那一次抓取，让任务线程收尾；之后再等一小段时间确认没有新请求。
    CountingFetcher.gate.set()
    _wait_thread_exited(task_id)
    time.sleep(0.2)

    assert CountingFetcher.calls == [URL_A]


def test_single_url_failure_goes_to_failed_while_batch_succeeds(client):
    """一条坏链接只进 ``failed``：整批仍是 succeeded，好的那条结果照常回来。"""
    CountingFetcher.pages[URL_A] = WebFetchError("这个页面抓不到（HTTP 403）")
    task_id = _create_task(client, {"urls": [URL_A, URL_B]}, "抓取 2 条岗位链接")
    done = _wait(client, task_id, "succeeded")

    ref = done["result_ref"]
    assert ref["requested"] == 2
    assert ref["total"] == 1
    assert [row["data"]["title"] for row in ref["rows"]] == ["前端开发工程师"]
    assert len(ref["failed"]) == 1
    assert ref["failed"][0]["url"] == URL_A
    assert "抓不到" in ref["failed"][0]["message"]
    # 失败的那条不该出现在逐链接诊断里（它没有"抓了几页"可言）。
    assert [entry["url"] for entry in ref["entries"]] == [URL_B]


def test_urls_payload_is_required(client):
    """没有链接是**整批级**失败（不是某一条失败）：可预期的输入错误。"""
    task_id = _create_task(client, {"urls": []}, "抓取 0 条岗位链接")
    done = _wait(client, task_id, "failed")
    assert done["error"] == "缺少要抓取的岗位链接"


class _RecordingCtx:
    """把 handler 的协作面记下来：进度、结果、取消检查次数。

    用它单独钉住"**条与条之间**查取消"这条不变式：真实任务里取消往往正好命在
    ``ctx.drive`` 的 await 上（CancelledError 也会停住循环），于是看不出检查点本身
    还在不在；这里让取消恰好在两条之间到达，只有检查点能拦住第 2 条。
    """

    def __init__(self, payload: dict[str, Any], *, cancel_at_check: int) -> None:
        self.payload = payload
        self.progress: list[tuple[int, str]] = []
        self.result: dict[str, Any] | None = None
        self._cancel_at = cancel_at_check
        self.checks = 0

    def open_session(self) -> None:  # pragma: no cover - _preview_one 已被替换
        return None

    def check_canceled(self) -> None:
        self.checks += 1
        if self.checks >= self._cancel_at:
            raise AiTaskCanceled

    def set_progress(self, progress: int, message: str = "") -> None:
        self.progress.append((progress, message))

    def set_result(self, result: dict[str, Any]) -> None:
        self.result = result

    def drive(self, coro) -> None:  # pragma: no cover - _preview_one 已被替换
        raise AssertionError("本用例不驱动事件循环")


def test_cancel_check_between_urls_stops_the_second_fetch(monkeypatch):
    """取消信号在第 1 条之后到达：第 2 条一次请求都不发（检查点在循环顶部）。"""
    fetched: list[str] = []

    def fake_preview(_ctx, url, _options, _limiter):
        fetched.append(url)
        return {
            "url": url,
            "engine": "http",
            "method": "rules",
            "fetched_on": "2026-12-12",
            "rows": [{"data": {"title": "后端开发工程师"}, "detail_url": f"{url}/detail"}],
            "warnings": [],
            "pages_requested": 1,
            "pages_fetched": 1,
            "truncated": False,
            "stop_reason": "no_next",
        }

    monkeypatch.setattr(url_import, "_preview_one", fake_preview)
    ctx = _RecordingCtx({"urls": [URL_A, URL_B, URL_C]}, cancel_at_check=2)

    with pytest.raises(AiTaskCanceled):
        url_import.handle_job_url_import(ctx)

    assert fetched == [URL_A]
