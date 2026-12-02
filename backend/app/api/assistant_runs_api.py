# SPDX-License-Identifier: Apache-2.0
"""后台助手生成 run 的查询、断流重连（after=seq）与显式停止接口（#10）。

与 ``assistant_regenerate_api`` / ``assistant_compaction_api`` 同一挂载方式：
通过 ``register_run_routes(router)`` 挂到 ``/api/assistant`` router 上，保持
``api/assistant.py`` 留在 500 行预算之内。
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..runtime.blocking import run_sync
from ..schemas.assistant import (
    AssistantActiveRunOut,
    AssistantRunCancelOut,
    ConversationSurface,
)
from ..services.assistant.assistant_conversations import conversation_or_404
from ..services.assistant.assistant_persistence import (
    cancel_pending_assistant_message_with_bind,
    load_assistant_message_scope,
)
from ..services.assistant.assistant_run_registry import (
    format_run_sse,
    get_assistant_run_registry,
    to_active_run_out,
)


def _resolve_after_seq(after: int | None, last_event_id: str | None) -> int:
    if after is not None:
        return after
    if last_event_id is not None:
        cleaned = last_event_id.strip()
        if cleaned.isdigit():
            return int(cleaned)
    return 0


def _validate_run_scope(
    db: Session,
    message_id: int,
    surface: ConversationSurface,
    conversation_id: int | None,
) -> tuple[str, int, Any]:
    """同步工作单元：校验消息归属会话/surface 并关闭请求连接，流期间不占连接池。"""
    found = load_assistant_message_scope(
        db,
        message_id,
        surface=surface,
        conversation_id=conversation_id,
    )
    if found is None:
        db.close()
        raise HTTPException(status_code=404, detail="生成记录不存在或不属于当前会话")
    message, _conversation = found
    status = str(message.status)
    conv_id = int(message.conversation_id)
    bind = db.get_bind()
    db.close()
    return status, conv_id, bind


def _ensure_conversation(db: Session, conversation_id: int, surface: ConversationSurface) -> None:
    try:
        conversation_or_404(db, conversation_id, surface)
    finally:
        db.close()


async def _single_truncated_stream(*, after_seq: int, status: str) -> AsyncIterator[str]:
    """内存中 run 已回收时透传 truncated 信号，前端据此拉取最终消息详情。"""
    yield format_run_sse(
        after_seq,
        {
            "type": "truncated",
            "seq": after_seq,
            "last_seq": after_seq,
            "first_kept_seq": after_seq + 1,
            "status": status,
            "truncated": True,
        },
        include_seq_in_json=False,
    )


def register_run_routes(router: APIRouter) -> None:
    """把后台 run 相关路由挂到已存在的 ``/api/assistant`` router 上。"""

    @router.get("/runs/active", response_model=list[AssistantActiveRunOut])
    def list_active_runs(
        surface: ConversationSurface | None = Query(default=None),
    ) -> list[AssistantActiveRunOut]:
        """列出当前数据集中仍在生成中的后台 run（供跨页/刷新恢复全局入口）。"""
        registry = get_assistant_run_registry()
        return [to_active_run_out(run) for run in registry.list_active_runs(surface=surface)]

    @router.get(
        "/conversations/{conversation_id}/active-run",
        response_model=AssistantActiveRunOut | None,
    )
    async def get_conversation_active_run(
        conversation_id: int,
        surface: ConversationSurface = Query(default="page"),
        db: Session = Depends(get_db),
    ) -> AssistantActiveRunOut | None:
        """返回该会话当前正在运行的后台 run；没有则返回 null。"""
        await run_sync(_ensure_conversation, db, conversation_id, surface)
        run = get_assistant_run_registry().get_active_run_for_conversation(conversation_id, surface)
        return to_active_run_out(run) if run is not None else None

    @router.get("/runs/{message_id}/events")
    async def stream_run_events(
        message_id: int,
        after: int | None = Query(default=None, ge=0),
        surface: ConversationSurface = Query(default="page"),
        conversation_id: int | None = Query(default=None, ge=1),
        last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
        db: Session = Depends(get_db),
    ):
        """重连并订阅后台 run 的 SSE 事件流（支持 ``after`` 与 ``Last-Event-ID``）。"""
        msg_status, conv_id, _factory = await run_sync(
            _validate_run_scope, db, message_id, surface, conversation_id
        )
        after_seq = _resolve_after_seq(after, last_event_id)
        registry = get_assistant_run_registry()
        run = registry.get_run(message_id)
        if run is not None:
            if run.surface != surface or run.conversation_id != conv_id:
                raise HTTPException(status_code=404, detail="生成记录不存在或不属于当前会话")
            iterator = registry.subscribe(run, after_seq=after_seq, include_seq_in_json=True)
        elif msg_status in {"complete", "error", "cancelled", "interrupted"}:
            mapped_status = "done" if msg_status == "complete" else msg_status
            iterator = _single_truncated_stream(after_seq=after_seq, status=mapped_status)
        else:
            raise HTTPException(status_code=404, detail="生成任务已结束或不可恢复")
        return StreamingResponse(
            iterator,
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @router.post("/runs/{message_id}/cancel", response_model=AssistantRunCancelOut)
    async def cancel_assistant_run(
        message_id: int,
        surface: ConversationSurface = Query(default="page"),
        conversation_id: int | None = Query(default=None, ge=1),
        db: Session = Depends(get_db),
    ) -> AssistantRunCancelOut:
        """显式停止后台助手回复（只有本接口会取消后台生成，断开 SSE 不取消）。"""
        msg_status, conv_id, bind = await run_sync(
            _validate_run_scope, db, message_id, surface, conversation_id
        )
        registry = get_assistant_run_registry()
        run_obj = registry.get_run(message_id)
        if run_obj is not None:
            if run_obj.surface != surface or run_obj.conversation_id != conv_id:
                raise HTTPException(status_code=404, detail="生成记录不存在或不属于当前会话")
            finished = await registry.cancel_run(message_id)
            assert finished is not None
            mapped = "complete" if finished.status == "done" else finished.status
            return AssistantRunCancelOut(
                message_id=message_id,
                status=mapped,  # type: ignore[arg-type]
                cancelled=finished.status == "cancelled",
            )
        if msg_status == "pending":
            await run_sync(cancel_pending_assistant_message_with_bind, bind, message_id, "")
            return AssistantRunCancelOut(
                message_id=message_id,
                status="cancelled",
                cancelled=True,
            )
        return AssistantRunCancelOut(
            message_id=message_id,
            status=msg_status,  # type: ignore[arg-type]
            cancelled=msg_status == "cancelled",
        )


__all__ = ["register_run_routes"]
