# SPDX-License-Identifier: Apache-2.0
"""会话列表的**公司名候选定位**：在 BOSS 聊天页左栏按公司筛候选，逐个点开用右栏核对岗位。

## 为什么左栏只按公司名（2026-12-24 回归修复）

R23 的「公司 + 岗位双键」把岗位名校验前置到了**左栏**会话条目文本上。但真站左栏条目
只有「HR 姓名 + 公司 + HR 头衔/招聘者标签 + 最后一条消息摘要」，**根本不含所投岗位名**
（库内样本：`15:11 梁女士北京燕遇互动科技产品经理 [送达] 软件工程背景…`）。于是二级键
恒为 0 命中，一次都不点、不上传，全部挂「图片未送达」。

岗位名校验保留在**右栏**：`.chat-conversation` 标题才带岗位信息（实测样本
`杨女士 万事云 招聘人事 更多 PC 服务工具开发工程师 …`）。所以本模块的口径是：

1. 左栏**只按公司名**收集全部候选（公司名做空白折叠/小写/去末尾省略号后包含匹配）；
2. 逐个候选：滚进视野 → 可信点击 → 等编辑器 → 读右栏核对「公司 + 岗位」；
3. 右栏命中即返回；同一候选最多重试点击 2 次；全部不符才如实失败，诊断里列出候选摘要与
   右栏实际标题。**绝不盲点第一条**（点错会话图片发给别人，消息不可撤回）。

对应的核对侧（发图前 / 发图后）在 ``boss_chat_guard.py``，两处必须同口径：只改一处等于
"点对了、核对又放行别人"。

## 为什么单独成文件

``boss_chat_image.py`` 贴着 500 行预算，而"选会话"这一段（页面脚本 + 失败诊断文案）
本身就占了两百多行。对外入口仍然是 ``adapter.upload_greeting_images(...)``，本模块只提供
:class:`BossConversationMatchMixin` 给 ``BossChatImageMixin`` 继承。
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from ...models.apply import FAILURE_FILE_UPLOAD_FAILED
from ..browser.cdp_client import CdpClient, CdpError
from ..browser.interaction import trusted_click
from ..browser.page_ready import wait_for_page_state
from .base import SiteFailure
from .boss_chat_guard import (
    await_conversation_match,
    diagnose_no_target_conversation,
    probe_conversation,
    squash,
)
from .boss_chat_search import select_via_search
from .boss_page import (
    SELECTOR_CHAT_USER_LIST,
    _as_payload,
    _blocker_js,
    _js,
    blocker_failure,
    detect_blocker,
)

logger = logging.getLogger(__name__)

# 诊断里附几条会话文本：够定位"到底在哪个列表里找过"，又不至于把整个会话列表抄进记录。
SAMPLE_SIZE = 5
# 每条候选/样本在诊断里最多保留多少字（消息摘要可能很长，逐条截断，不把整段摘要写进记录）。
SAMPLE_CHARS = 80
# 左栏候选逐个核对右栏时的单次等待：候选一多不能把整批投递拖很久，比发图前通用核对窗口更紧。
_CANDIDATE_TIMEOUT_SECONDS = 2.5
# 同一候选点击不生效时最多重试次数（点击不生效是 2026-11-24 事故的根因）。
_CANDIDATE_CLICK_ATTEMPTS = 2

if TYPE_CHECKING:
    from ..browser.page_ready import ReadyWait


def _user_list_script(company: str) -> str:
    """在会话列表里**只按公司名**收集全部候选（岗位名交右栏核对）。

    匹配在页面里做（一次往返拿到"候选几条 + 坐标 + 样本"），而不是把整个列表拉回来再比对：
    坐标必须来自**同一份**渲染结果，否则"取文本"与"取坐标"之间列表一重排就点错位置。

    返回结构：

    - ``candidates``：全部公司命中项的 ``{text, rect}``（``text`` 已截到 ``SAMPLE_CHARS``）；
    - ``match_count``：候选条数（判定有没有可点对象的唯一依据）；
    - ``samples``：列表前 ``SAMPLE_SIZE`` 条文本（已逐条截断，供诊断）；
    - ``item_count`` / ``url`` / ``captcha`` / ``login_required``：沿用原有字段；
    - ``scroll_top`` / ``scroll_height`` / ``client_height``：列表容器滚动指标；
    - ``at_bottom``：是否已滚到列表底部（懒加载是否还会再追加的判据）。

    真实 DOM（2026-12-24 真站实测）：``.user-list-content`` 的直接子节点是
    ``UL(空) + UL(会话条目列表) + DIV(滚动加载更多) + DIV(空)``，**每个会话条目是
    ``li``**（外层 ``ul`` 不是条目）。旧实现把容器直接子节点当条目，整张 ``<ul>`` 被
    当成一条，rect 是整表高度、中心落在视口外。这里统一在容器内取 ``li``，显式排除
    顶部筛选行 ``UL.label-list`` 与空文本节点；容器先按 ``.user-list-content`` 找，
    找不到再退一层到 ``.user-list``。

    列表是虚拟/懒加载的：探针**不**在单次调用里跳到底再回顶（那样异步追加还没发生，
    下一轮又被重置）。滚动位置留在容器上，每次探针往下滚一个视口；追加出来的 ``li``
    由 ``_wait_list_rendered`` 的后续轮询探针看到。是否到底、滚动高度是否还在增长，
    由 ``at_bottom`` / ``scroll_height`` 回报给 Python 侧决定是否继续等。
    """
    return "".join(
        [
            "(() => { /* rf:chat-user-list */\n",
            _blocker_js(),
            f"  const LISTS = [{_js(SELECTOR_CHAT_USER_LIST)}, '.chat-content .user-list'];\n",
            f"  const COMPANY = {_js(company)};\n",
            f"  const LIMIT = {SAMPLE_SIZE};\n",
            f"  const CUT = {SAMPLE_CHARS};\n",
            "  const SKIP = /label-list/;\n",
            "  const norm = (text) => (text || '').replace(/\\s+/g, '').toLowerCase().replace(/[…·\\.]+$/, '').trim();\n",
            "  const clean = (text) => (text || '').replace(/\\s+/g, ' ').trim();\n",
            "  const target = norm(COMPANY);\n",
            "  const inFilterRow = (node) => !!(node.closest && node.closest('.label-list'));\n",
            "  const collectLis = (box) => [...box.querySelectorAll('li')].filter((node) => {\n",
            "    if (SKIP.test(node.getAttribute('class') || '')) return false;\n",
            "    if (inFilterRow(node)) return false;\n",
            "    return clean(node.innerText) !== '';\n",
            "  });\n",
            "  let items = [];\n",
            "  let scrollBox = null;\n",
            "  for (const sel of LISTS) {\n",
            "    for (const box of document.querySelectorAll(sel)) {\n",
            "      const lis = collectLis(box);\n",
            "      if (lis.length > items.length) { items = lis; scrollBox = box; }\n",
            "    }\n",
            "    if (items.length) break;\n",
            "  }\n",
            # 跨轮询渐进滚动：位置留在容器上，每次探针往下滚一个视口；不在单次调用里跳到底再回顶，
            # 否则异步追加还没发生、下一轮位置又被重置。到底与否、高度是否增长，由下面的指标回报。
            "  let scrollTop = 0, scrollHeight = 0, clientHeight = 0, atBottom = false;\n",
            "  if (scrollBox) {\n",
            "    const scroller = scrollBox.querySelector('.user-list-content') || scrollBox;\n",
            "    scrollHeight = scroller.scrollHeight || 0;\n",
            "    clientHeight = scroller.clientHeight || 0;\n",
            "    scrollTop = scroller.scrollTop || 0;\n",
            "    const maxTop = Math.max(scrollHeight - clientHeight, 0);\n",
            "    atBottom = clientHeight > 0 ? (scrollTop + clientHeight >= scrollHeight - 1) : scrollHeight <= 0;\n",
            "    if (!atBottom) { scroller.scrollTop = Math.min(scrollTop + clientHeight, maxTop); }\n",
            "    scrollTop = scroller.scrollTop || 0;\n",
            "  }\n",
            "  const texts = items.map((node) => clean(node.innerText).slice(0, CUT));\n",
            "  const candidates = [];\n",
            "  if (target) {\n",
            "    for (const node of items) {\n",
            "      const text = norm(node.innerText);\n",
            # 双向包含：站点可能把公司名截断（末尾带 …），也可能左栏只写了公司核心词。
            "      const hit = text.indexOf(target) >= 0 || (target.length >= 2 && target.indexOf(text) >= 0);\n",
            "      if (!hit) { continue; }\n",
            # 条目可能在列表的滚动区外，坐标会落到视口之外 → 可信点击就点空了。
            # 先滚进视野再取坐标（'instant' 是刻意的：站点若设了平滑滚动，会取到中间态）。
            "      node.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });\n",
            "      const r = node.getBoundingClientRect();\n",
            "      const usable = !!r && r.width > 0 && r.height > 0;\n",
            "      candidates.push({\n",
            "        text: clean(node.innerText).slice(0, CUT),\n",
            "        rect: usable\n",
            "          ? { x: r.x + r.width / 2, y: r.y + r.height / 2, width: r.width, height: r.height }\n",
            "          : null,\n",
            "      });\n",
            "    }\n",
            "  }\n",
            "  return JSON.stringify({\n",
            "    url: location.href,\n",
            "    item_count: items.length,\n",
            "    match_count: candidates.length,\n",
            "    candidates: candidates,\n",
            "    samples: texts.slice(0, LIMIT),\n",
            "    scroll_top: scrollTop,\n",
            "    scroll_height: scrollHeight,\n",
            "    client_height: clientHeight,\n",
            "    at_bottom: atBottom,\n",
            "    captcha: shown(CAPTCHA),\n",
            "    login_required: shown(LOGIN),\n",
            "  });\n",
            "})()",
        ]
    )


def match_texts(state: dict[str, Any]) -> list[str]:
    """取会话列表命中项的标题文本（``candidates`` 里可能是对象也可能是裸字符串，两种都吃）。"""
    texts: list[str] = []
    for item in state.get("candidates") or []:
        text = str(item.get("text") or "") if isinstance(item, dict) else str(item)
        if text:
            texts.append(text)
    return texts


class BossConversationMatchMixin:
    """把"选中本次投递的会话"这段逻辑拆出来（宿主是 ``BossChatImageMixin``）。"""

    # 宿主契约：由 ``BossAdapter.__init__`` 注入；``_probe_chat_shell`` / ``_wait_chat_editor``
    # 由 BossChatImageMixin 提供。只写在 ``TYPE_CHECKING`` 里，运行期不能替宿主声明一份假实现。
    if TYPE_CHECKING:
        _ready_wait: ReadyWait

        def _probe_chat_shell(self, client: CdpClient) -> dict[str, Any]: ...

        def _wait_chat_editor(self, client: CdpClient) -> dict[str, Any]: ...

    @staticmethod
    def _blocker_of(state: dict[str, Any]) -> SiteFailure | None:
        """把"登录失效 / 验证码"两类阻断转成结构化失败（与投递主链路同一套分类）。"""
        kind = detect_blocker(state)
        return blocker_failure(kind, state) if kind is not None else None

    def _raise_if_blocked(self, state: dict[str, Any]) -> None:
        failure = self._blocker_of(state)
        if failure is not None:
            raise failure

    def _candidate_wait(self) -> ReadyWait:
        """逐个候选核对右栏用的等待窗口：比通用发图前核对更紧（候选多了不能拖慢整批）。"""
        return type(self._ready_wait)(
            timeout=min(self._ready_wait.timeout, _CANDIDATE_TIMEOUT_SECONDS),
            poll_interval=self._ready_wait.poll_interval,
        )

    def _select_conversation(
        self, client: CdpClient, *, company: str, job_title: str = ""
    ) -> dict[str, Any]:
        """左栏按公司筛候选，逐个点开用右栏核对岗位；命中才返回，**绝不盲点第一条**。

        公司名是定位会话的唯一可靠依据：空串时既不退化成"按列表第一条"，也不沿用当前
        打开着的会话——两条都可能把图片发给另一个招聘方，而消息不可撤回。宁可这一步失败
        （文本早已送达），也不赌一次。
        """
        target = (company or "").strip()
        title_key = (job_title or "").strip()
        if not target:
            raise SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_missing_company(self._probe_chat_shell(client)),
            )

        # 已点开核对过的候选（``列表下标:文本``）；懒加载追加批次后只核对新出现的候选。
        tried: set[str] = set()
        verified: dict[str, Any] = {"title": None, "index": None, "right": {}}

        def _confirm(state: dict[str, Any]) -> bool:
            """对已加载批次里尚未核对过的公司候选逐个点开右栏核对；命中即返回 True。

            公司级同名会命中多个岗位的会话（第一候选若不是目标岗位），所以**不能**一见到
            公司名就停止滚动：这里核对不通过时返回 False，由 ``_wait_list_rendered`` 继续
            滚动加载后续批次，直到到底稳定。
            """
            if verified["title"] is not None:
                return True
            candidates = [
                item
                for item in (state.get("candidates") or [])
                if isinstance(item, dict) and item.get("rect")
            ]
            for index, cand in enumerate(candidates):
                key = f"{index}:{cand.get('text') or ''}"
                if key in tried:
                    continue
                tried.add(key)
                rect = cand["rect"]
                for _attempt in range(_CANDIDATE_CLICK_ATTEMPTS):
                    # 记下点击前右栏的标题：点击后标题换成**另一个**会话就立即判不匹配，
                    # 不等满核对窗口，避免同公司多个错候选把滚动懒加载的总预算烧光。
                    before = str(probe_conversation(client).get("conversation_title") or "")
                    trusted_click(client, float(rect["x"]), float(rect["y"]))
                    self._wait_chat_editor(client)
                    matched, right = await_conversation_match(
                        client,
                        company=target,
                        job_title=title_key,
                        ready_wait=self._candidate_wait(),
                        previous_title=before,
                    )
                    verified["right"] = right
                    if matched is not None:
                        logger.info(
                            "已切到招聘方「%s」的会话（候选 %s/%s，岗位键「%s」）：%s",
                            target,
                            index + 1,
                            len(candidates),
                            title_key or "未提供",
                            matched,
                        )
                        verified["title"] = matched
                        verified["index"] = index
                        return True
                    # 右栏标题已换到**另一个**非空会话：本次点击生效了、只是这个候选不是目标
                    # 岗位，不再对同一候选重复点击（重试只留给"点了没生效"）。
                    if squash(str(right.get("conversation_title") or "")) not in {
                        "",
                        squash(before),
                    }:
                        break
            return False

        def _timeout(state: dict[str, Any]) -> SiteFailure:
            if verified["right"]:
                # 点开过候选但右栏岗位都不符：如实报已核对过的候选与右栏实际标题。
                return SiteFailure(
                    FAILURE_FILE_UPLOAD_FAILED,
                    self._diagnose_all_mismatch(state, verified["right"], target, title_key),
                )
            return SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_no_list(state, target, title_key),
            )

        list_failure: SiteFailure | None = None
        state: dict[str, Any] = {}
        try:
            state = self._wait_list_rendered(
                client, company=target, confirm=_confirm, on_timeout=_timeout
            )
        except SiteFailure as exc:
            list_failure = exc
        if verified["title"] is not None:
            return {
                **state,
                "conversation_title": verified["title"],
                "candidate_index": verified["index"],
            }
        # 列表滚动到底仍未命中：BOSS 左栏只加载最近约 40 条会话，更早的联系人改用搜索框
        # 按公司名检索兜底；结果仍必须通过右栏「公司 + 岗位」核对，绝不因"搜到一条"就发图。
        hit = select_via_search(self, client, company=target, job_title=title_key)
        if hit is not None:
            return {**state, **hit}
        if list_failure is not None:
            raise list_failure
        if verified["right"]:
            raise SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_all_mismatch(state, verified["right"], target, title_key),
            )
        # 公司候选为零且列表已到底稳定：诊断附条目数与列表样本。
        raise SiteFailure(
            FAILURE_FILE_UPLOAD_FAILED,
            self._diagnose_no_conversation(state, target, title_key),
        )

    def _wait_list_rendered(
        self,
        client: CdpClient,
        *,
        company: str,
        confirm: Callable[[dict[str, Any]], bool] | None = None,
        on_timeout: Callable[[dict[str, Any]], SiteFailure] | None = None,
    ) -> dict[str, Any]:
        """等会话列表渲染出来，并滚动懒加载直到找到目标会话（或到底稳定仍无命中）。

        就绪条件按优先级判：

        1. ``confirm``（逐个点开已加载批次里新出现的公司候选、读右栏核对岗位）命中 → 就绪；
        2. 一条都还没加载出来（``item_count == 0``）→ 继续等；
        3. 已加载条目但右栏核对未命中：只有**滚到底**且滚动高度与上一轮一致（列表不再增长）
           才判定就绪——未命中且列表还能往下加载时继续轮询，避免在初始 40 条上提前结束，
           把"目标在同公司后方懒加载的会话里"误判成"没有这个会话"。

        ``on_timeout(state)`` 可按是否核对过候选给出有区分的失败诊断；默认报列表状态。
        """
        previous_height: int | None = None
        # 列表等待预算只计"探测 + 睡间隔"的耗时：``confirm`` 里的可信点击与右栏核对**不计入**，
        # 与旧流程「先等列表（ready_wait 预算）、再逐个核对（各有 _candidate_wait 预算）」一致。
        check_seconds = 0.0

        def _list_clock() -> float:
            return time.monotonic() - check_seconds

        def _confirm(state: dict[str, Any]) -> bool:
            nonlocal check_seconds
            if confirm is None:
                return False
            started = time.monotonic()
            try:
                return confirm(state)
            finally:
                check_seconds += time.monotonic() - started

        def _probe() -> dict[str, Any]:
            try:
                value = _as_payload(client.evaluate(_user_list_script(company)))
            except CdpError as exc:
                logger.debug("探测会话列表失败：%s", exc)
                return {}
            return value if isinstance(value, dict) else {}

        def _is_ready(state: dict[str, Any]) -> bool:
            # 先核对已加载批次里的公司候选（右栏岗位）：命中才停；核对不通过时落到下面的
            # 滚动判定，未到底就继续懒加载后续批次（同公司多岗位时真正目标可能在后方）。
            if _confirm(state):
                return True
            if int(state.get("item_count", 0) or 0) == 0:
                return False
            # 旧夹具/页面不回报滚动指标时，按"已到底"兼容，不让既有用例空等超时。
            if not state.get("at_bottom", True):
                return False
            height = int(state.get("scroll_height", 0) or 0)
            if height <= 0:
                return True
            nonlocal previous_height
            if previous_height is not None and height == previous_height:
                return True
            previous_height = height
            return False

        def _timeout_state(state: dict[str, Any]) -> SiteFailure:
            if on_timeout is not None:
                return on_timeout(state)
            return SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_no_list(state, company),
            )

        return wait_for_page_state(
            _probe,
            is_ready=_is_ready,
            blocker=self._blocker_of,
            on_timeout=_timeout_state,
            config=self._ready_wait,
            clock=_list_clock,
        )

    # ===== 诊断文案 =====

    @staticmethod
    def _diagnose_no_list(state: dict[str, Any], company: str = "", job_title: str = "") -> str:
        """列表侧超时的失败诊断：**按真实 ``item_count`` 分流**，不再一律报「条目数：0」。

        - ``item_count == 0``：列表确实没渲染出来（异步首屏还没回来就超时）；
        - ``item_count > 0``：列表已加载 N 条、只是滚动到超时仍未命中目标公司/岗位。
        """
        url = state.get("url") or "未知"
        item_count = int(state.get("item_count", 0) or 0)
        if item_count <= 0:
            return (
                "聊天页的会话列表没有加载出来，无法定位本次投递的会话；"
                "这里不会盲点第一条（点错会话会把图片发给另一个招聘方，消息不可撤回）。"
                f"当前地址：{url}；会话条目数：{item_count}。"
                "文本招呼语已正常送达；请到浏览器里核对后反馈维护者。"
            )
        expected = f"公司「{company}」" if company else "目标公司"
        job = f"、岗位「{job_title}」" if job_title else ""
        return (
            f"会话列表已加载 {item_count} 条会话，滚动加载仍未找到{expected}{job}的会话"
            "（目标公司不在当前已加载的会话列表中），图片没有发送；"
            "这里不会盲点第一条（点错会话会把图片发给另一个招聘方，消息不可撤回）。"
            f"当前地址：{url}；会话条目数：{item_count}。"
            "文本招呼语已正常送达；请到浏览器里核对后反馈维护者。"
        )

    @staticmethod
    def _diagnose_no_conversation(state: dict[str, Any], company: str, job_title: str = "") -> str:
        """左栏没有任何公司候选：零命中的统一出口（诊断列出列表样本）。"""
        url = state.get("url") or "未知"
        item_count = int(state.get("item_count", 0) or 0)
        samples = [str(item) for item in (state.get("samples") or [])]
        listing = "；".join(samples) if samples else "（读不到文本）"
        expected = f"包含公司「{company}」"
        return (
            f"会话列表里没有找到{expected}的会话，图片没有发送；"
            "这里不会盲点第一条（点错会话会把图片发给另一个招聘方，消息不可撤回）。"
            f"当前地址：{url}；会话条目数：{item_count}；"
            f"列表前 {len(samples)} 条：{listing}。"
            "文本招呼语已正常送达；请到浏览器里核对后反馈维护者。"
        )

    @staticmethod
    def _diagnose_all_mismatch(
        state: dict[str, Any], right: dict[str, Any], company: str, job_title: str = ""
    ) -> str:
        """左栏有候选、但逐个点开右栏都不是目标会话：附候选摘要 + 右栏实际标题。"""
        candidates = match_texts(state)
        candidate_list = "；".join(candidates) if candidates else "（读不到文本）"
        prefix = (
            f"按公司「{company}」在左栏匹配到 {len(candidates)} 个会话，逐个打开核对后"
            f"都不是本次投递的岗位（候选：{candidate_list}）。"
        )
        body = diagnose_no_target_conversation(right, company, job_title)
        return f"{prefix} {body}"

    @staticmethod
    def _diagnose_missing_company(state: dict[str, Any]) -> str:
        return (
            "条目缺少公司名，无法定位会话，图片没有发送。"
            "这里不会按会话列表的第一条、也不会沿用当前打开着的会话去猜"
            "（点错会话会把图片发给另一个招聘方，消息不可撤回）。"
            f"当前地址：{state.get('url') or '未知'}；会话条目数：{state.get('list_items', 0)}。"
            "文本招呼语已正常送达；请给队列条目补上公司名后重试，或手动打开该会话。"
        )


__all__ = ["BossConversationMatchMixin", "match_texts", "SAMPLE_CHARS", "SAMPLE_SIZE"]
