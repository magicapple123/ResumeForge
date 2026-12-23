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
from typing import TYPE_CHECKING, Any

from ...models.apply import FAILURE_FILE_UPLOAD_FAILED
from ..browser.cdp_client import CdpClient, CdpError
from ..browser.interaction import trusted_click
from ..browser.page_ready import wait_for_page_state
from .base import SiteFailure
from .boss_chat_guard import await_conversation_match, diagnose_no_target_conversation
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
    - ``item_count`` / ``url`` / ``captcha`` / ``login_required``：沿用原有字段。

    列表容器先按实测结构找（``.user-list-content``），找不到再退一层到 ``.user-list``；
    后一层会把顶部筛选行 ``UL.label-list`` 一起圈进来，因此**显式按 class 排除它**
    （点它只会切换筛选视图，不会打开会话）。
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
            "  let items = [];\n",
            "  for (const sel of LISTS) {\n",
            "    for (const box of document.querySelectorAll(sel)) {\n",
            "      const kids = [...box.children].filter((node) => {\n",
            "        if (SKIP.test(node.getAttribute('class') || '')) return false;\n",
            "        return clean(node.innerText) !== '';\n",
            "      });\n",
            "      if (kids.length > items.length) { items = kids; }\n",
            "    }\n",
            "    if (items.length) break;\n",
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

        state = self._wait_list_rendered(client, company=target)
        candidates = [
            item
            for item in (state.get("candidates") or [])
            if isinstance(item, dict) and item.get("rect")
        ]
        if not candidates:
            raise SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_no_conversation(state, target, title_key),
            )

        last_right: dict[str, Any] = {}
        for index, cand in enumerate(candidates):
            rect = cand["rect"]
            for _attempt in range(_CANDIDATE_CLICK_ATTEMPTS):
                trusted_click(client, float(rect["x"]), float(rect["y"]))
                self._wait_chat_editor(client)
                matched, right = await_conversation_match(
                    client,
                    company=target,
                    job_title=title_key,
                    ready_wait=self._candidate_wait(),
                )
                last_right = right
                if matched is not None:
                    logger.info(
                        "已切到招聘方「%s」的会话（候选 %s/%s，岗位键「%s」）：%s",
                        target,
                        index + 1,
                        len(candidates),
                        title_key or "未提供",
                        matched,
                    )
                    return {**state, "conversation_title": matched, "candidate_index": index}

        # 全部候选的右栏都不是目标会话：如实失败，诊断附候选摘要与右栏实际标题。
        raise SiteFailure(
            FAILURE_FILE_UPLOAD_FAILED,
            self._diagnose_all_mismatch(state, last_right, target, title_key),
        )

    def _wait_list_rendered(self, client: CdpClient, *, company: str) -> dict[str, Any]:
        """等会话列表渲染出来（列表是异步加载的）；拿不到才按"列表没加载"失败。"""

        def _probe() -> dict[str, Any]:
            try:
                value = _as_payload(client.evaluate(_user_list_script(company)))
            except CdpError as exc:
                logger.debug("探测会话列表失败：%s", exc)
                return {}
            return value if isinstance(value, dict) else {}

        def _timeout(state: dict[str, Any]) -> SiteFailure:
            return SiteFailure(
                FAILURE_FILE_UPLOAD_FAILED,
                self._diagnose_no_list(state),
            )

        return wait_for_page_state(
            _probe,
            is_ready=lambda state: int(state.get("item_count", 0) or 0) > 0,
            blocker=self._blocker_of,
            on_timeout=_timeout,
            config=self._ready_wait,
        )

    # ===== 诊断文案 =====

    @staticmethod
    def _diagnose_no_list(state: dict[str, Any]) -> str:
        return (
            "聊天页的会话列表没有加载出来，无法定位本次投递的会话；"
            "这里不会盲点第一条（点错会话会把图片发给另一个招聘方，消息不可撤回）。"
            f"当前地址：{state.get('url') or '未知'}；会话条目数：0。"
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
