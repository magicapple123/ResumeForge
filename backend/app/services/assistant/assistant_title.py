# SPDX-License-Identifier: Apache-2.0
"""#1 会话标题的语义总结：首轮用一句模型总结替换"首条消息 36 字截断"。

为什么不是"后台任务"：标题属于这段对话的**展示层派生值**，用户发完第一句就在等答案，
答案流结束前它已经在侧栏上要显示。所以生成**与答案流并发**跑：dispatch 阶段先写截断占位
（立刻可见，失败/超时/断流时与改造前完全一致），流内起一个独立任务调模型，答案流结束后
最多等 :data:`TITLE_WAIT_SECONDS` 秒，拿到就 CAS 回填并下发 ``title`` 事件。

三条纪律（都不能省）：

1. **独立 provider 实例**。复用答案 provider 会并发写坏它的 ``last_usage`` /
   ``usage_records``（那就是用量账本的输入），因此 dispatch 用
   ``create_provider(config.without_thinking())`` 另建一个。
2. **CAS 回填**。只在"标题仍是占位"时才写：用户中途手工改了名字就放弃自动总结，
   绝不覆盖用户输入。回填**不 bump** ``updated_at``——标题是派生展示，不该改列表排序。
   为此不需要新增 ``title_source`` 列（零迁移）。
3. **异常一律吞掉并回落**。模型超时、报错、返回垃圾、写库失败，都只记一条日志，
   标题保持截断占位；**绝不阻塞也不打断流式回复**。

模型输出不可信，所以 :func:`normalize_title` 做了清洗与拒绝：取首个非空行、去前缀/引号/
句末标点、压空白、上限 :data:`TITLE_MAX_CHARS`；多行（在自说自话）、空、拒绝口吻
（「抱歉…」）、纯客套寒暄（「寒暄开场」/ Small talk）一律放弃。
"""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy.orm import Session

from ...models.assistant import ChatConversation, ChatMessage
from ...runtime.blocking import run_sync
from .assistant_conversations import DEFAULT_TITLE, WELCOME_TITLE

logger = logging.getLogger(__name__)

#: 标题字数上限。侧栏列宽只有那么点，超过 24 字必然再被 CSS 截一次。
TITLE_MAX_CHARS = 24
#: 单次标题调用的硬超时（秒）。标题是锦上添花，8 秒拿不到就不要了。
TITLE_TIMEOUT_SECONDS = 8.0
#: 答案流结束后最多再等多久标题（秒）。常见答案 ≥3s，标题早已就绪，实际零等待。
TITLE_WAIT_SECONDS = 1.5
#: 首条消息喂给模型的字符上限：标题只依赖"问了什么"，不需要正文全文。
TITLE_INPUT_CHARS = 800
#: 最多带几个附件名进输入（纯附件消息靠它命名）。
MAX_ATTACHMENT_NAMES = 3

#: 还没被命名过的占位标题（存量欢迎会话也叫第二条，所以两条都算）。
PLACEHOLDER_TITLES: tuple[str, ...] = (DEFAULT_TITLE, WELCOME_TITLE)

_PROMPT_DIR = Path(__file__).resolve().parents[2] / "prompts"
_ZH_PROMPT_FILE = "assistant_title.md"
_EN_PROMPT_FILE = "assistant_title_en.md"

#: 「标题：」「Title:」这类前缀（模型很喜欢加）。
_PREFIX_RE = re.compile(r"^(?:会话标题|对话标题|标题|title)\s*[:：]\s*", re.IGNORECASE)
#: 需要从两端剥掉的引号/书名号（成对或单边都剥）。
_QUOTE_CHARS = "\"'“”‘’《》〈〉「」『』【】〔〕[]()（）"
#: 句末标点：中文句读 + 英文句号逗号分号。
_TRAILING_PUNCT = "。．.，,、；;：:！!？?…~～—"
#: 拒绝/免责口吻：这种输出不是标题，宁可保留占位。
_REFUSAL_PREFIXES: tuple[str, ...] = (
    "抱歉",
    "对不起",
    "无法",
    "不能",
    "sorry",
    "i can't",
    "i cannot",
    "unable to",
)

#: 纯客套 / 寒暄的模型输出：这种"标题"没有任何信息，放弃后回退首条消息截断占位。
_SMALLTALK_TITLES: frozenset[str] = frozenset(
    {
        "寒暄开场",
        "闲聊",
        "问候",
        "打招呼",
        "small talk",
        "greeting",
        "greetings",
        "hi",
        "hello",
        "hey",
        "thanks",
        "thank you",
    }
)

#: 模型常把拒绝词包成「开场寒暄与闲聊」这类短语；标题里出现这些词同样没有信息量。
_SMALLTALK_MARKERS: tuple[str, ...] = ("寒暄", "闲聊", "问候", "打招呼", "small talk", "greeting")


@dataclass(frozen=True)
class TitleJob:
    """首轮标题总结的任务描述：dispatch 阶段算好，流内只负责跑。

    只装**普通值**（id / 字符串 / provider 实例），不带 ORM 对象与 Session：
    任务跑在事件循环里，DB 写入经 :func:`run_sync` 落到线程池，用冻结的 factory 开会话。
    """

    conversation_id: int
    placeholder: str
    locale: str
    content: str
    attachment_names: tuple[str, ...]
    provider: Any


def should_auto_title(db: Session, conversation_id: int, title: str) -> bool:
    """这段对话该不该做标题总结：**还没有 user 消息**，且标题仍是占位。

    判定用"有没有 user 消息"而不是"有没有消息"：带欢迎语的会话本来就有一条 assistant
    消息，用后者会让存量欢迎会话永远拿不到标题（#1 里明确要顺手修掉的那条）。
    只查 ``first()``，不拉全表。
    """
    if str(title or "").strip() not in PLACEHOLDER_TITLES:
        return False
    first_user = (
        db.query(ChatMessage.id)
        .filter(ChatMessage.conversation_id == int(conversation_id), ChatMessage.role == "user")
        .first()
    )
    return first_user is None


def build_title_job(
    *,
    conversation_id: int,
    placeholder: str,
    locale: str,
    content: str,
    attachments: Sequence[dict[str, Any]],
    provider: Any,
) -> TitleJob:
    """把首条消息压成一次标题调用的输入（附件只取名字，最多 3 个）。"""
    names: list[str] = []
    for item in attachments or []:
        name = str(item.get("name") or "").strip()
        if name and name not in names:
            names.append(name)
        if len(names) >= MAX_ATTACHMENT_NAMES:
            break
    return TitleJob(
        conversation_id=int(conversation_id),
        placeholder=str(placeholder or ""),
        locale=str(locale or ""),
        content=str(content or ""),
        attachment_names=tuple(names),
        provider=provider,
    )


def normalize_title(raw: str) -> str:
    """清洗模型输出；不可信就返回空串（调用方据此保留截断占位）。

    规则：取首个非空行 → 去掉「标题：」前缀 → 拒绝口吻直接放弃 → 剥引号/书名号 →
    去句末标点 → 压空白 → 上限 :data:`TITLE_MAX_CHARS`。

    多行输出（除首个非空行外还有别的非空行）视为"在自说自话"，直接放弃：这类输出
    常常前半句是标题、后半句是解释，截一半进侧栏比截断占位更难看。
    """
    text = str(raw or "").strip()
    if not text:
        return ""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines or len(lines) > 1:
        return ""
    candidate = _PREFIX_RE.sub("", lines[0]).strip()
    if not candidate:
        return ""
    lowered = candidate.lower()
    if any(lowered.startswith(prefix) for prefix in _REFUSAL_PREFIXES):
        return ""
    if lowered in _SMALLTALK_TITLES:
        return ""
    if any(marker in lowered for marker in _SMALLTALK_MARKERS):
        return ""
    # 引号与句末标点可能交替出现（`《标题》。`）：剥一轮再剥一轮，直到稳定。
    previous = ""
    while previous != candidate:
        previous = candidate
        candidate = candidate.strip(_QUOTE_CHARS).rstrip(_TRAILING_PUNCT).strip()
    candidate = " ".join(candidate.split())
    if not candidate:
        return ""
    if len(candidate) > TITLE_MAX_CHARS:
        candidate = candidate[:TITLE_MAX_CHARS].rstrip()
    return candidate


@lru_cache(maxsize=2)
def _read_prompt(file_name: str) -> str:
    return (_PROMPT_DIR / file_name).read_text(encoding="utf-8").strip()


def title_prompt(locale: str) -> str:
    """按界面语言取提示词（读盘失败由调用方回落，不在读取处抛）。"""
    use_english = str(locale or "").strip().lower().startswith("en")
    return _read_prompt(_EN_PROMPT_FILE if use_english else _ZH_PROMPT_FILE)


def build_title_messages(job: TitleJob) -> list[dict[str, str]]:
    """拼一次标题调用：系统提示 + 首条消息正文（截 800 字）+ 附件名。"""
    english = str(job.locale or "").strip().lower().startswith("en")
    source = " ".join(job.content.split())[:TITLE_INPUT_CHARS]
    lines: list[str] = []
    if source:
        lines.append(f"User: {source}" if english else f"用户：{source}")
    if job.attachment_names:
        joined = " / ".join(job.attachment_names)
        lines.append(f"Attachments: {joined}" if english else f"附件：{joined}")
    if not lines:
        # 既没正文也没附件：没有可总结的东西，交给上层放弃（返回空 messages 会让
        # provider 收到空对话，这里给一句占位，靠 normalize 拒绝）。
        lines.append("User: (empty)" if english else "用户：（空消息）")
    return [
        {"role": "system", "content": title_prompt(job.locale)},
        {"role": "user", "content": "\n".join(lines)},
    ]


def apply_generated_title(conversation_id: int, title: str, expected: str, factory: Any) -> bool:
    """CAS 回填标题：仅当库里标题仍等于 ``expected``（占位）时才写。

    返回是否真的写进去了。**不 bump ``updated_at``**：模型自动命名不该让旧会话跳到
    列表顶部。用户手工改过名（标题 ≠ 占位）时返回 False，自动总结直接放弃。
    """
    with factory() as db:
        conversation = db.get(ChatConversation, int(conversation_id))
        if conversation is None:
            return False
        if str(conversation.title or "") != str(expected or ""):
            return False
        conversation.title = title
        db.commit()
        return True


async def generate_and_apply_title(job: TitleJob, factory: Any) -> str:
    """跑一次标题生成 + CAS 回填，返回**真正生效**的标题（失败/放弃返回空串）。

    所有异常都在这里收敛：流式回复不能因为标题失败而受影响。
    """
    try:
        messages = build_title_messages(job)
        raw = await asyncio.wait_for(
            job.provider.chat(messages, thinking=False),
            timeout=TITLE_TIMEOUT_SECONDS,
        )
    except TimeoutError:
        logger.info("助手会话标题生成超时，保留截断占位")
        return ""
    except Exception:  # noqa: BLE001 - 标题是派生展示，任何失败都只回落
        logger.warning("助手会话标题生成失败，保留截断占位", exc_info=True)
        return ""
    title = normalize_title(str(raw or ""))
    if not title:
        return ""
    try:
        applied = await run_sync(
            apply_generated_title, job.conversation_id, title, job.placeholder, factory
        )
    except Exception:  # noqa: BLE001 - 写库失败同样只回落
        logger.warning("助手会话标题回填失败", exc_info=True)
        return ""
    return title if applied else ""


def start_title_task(job: TitleJob | None, factory: Any) -> asyncio.Task[str] | None:
    """在事件循环上起标题任务（没有 job 时返回 None）。"""
    if job is None:
        return None
    return asyncio.create_task(generate_and_apply_title(job, factory))


async def wait_title(task: asyncio.Task[str] | None, seconds: float) -> str:
    """答案流结束后最多等 ``seconds`` 秒拿标题；没就绪/失败都返回空串。

    用 ``asyncio.wait`` 而不是 ``wait_for``：超时不取消任务，由调用方的 finally 统一
    ``cancel()``（正常路径上任务通常早已完成，超时只是兜底）。
    """
    if task is None:
        return ""
    if not task.done():
        await asyncio.wait({task}, timeout=seconds)
    if not task.done() or task.cancelled():
        return ""
    try:
        return str(task.result() or "")
    except Exception:  # noqa: BLE001 - 任务内部已收敛，这里只防御
        return ""


__all__ = [
    "MAX_ATTACHMENT_NAMES",
    "PLACEHOLDER_TITLES",
    "TITLE_INPUT_CHARS",
    "TITLE_MAX_CHARS",
    "TITLE_TIMEOUT_SECONDS",
    "TITLE_WAIT_SECONDS",
    "TitleJob",
    "apply_generated_title",
    "build_title_job",
    "build_title_messages",
    "generate_and_apply_title",
    "normalize_title",
    "should_auto_title",
    "start_title_task",
    "title_prompt",
    "wait_title",
]
