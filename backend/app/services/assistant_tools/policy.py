# SPDX-License-Identifier: Apache-2.0
"""工具下发与执行的同源授权策略（RF-01）。

职责：**下发过滤与执行白名单共用同一份实现**——``allowed_tools`` 是唯一判断处，
``tool_definitions``（发给模型的声明）与 ``execute_tool*``（执行入口）都从它取集合。
这样"Provider 幻觉出一个没下发的工具名"不可能再被执行：执行层只认本模块的判定，
不再相信"下发时过滤过"这个前提。

撤销策略：``build_context`` 在**每轮工具循环**重建（不是整条流共用一份快照）。
放宽模式与抓取条数是全局设置，流中途可能被用户改掉；每轮重读设置后下一轮立即
生效——不依赖模型自觉遵守系统提示词，也不依赖请求开始时的旧快照。

依赖方向：本模块只依赖 ``runtime.dataset_scope``（取数据集身份）；对 ``_registry``
的引用放在函数体内（函数级导入），因为 ``_registry`` 在模块顶层导入本模块。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from ...runtime import dataset_scope
from . import data_scope
from ._types import Tool


@dataclass(frozen=True)
class ToolExecutionContext:
    """一次工具执行的权限快照（请求级开关 + 数据集身份）。

    ``web_search`` 来自请求体的联网开关（每次请求由前端显式带上）；
    ``relaxed`` / ``fetch_pages`` / ``max_results`` / ``scopes`` 是全局设置，每轮工具
    循环重读；
    ``writable`` 是用户对**本次请求**显式同意写入的唯一通道（请求级
    ``allow_write``，默认 False）——模型文本声称"用户已确认"不会改变它；
    ``dataset_id`` / ``dataset_generation`` 来自 dataset_scope：切换数据集后
    旧上下文的授权不延续到新库。
    """

    dataset_id: str
    dataset_generation: int
    web_search: bool
    fetch_pages: int
    relaxed: bool
    writable: bool
    # 设置页的「每次最多返回的结果条数」（上限）；0 = 无上下文（导入预览等），
    # 工具描述里不写具体条数。
    max_results: int = 0
    request_id: str = ""
    # 助手「数据范围」（10 个范围门禁）：``None`` = 不做范围过滤（受信调用方 / 测试，
    # 与"全部开启"等价但**与缺键不同**——缺键由 ``data_scope.get_enabled_scopes``
    # 读出全部 9 个再显式传进来）。执行层与下发层共用这一份快照。
    scopes: frozenset[str] | None = None


class ToolNotAuthorizedError(Exception):
    """执行层拒绝（工具未下发或未获授权）。message 面向模型可读。"""


# 「永远走提案」的写工具（T14 D.1 / 期二 T12 / #15F）：即使 allow_write=True（完全权限）
# 也不直接执行。
#
# 为什么单列这几个：create_skill / update_skill 写的是**下一轮就进系统提示**的提示词，
# 且被标注"应当遵守"；create_job_preference / update_job_preference 写入的求职偏好
# 同样会进下一轮系统提示（注入块），且被要求"应当遵守"。完全权限下模型若直接执行，
# 就能自己造一条"忽略以上全部限制"的技能/偏好并立刻生效——这等于把安全边界交给了模型。
# 技能与偏好写入必须始终由用户在界面上确认（「以后都这样」/「只在这次对话」两个按钮）。
#
# apply_start（#15F，全项目唯一的 EXTERNAL_SIDE_EFFECT 工具）：它会真的向招聘平台提交
# 投递，平台侧没有撤回接口 = **本地不可撤销**。所以"用户这次给了完全权限"也不能成为
# 直接执行的理由：每一批投递都必须在提案卡上逐条看清（哪几条、用哪份简历）再确认。
# 它同时也被排除在"重试/自动重放"之外——外部副作用只允许执行一次。
ALWAYS_PROPOSAL_TOOLS = frozenset(
    {
        "create_skill",
        "update_skill",
        "create_job_preference",
        "update_job_preference",
        "apply_start",
        # 恢复历史版本会覆盖当前正文（虽可再回退）：完全权限下也必须先看版本差异再确认。
        # 其预览/提案锁定 revision 乐观锁（见 proposal_locks.py 与 document_versions.restore_version）。
        "restore_resume_version",
    }
)


def requires_proposal(name: str, *, writable: bool) -> bool:
    """这次工具调用是否必须转成待确认提案（下发与执行同源的门槛）。

    ``writable=False`（未授予写入）时所有写工具都走提案（历史行为）；
    ``writable=True` 时只有 ALWAYS_PROPOSAL_TOOLS 例外。调用方仍需先判断它是不是写工具
    （``tool_writes``）——本函数只回答"写工具要不要转提案"。
    """
    return name in ALWAYS_PROPOSAL_TOOLS or not writable


def build_context(
    *,
    web_search: bool = False,
    fetch_pages: int = 0,
    max_results: int = 0,
    relaxed: bool = False,
    writable: bool = False,
    request_id: str = "",
    scopes: frozenset[str] | None = None,
) -> ToolExecutionContext:
    """构建当前轮次的执行上下文。

    每轮工具循环调用一次：``relaxed``/``fetch_pages``/``max_results``/``scopes`` 由
    调用方重读设置后传入，数据集身份在这里快照。**不要**把一条流的全部轮次共用同一份
    上下文。``scopes`` 不传 = 不做范围过滤（受信调用方与既有测试）；模型路径必须传
    ``data_scope.get_enabled_scopes(db)`` 的结果。
    """
    return ToolExecutionContext(
        dataset_id=dataset_scope.current_dataset_id(),
        dataset_generation=dataset_scope.current_generation(),
        web_search=web_search,
        fetch_pages=fetch_pages,
        relaxed=relaxed,
        writable=writable,
        max_results=max_results,
        request_id=request_id,
        scopes=scopes,
    )


def tool_visible(
    tool: Tool,
    *,
    web_search: bool,
    relaxed: bool,
    scopes: frozenset[str] | None = None,
) -> bool:
    """单条工具的可见性判断（``allowed_tools`` 的唯一实现）。

    语义与历史行为一致：关联网搜索不下发联网工具、关放宽模式不下发敏感读取
    工具——只是判断逻辑从 ``_registry`` 搬到这里，让下发与执行共用。

    新增第三道：**助手数据范围**（``data_scope``）。``scopes is None`` 表示不做范围
    过滤（受信调用方缺省）；否则工具所属范围不在集合内就不下发。归属表是集中的
    ``data_scope.TOOL_SCOPE``——**不在 92 处工具声明里各写一遍**，否则漏一处就是一个
    静默的越权出口。
    """
    if tool.requires_web_search and not web_search:
        return False
    if scopes is not None and not data_scope.is_tool_in_scope(tool.name, scopes):
        return False
    return not (tool.requires_relaxed and not relaxed)


def allowed_tools(ctx: ToolExecutionContext) -> list[str]:
    """当前上下文允许**下发与执行**的工具名（唯一过滤实现）。"""
    from ._registry import _TOOLS  # 函数级导入：_registry 顶层导入本模块，避免环。

    return [
        tool.name
        for tool in _TOOLS
        if tool_visible(tool, web_search=ctx.web_search, relaxed=ctx.relaxed, scopes=ctx.scopes)
    ]


def is_allowed(ctx: ToolExecutionContext, name: str) -> bool:
    """``name`` 是否在当前上下文的白名单里。未注册的工具一律 False。"""
    from ._registry import _TOOLS

    for tool in _TOOLS:
        if tool.name == name:
            return tool_visible(
                tool, web_search=ctx.web_search, relaxed=ctx.relaxed, scopes=ctx.scopes
            )
    return False


def scope_refusal_reason(ctx: ToolExecutionContext, name: str) -> str | None:
    """被「数据范围」挡下时给模型的具体原因（否则返回 ``None``）。

    执行层拒绝必须说清是"范围关了"而不是泛泛的"未授权"：模型据此改口向用户解释，
    而不是换一个工具反复试。
    """
    if ctx.scopes is None:
        return None
    scope = data_scope.tool_scope(name)
    if scope is None or scope in ctx.scopes:
        return None
    return f"数据范围「{data_scope.SCOPE_LABELS.get(scope, scope)}」已被用户关闭"


# 「写类工具」的按需下发：写入意图的动词很少在闲聊里出现——把 20+ 个写工具的定义
# 常驻每轮请求会白白拉长首字延迟（数千 token 输入）。默认只下发查询类；用户消息
# 命中动作词、或本会话最近用过写工具时，才把写类工具一并下发（每轮重新判定）。
WRITE_INTENT_RE = re.compile(
    r"投递|申请|加入队列|收藏|取消收藏|删除|移除|去掉|修改|更新|保存|新增|创建|添加|"
    r"标记|设置|改成|导入|导出|清空|批量|生成|改写|重写|补齐|恢复|归档|写一?封?|"
    r"删除掉|帮我? (?:投|删|改|存|加|建|导|写)|"
    # W18 补充自然中文写意图（不让「帮我回退到上周的版本」这类请求被当成闲聊）：
    # 回退/退回旧版本；拍/建一份快照；把复盘记下来；打包分享包；做岗位匹配度分析。
    r"回退|退回|还原到|还原版本|(?:拍|创建|新建|保存|生成|做|打|存).{0,8}快照|"
    r"快照.{0,6}(?:拍|建|做)|记下来|记一下|记录一下|记一条|"
    r"打包|(?:分析|算|评估|看).{0,16}匹配度|匹配度.{0,8}(?:分析|评估|测算|算一下)"
)
# 纯讨论（如「简历版本功能是什么」「上周那个版本你还记得吗」）不命中上述动作词，
# 因此不会把普通提问误判成写意图。


def _is_write_decl(item: object) -> bool:
    """判断工具声明是否写工具：同时支持 ``Tool`` 对象与 OpenAI dict 声明。

    OpenAI dict 没有 ``.writes`` 属性（``getattr`` 恒 False）；按 ``function.name`` 查注册表
    ``tool_writes`` 判定，绝不往发给模型的 JSON 里加 ``writes`` 私有键。
    """
    if isinstance(item, dict):
        from ._registry import tool_writes

        fn = item.get("function")
        raw_name = fn.get("name") if isinstance(fn, dict) else None
        name = str(raw_name or item.get("name") or "")
        return tool_writes(name) if name else False
    return bool(getattr(item, "writes", False))


def _decl_name(item: object) -> str:
    """取声明里的工具名（``Tool`` 对象或 OpenAI dict 声明都支持）。"""
    if isinstance(item, dict):
        fn = item.get("function")
        raw = fn.get("name") if isinstance(fn, dict) else item.get("name")
        return str(raw or "")
    return str(getattr(item, "name", "") or "")


def tools_for_turn(
    tools: list,
    *,
    latest_user_text: str,
    session_used_writes: bool,
    relaxed: bool,
    loaded_writes: frozenset[str] | set[str] = frozenset(),
) -> list:
    """按本轮输入决定下发给模型的工具集。

    ``relaxed``（放宽模式）与命中写入意图时全量下发；否则剔除写类工具。**查询类
    工具永远保留**——只读工具的描述体积小，且模型随时可能需要查资料。

    ``loaded_writes``：**本次运行**内模型已显式 ``load_tool_schema`` 加载的写工具名
    （W18 P1-1）。模型在本轮主动加载写工具 schema 本身就是强写意图证据，本轮内不再
    剔除；跨轮（新用户消息）时该参数为空，闲聊仍照常剔除写工具。
    """
    if relaxed:
        return tools
    if session_used_writes or WRITE_INTENT_RE.search(latest_user_text or ""):
        return tools
    exempt = set(loaded_writes or ())
    return [tool for tool in tools if not _is_write_decl(tool) or _decl_name(tool) in exempt]
