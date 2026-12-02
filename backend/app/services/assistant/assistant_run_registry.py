# SPDX-License-Identifier: Apache-2.0
"""求职助手后台运行注册表（#10：服务端后台 run + 事件缓冲 + after=seq 重连）。

设计边界与产品语义：
- **单进程假设**：注册表是进程内单例，以 ``(dataset_scope_id, assistant_message_id)``
  为主键，同时绑定启动时刻的 ``DatasetIdentity``（切换数据集或测试重建引擎时自动
  隔离，不会串库）。当前桌面/本地部署为 uvicorn 单 worker；若未来扩展到多 worker
  或多实例部署，需要把内存注册表替换为 DB/Redis 事件总线。
- **断开不取消**：HTTP 订阅方（``POST /messages`` 或 ``GET /runs/{id}/events``）断开
  只退订队列、**绝不取消**后台 ``asyncio.Task``；浏览器刷新或关闭标签后生成在后台
  继续跑完落库（单点记账：模型与 ``llm_usage`` 只在该后台任务里执行一次，重连回放
  不重复记账）。只有用户显式调用 cancel 接口或进程退出才会取消任务。
- **进程重启恢复**：运行态不落事件流；进程重启时由启动恢复把库里残留 ``status="pending"``
  的助手消息标记为 ``interrupted``，不假装仍在运行。
- **有界缓冲**：单次 run 最多缓冲 ``MAX_RUN_EVENTS``（2000）条事件或 ``MAX_RUN_BYTES``
  （256KB）；超出后裁剪最早事件并置 ``truncated=True``，前端重连据此回拉最新消息详情。
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal, cast

import anyio

from ...models.profile import utcnow
from ...runtime import dataset_scope
from ...runtime.blocking import run_sync
from ...runtime.dataset_scope import DatasetIdentity
from ...schemas.assistant import (
    AssistantActiveRunOut,
    AssistantRunStatus,
    ConversationSurface,
)
from .assistant_persistence import cancel_pending_assistant_message

logger = logging.getLogger(__name__)

# 内存缓冲硬上限（#10）：避免超长流式输出把内存撑爆；超限后保留尾部并标 truncated。
MAX_RUN_EVENTS = 2000
MAX_RUN_BYTES = 256 * 1024
MAX_FINISHED_RUNS = 100
CANCEL_WAIT_TIMEOUT_SECONDS = 5.0


@dataclass(frozen=True)
class BufferedRunEvent:
    """缓冲中的单条 SSE 事件，带单调递增序号（从 1 起）。"""

    seq: int
    payload: dict[str, Any]
    raw_json: str
    byte_size: int


@dataclass
class AssistantRun:
    """单条后台生成任务及其事件缓冲区、订阅者队列。"""

    dataset_scope_id: str
    identity: DatasetIdentity
    assistant_message_id: int
    conversation_id: int
    surface: ConversationSurface
    conversation_title: str
    factory: Any
    status: AssistantRunStatus = "running"
    created_at: datetime = field(default_factory=utcnow)
    finished_at: datetime | None = None
    events: deque[BufferedRunEvent] = field(default_factory=deque)
    buffer_bytes: int = 0
    next_seq: int = 1
    last_seq: int = 0
    truncated: bool = False
    tool_steps: int = 0
    subscribers: set[asyncio.Queue[BufferedRunEvent | None]] = field(default_factory=set)
    task: asyncio.Task[None] | None = None
    done_event: asyncio.Event = field(default_factory=asyncio.Event)
    cancel_requested: bool = False


def _parse_sse_json(frame: str) -> dict[str, Any] | None:
    """把 ``data: {...}\\n\\n`` 帧还原成 JSON 字典；非 JSON 或空帧返回 None。"""
    data_lines: list[str] = []
    for raw_line in frame.splitlines():
        if raw_line.startswith("data:"):
            value = raw_line[5:]
            if value.startswith(" "):
                value = value[1:]
            data_lines.append(value)
    if not data_lines:
        return None
    try:
        parsed = json.loads("\n".join(data_lines))
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def format_run_sse(
    seq: int,
    payload: dict[str, Any],
    *,
    raw_json: str | None = None,
    include_seq_in_json: bool = False,
) -> str:
    """把事件编码成带 ``id: seq`` 的 SSE 帧；重连接口同时在 JSON 内附 ``seq``。"""
    if include_seq_in_json:
        data = json.dumps({**payload, "seq": seq}, ensure_ascii=False)
    else:
        data = raw_json if raw_json is not None else json.dumps(payload, ensure_ascii=False)
    return f"id: {seq}\ndata: {data}\n\n"


def to_active_run_out(run: AssistantRun) -> AssistantActiveRunOut:
    """投影成对外接口契约，绝不暴露内部队列或 Task 对象。"""
    return AssistantActiveRunOut(
        conversation_id=run.conversation_id,
        conversation_title=run.conversation_title,
        surface=run.surface,
        message_id=run.assistant_message_id,
        status=run.status,
        last_seq=run.last_seq,
        truncated=run.truncated,
        tool_steps=run.tool_steps,
        created_at=run.created_at,
        finished_at=run.finished_at,
    )


class AssistantRunRegistry:
    """进程内后台生成注册表（单 worker）。"""

    def __init__(self) -> None:
        self._runs: dict[tuple[str, int], AssistantRun] = {}

    def _current_identity(self) -> DatasetIdentity:
        return dataset_scope.current_identity()

    def _evict_finished_overflow(self) -> None:
        finished = [(key, run) for key, run in self._runs.items() if run.status != "running"]
        if len(finished) <= MAX_FINISHED_RUNS:
            return
        finished.sort(key=lambda item: item[1].finished_at or item[1].created_at)
        for key, _run in finished[: len(finished) - MAX_FINISHED_RUNS]:
            self._runs.pop(key, None)

    def get_run(self, assistant_message_id: int) -> AssistantRun | None:
        """取当前活跃数据集下的 run；跨数据集或旧引擎的已过期记录直接忽略。"""
        identity = self._current_identity()
        key = (identity.dataset_id, assistant_message_id)
        run = self._runs.get(key)
        if run is None:
            return None
        if run.identity is not identity:
            if run.status != "running":
                self._runs.pop(key, None)
            return None
        return run

    def get_active_run_for_conversation(
        self, conversation_id: int, surface: ConversationSurface = "page"
    ) -> AssistantRun | None:
        """返回某会话当前正在运行的 run（只认 running，终态返回 None）。"""
        identity = self._current_identity()
        for run in self._runs.values():
            if (
                run.identity is identity
                and run.status == "running"
                and run.conversation_id == conversation_id
                and run.surface == surface
            ):
                return run
        return None

    def list_active_runs(self, surface: ConversationSurface | None = None) -> list[AssistantRun]:
        """列出当前数据集中全部正在生成的 run（按创建时间倒序）。"""
        identity = self._current_identity()
        runs = [
            run
            for run in self._runs.values()
            if run.identity is identity
            and run.status == "running"
            and (surface is None or run.surface == surface)
        ]
        runs.sort(key=lambda item: item.created_at, reverse=True)
        return runs

    def clear_finished_runs(self) -> int:
        """数据集切换后清理已结束的历史 run，释放内存缓冲。"""
        stale_keys = [key for key, run in self._runs.items() if run.status != "running"]
        for key in stale_keys:
            self._runs.pop(key, None)
        return len(stale_keys)

    def clear_all_for_tests(self) -> None:
        """仅供离线测试重置注册表。"""
        self._runs.clear()

    def _append_event(self, run: AssistantRun, payload: dict[str, Any]) -> BufferedRunEvent:
        seq = run.next_seq
        run.next_seq += 1
        run.last_seq = seq
        raw_json = json.dumps(payload, ensure_ascii=False)
        byte_size = len(raw_json.encode("utf-8"))
        event = BufferedRunEvent(seq=seq, payload=payload, raw_json=raw_json, byte_size=byte_size)
        # 严格守住条数 <= MAX_RUN_EVENTS 且总字节 <= MAX_RUN_BYTES；超限从头部淘汰并标 truncated。
        while run.events and (
            len(run.events) >= MAX_RUN_EVENTS or run.buffer_bytes + byte_size > MAX_RUN_BYTES
        ):
            evicted = run.events.popleft()
            run.buffer_bytes -= evicted.byte_size
            run.truncated = True
        if byte_size > MAX_RUN_BYTES and not run.events:
            run.truncated = True
        else:
            run.events.append(event)
            run.buffer_bytes += byte_size
        for queue in list(run.subscribers):
            queue.put_nowait(event)
        return event

    async def _drive_run(
        self,
        run: AssistantRun,
        event_stream_factory: Callable[[], AsyncIterator[str]],
    ) -> None:
        terminal_status: Literal["done", "error", "cancelled"] = "done"
        stream = event_stream_factory()
        try:
            async for raw_frame in stream:
                payload = _parse_sse_json(raw_frame)
                if payload is None:
                    continue
                event_type = payload.get("type")
                if event_type == "start":
                    run.conversation_title = str(
                        payload.get("conversation_title") or run.conversation_title
                    )
                elif event_type == "title":
                    run.conversation_title = str(payload.get("title") or run.conversation_title)
                elif event_type == "tool":
                    run.tool_steps += 1
                elif event_type == "error":
                    terminal_status = "error"
                elif event_type == "done":
                    terminal_status = "done"
                self._append_event(run, payload)
            if run.cancel_requested:
                terminal_status = "cancelled"
        except asyncio.CancelledError:
            terminal_status = "cancelled"
            # hasattr 不会让 pyright 收窄出 aclose；取一次可调用对象再判 callable。
            closer = getattr(stream, "aclose", None)
            if callable(closer):
                with contextlib.suppress(asyncio.CancelledError):
                    await asyncio.shield(cast("Callable[[], Awaitable[Any]]", closer)())
            raise
        except Exception:  # noqa: BLE001 - 后台任务兜底，不让未捕获异常留下幽灵 running 状态
            logger.exception("助手后台运行任务异常 message_id=%s", run.assistant_message_id)
            terminal_status = "error"
        finally:
            closer = getattr(stream, "aclose", None)
            if callable(closer):
                with contextlib.suppress(BaseException):
                    await asyncio.shield(cast("Callable[[], Awaitable[Any]]", closer)())
            final_cancelled = terminal_status == "cancelled" or run.cancel_requested
            if final_cancelled:
                # 兜底：若任务在进入 _stream_message_events 之前被取消，仍把 pending 落为 cancelled。
                with anyio.CancelScope(shield=True):
                    await run_sync(
                        cancel_pending_assistant_message,
                        run.assistant_message_id,
                        "",
                        factory=run.factory,
                    )
            run.status = "cancelled" if final_cancelled else terminal_status
            run.finished_at = utcnow()
            for queue in list(run.subscribers):
                queue.put_nowait(None)
            run.done_event.set()
            self._evict_finished_overflow()

    async def start_run(
        self,
        *,
        assistant_message_id: int,
        conversation_id: int,
        surface: ConversationSurface,
        conversation_title: str,
        event_stream_factory: Callable[[], AsyncIterator[str]],
        initial_subscriber: asyncio.Queue[BufferedRunEvent | None] | None = None,
    ) -> AssistantRun:
        """创建并启动后台生成 run；已存在同一 running run 时直接复用。"""
        identity = self._current_identity()
        key = (identity.dataset_id, assistant_message_id)
        existing = self._runs.get(key)
        if existing is not None and existing.identity is identity and existing.status == "running":
            if initial_subscriber is not None:
                existing.subscribers.add(initial_subscriber)
            return existing
        run = AssistantRun(
            dataset_scope_id=identity.dataset_id,
            identity=identity,
            assistant_message_id=assistant_message_id,
            conversation_id=conversation_id,
            surface=surface,
            conversation_title=conversation_title,
            factory=dataset_scope.frozen_session_factory(identity),
        )
        if initial_subscriber is not None:
            run.subscribers.add(initial_subscriber)
        self._runs[key] = run
        run.task = asyncio.create_task(self._drive_run(run, event_stream_factory))
        # 让后台任务立即跑进 stream_message_events，拿住 DatasetLease 并发出 start 事件。
        await asyncio.sleep(0)
        return run

    async def subscribe(
        self,
        run: AssistantRun,
        *,
        after_seq: int = 0,
        include_seq_in_json: bool = False,
        pre_registered_queue: asyncio.Queue[BufferedRunEvent | None] | None = None,
    ) -> AsyncIterator[str]:
        """订阅并回放 ``seq > after_seq`` 的事件；订阅方断开只退订，不取消任务。"""
        if pre_registered_queue is not None:
            queue = pre_registered_queue
            # 初始订阅者在 create_task 之前已挂上队列：待读项全部都在 queue 里，不再从缓冲重复读。
            snapshot: list[BufferedRunEvent] = []
            truncated_missed = False
            is_running = run.status == "running" or not queue.empty()
        else:
            queue = asyncio.Queue()
            run.subscribers.add(queue)
            snapshot = [item for item in run.events if item.seq > after_seq]
            first_kept_seq = run.events[0].seq if run.events else (run.last_seq + 1)
            truncated_missed = run.truncated and after_seq < (first_kept_seq - 1)
            is_running = run.status == "running"
        last_sent_seq = after_seq
        try:
            if include_seq_in_json and truncated_missed:
                yield format_run_sse(
                    after_seq,
                    {
                        "type": "truncated",
                        "seq": after_seq,
                        "last_seq": run.last_seq,
                        "first_kept_seq": first_kept_seq,
                        "status": run.status,
                        "truncated": True,
                    },
                    include_seq_in_json=False,
                )
            for item in snapshot:
                last_sent_seq = item.seq
                yield format_run_sse(
                    item.seq,
                    item.payload,
                    raw_json=item.raw_json,
                    include_seq_in_json=include_seq_in_json,
                )
            if not is_running:
                if include_seq_in_json and run.status == "cancelled":
                    yield format_run_sse(
                        run.last_seq,
                        {"type": "cancelled", "seq": run.last_seq, "status": "cancelled"},
                        include_seq_in_json=False,
                    )
                return
            while True:
                next_item = await queue.get()
                if next_item is None:
                    if include_seq_in_json and run.status == "cancelled":
                        yield format_run_sse(
                            run.last_seq,
                            {"type": "cancelled", "seq": run.last_seq, "status": "cancelled"},
                            include_seq_in_json=False,
                        )
                    break
                if next_item.seq <= last_sent_seq:
                    continue
                last_sent_seq = next_item.seq
                yield format_run_sse(
                    next_item.seq,
                    next_item.payload,
                    raw_json=next_item.raw_json,
                    include_seq_in_json=include_seq_in_json,
                )
        finally:
            run.subscribers.discard(queue)

    async def cancel_run(self, assistant_message_id: int) -> AssistantRun | None:
        """显式取消后台 run，并等待它完成终态落库与租约释放。"""
        run = self.get_run(assistant_message_id)
        if run is None:
            return None
        if run.status != "running":
            return run
        run.cancel_requested = True
        if run.task is not None and not run.task.done():
            run.task.cancel()
            with contextlib.suppress(asyncio.CancelledError, TimeoutError):
                await asyncio.wait_for(
                    asyncio.shield(run.done_event.wait()),
                    timeout=CANCEL_WAIT_TIMEOUT_SECONDS,
                )
        return run

    async def shutdown(self) -> None:
        """进程关闭时取消仍活着的后台任务，避免泄漏任务与锁。"""
        active = [run for run in self._runs.values() if run.status == "running" and run.task]
        for run in active:
            run.cancel_requested = True
            if run.task is not None and not run.task.done():
                run.task.cancel()
        if active:
            await asyncio.gather(
                *(run.task for run in active if run.task is not None), return_exceptions=True
            )


_REGISTRY = AssistantRunRegistry()


def get_assistant_run_registry() -> AssistantRunRegistry:
    """进程级单例入口。"""
    return _REGISTRY


async def start_and_subscribe_run(
    *,
    assistant_message_id: int,
    conversation_id: int,
    surface: ConversationSurface,
    conversation_title: str,
    event_stream_factory: Callable[[], AsyncIterator[str]],
) -> AsyncIterator[str]:
    """启动后台 run 并从 seq=0 订阅输出（供 send_message / regenerate 共用）。"""
    registry = get_assistant_run_registry()
    initial_queue: asyncio.Queue[BufferedRunEvent | None] = asyncio.Queue()
    run = await registry.start_run(
        assistant_message_id=assistant_message_id,
        conversation_id=conversation_id,
        surface=surface,
        conversation_title=conversation_title,
        event_stream_factory=event_stream_factory,
        initial_subscriber=initial_queue,
    )
    return registry.subscribe(
        run,
        after_seq=0,
        include_seq_in_json=False,
        pre_registered_queue=initial_queue,
    )


async def start_dispatch_run(
    dispatch: Any, *, surface: ConversationSurface = "page"
) -> AsyncIterator[str]:
    """从 MessageDispatch（或测试桩）启动后台 run 并返回订阅流。"""
    assistant_message_id = getattr(dispatch, "assistant_message_id", None)
    if assistant_message_id is None:
        return dispatch.event_stream()
    return await start_and_subscribe_run(
        assistant_message_id=int(assistant_message_id),
        conversation_id=int(dispatch.conversation_id),
        surface=getattr(dispatch, "surface", surface),
        conversation_title=str(getattr(dispatch, "generated_title", "") or ""),
        event_stream_factory=dispatch.event_stream,
    )


__all__ = [
    "AssistantRun",
    "AssistantRunRegistry",
    "BufferedRunEvent",
    "MAX_RUN_BYTES",
    "MAX_RUN_EVENTS",
    "format_run_sse",
    "get_assistant_run_registry",
    "start_and_subscribe_run",
    "start_dispatch_run",
    "to_active_run_out",
]
