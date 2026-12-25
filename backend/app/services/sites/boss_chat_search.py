# SPDX-License-Identifier: Apache-2.0
"""会话列表滚动兜底：按公司名用 BOSS 聊天页的搜索框检索「30 天内的联系人」。

背景（2026-12-25 真站实测）：BOSS 聊天页左栏 ``.user-list-content`` 只加载最近约 40 条
会话，滚到底不再追加；更早的联系人只能通过 ``input.boss-search-input``（占位符
「搜索30天内的联系人」）检索。``boss_conversation_match._select_conversation`` 在
「滚动到底仍无命中」后再调用这里一次：

1. 在搜索框写入公司名并触发 ``input`` 事件；
2. 轮询真实渲染出来的 ``li.search-list`` 结果（可见、带 rect）；
3. 逐个结果可信点击 → 等编辑器 → 用右栏标题按「公司 + 岗位」核对归属（与列表路径同一把尺）；
4. 无论成败都在 ``finally`` 清空搜索框，避免残留过滤影响后续诊断或发图归属。

绝不因"搜到一条"就直接发图：命中必须由 ``await_conversation_match`` 右栏核对通过。
搜不到/候选不匹配时返回 ``None``，由调用方保留原先的失败诊断（条目数等）。
"""

from __future__ import annotations

import contextlib
import logging
import time
from typing import Any

from ..browser.cdp_client import CdpClient, CdpError
from ..browser.interaction import trusted_click
from .base import SiteFailure
from .boss_chat_guard import await_conversation_match, probe_conversation, squash
from .boss_page import _as_payload, _blocker_js, _js

logger = logging.getLogger(__name__)

# 搜索框兜底的等待上限：结果通常 1–2 秒内出现，控制在小窗口里避免把失败路径拖长。
SEARCH_RESULT_TIMEOUT_SECONDS = 4.0
SEARCH_MIN_POLL_SECONDS = 0.15


def _search_set_script(company: str) -> str:
    return "".join(
        [
            "(() => { /* rf:chat-search-set */\n",
            _blocker_js(),
            f"  const QUERY = {_js(company)};\n",
            "  const input = document.querySelector('input.boss-search-input')"
            " || document.querySelector('input[placeholder*=\"搜索\"]');\n",
            "  if (!input) return JSON.stringify({ok: false, input_found: false, url: location.href});\n",
            "  input.focus();\n",
            "  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;\n",
            "  if (setter) setter.call(input, QUERY); else input.value = QUERY;\n",
            "  input.dispatchEvent(new Event('input', {bubbles: true}));\n",
            "  return JSON.stringify({ok: true, input_found: true, value: input.value, url: location.href,\n",
            "    captcha: shown(CAPTCHA), login_required: shown(LOGIN)});\n",
            "})()",
        ]
    )


def _search_results_script() -> str:
    return "".join(
        [
            "(() => { /* rf:chat-search-results */\n",
            _blocker_js(),
            "  const norm = (text) => (text || '').replace(/\\s+/g, ' ').trim();\n",
            "  const items = [];\n",
            "  for (const node of document.querySelectorAll('li.search-list')) {\n",
            "    if (!node.getClientRects().length) continue;\n",
            "    const text = norm(node.innerText);\n",
            "    if (!text) continue;\n",
            "    const r = node.getBoundingClientRect();\n",
            "    const usable = !!r && r.width > 0 && r.height > 0;\n",
            "    items.push({text: text.slice(0, 160), rect: usable\n",
            "      ? {x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height}\n",
            "      : null});\n",
            "  }\n",
            "  const input = document.querySelector('input.boss-search-input');\n",
            "  return JSON.stringify({url: location.href, input_value: input ? input.value : '', items: items,\n",
            "    captcha: shown(CAPTCHA), login_required: shown(LOGIN)});\n",
            "})()",
        ]
    )


def _search_clear_script() -> str:
    return "".join(
        [
            "(() => { /* rf:chat-search-clear */\n",
            "  const input = document.querySelector('input.boss-search-input');\n",
            "  if (input) {\n",
            "    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;\n",
            "    if (setter) setter.call(input, ''); else input.value = '';\n",
            "    input.dispatchEvent(new Event('input', {bubbles: true}));\n",
            "    input.blur();\n",
            "  }\n",
            "  return JSON.stringify({ok: true, url: location.href});\n",
            "})()",
        ]
    )


def _collect_candidates(state: dict[str, Any], target: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for item in state.get("items") or []:
        if not isinstance(item, dict):
            continue
        text = str(item.get("text") or "")
        rect = item.get("rect")
        if not text or not isinstance(rect, dict):
            continue
        if squash(text).find(squash(target)) < 0:
            continue
        if float(rect.get("width") or 0) <= 0 or float(rect.get("height") or 0) <= 0:
            continue
        out.append({"text": text, "rect": rect})
    return out


def _wait_search_results(
    owner: Any, client: CdpClient, target: str
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    base = getattr(owner, "_ready_wait", None)
    timeout = min(float(getattr(base, "timeout", 4.0)), SEARCH_RESULT_TIMEOUT_SECONDS)
    poll = max(float(getattr(base, "poll_interval", 0.25)), SEARCH_MIN_POLL_SECONDS)
    deadline = time.monotonic() + max(timeout, 0.0)
    state: dict[str, Any] = {}
    candidates: list[dict[str, Any]] = []
    while True:
        try:
            state = _as_payload(client.evaluate(_search_results_script())) or {}
        except (CdpError, SiteFailure):
            state = {}
        if not isinstance(state, dict):
            state = {}
        failure = owner._blocker_of(state)
        if failure is not None:
            raise failure
        candidates = _collect_candidates(state, target)
        if candidates or time.monotonic() >= deadline:
            return state, candidates
        remaining = max(deadline - time.monotonic(), 0.0)
        time.sleep(min(poll, remaining) if remaining > 0 else 0.0)


def select_via_search(
    owner: Any, client: CdpClient, *, company: str, job_title: str = ""
) -> dict[str, Any] | None:
    """列表滚动未命中后的搜索框兜底；返回命中结果或 None。"""
    target = (company or "").strip()
    if not target:
        return None
    try:
        set_state = _as_payload(client.evaluate(_search_set_script(target)))
    except (CdpError, SiteFailure) as exc:
        logger.info("会话搜索框不可用：%s", exc)
        return None
    if not isinstance(set_state, dict) or not set_state.get("ok"):
        return None
    failure = owner._blocker_of(set_state)
    if failure is not None:
        raise failure
    try:
        state, candidates = _wait_search_results(owner, client, target)
        if not candidates:
            logger.info(
                "会话搜索未命中公司「%s」（结果 %s 条）", target, len(state.get("items") or [])
            )
            return None
        for index, cand in enumerate(candidates):
            rect = cand["rect"]
            before = str(probe_conversation(client).get("conversation_title") or "")
            for _attempt in range(2):
                trusted_click(client, float(rect["x"]), float(rect["y"]))
                owner._wait_chat_editor(client)
                matched, right = await_conversation_match(
                    client,
                    company=target,
                    job_title=job_title,
                    ready_wait=owner._candidate_wait(),
                    previous_title=before,
                )
                if matched is not None:
                    logger.info(
                        "通过搜索框定位到会话（候选 %s/%s，岗位键「%s」）：%s",
                        index + 1,
                        len(candidates),
                        job_title or "未提供",
                        matched,
                    )
                    # 真站实测：点开搜索结果会先更新右栏标题、后渲染输入框；若在输入框出现前就
                    # 清空搜索框，会话会被重置、输入框再也不出现。必须等输入框就绪后再由 finally 清空。
                    owner._wait_chat_editor(client)
                    return {
                        "url": state.get("url") or "",
                        "conversation_title": matched,
                        "candidate_index": index,
                        "via": "search",
                    }
                if squash(str(right.get("conversation_title") or "")) not in {"", squash(before)}:
                    break
        return None
    finally:
        with contextlib.suppress(CdpError):
            client.evaluate(_search_clear_script())


__all__ = ["select_via_search", "SEARCH_RESULT_TIMEOUT_SECONDS"]
