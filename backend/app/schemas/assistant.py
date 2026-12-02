# SPDX-License-Identifier: Apache-2.0
"""AI 求职助手请求、会话和消息结构。"""

from datetime import UTC, datetime
from typing import Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

from .assistant_compaction import ContextCompactionStateOut
from .assistant_message import (  # noqa: F401  (re-export：既有调用方仍走 schemas.assistant)
    AssistantAttachmentInput,
    AssistantClientContext,
    AssistantClientSelection,
    AssistantMessageCreate,
)
from .material import MAX_MATERIAL_TITLE_CHARS

ConversationSurface = Literal["page", "floating"]


AssistantPermissionLevel = Literal["read_only", "read_full", "write_confirm", "write_full"]


class AssistantPermissionSetting(BaseModel):
    """求职助手数据权限档位（T11）：一档同时决定读、写两轴。

    默认「仅查看」，与旧版 assistant_relaxed_mode=False 等价；写新键时同步写旧键，
    仍在读旧键的路径不会与四档分叉。四档 → 两轴的映射在 services/settings_service.py。
    """

    model_config = ConfigDict(extra="forbid")

    permission: AssistantPermissionLevel = "read_only"


class ChatConversationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="", max_length=120)
    surface: ConversationSurface = "page"
    # 为真时自动附上一条引导消息（介绍助手功能与用法），用于首次进入创建默认会话。
    welcome: bool = False
    # T14：新建对话时一次事务写入要启用的技能（空态先勾技能、发第一条消息时带上）。
    # 上限由服务层校验（>8 → 422 中文提示，见 services/assistant/assistant_skills.py）。
    # 这里只留一个防滥用的硬上限（200 远大于 8，路由仍会给出中文错误）。
    skill_ids: list[int] = Field(default_factory=list, max_length=200)
    # #22：草稿态先选好的视角随建会话一起写入（与技能同构）。
    # 空串 = 通用；白名单校验在服务层（未知 id → 422 中文提示）。不传即默认空，
    # 老客户端因此完全不受影响（schema 是 extra="forbid"，只增不改）。
    persona_id: str = Field(default="", max_length=32)
    # L-12：建会话时直接归入某个分组（空组里的「在此组新建对话」）；空串 = 未分组。
    # 清洗口径与 ChatConversationUpdate.group_name 一致（折叠空白 + 截断 64）。
    group_name: str = Field(default="", max_length=64)
    # L-13：创建即临时对话（不读写助手记忆）；首条消息懒创建时前端从草稿 store 取。
    memory_off: bool = False

    @field_validator("group_name")
    @classmethod
    def group_name_must_be_clean(cls, value: str) -> str:
        return " ".join(value.split())[:64]


class ChatConversationUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=120)
    pinned: bool | None = None
    favorite: bool | None = None
    archived: bool | None = None
    # 分组名（"移动到项目"）；空串表示移出分组。
    group_name: str | None = Field(default=None, max_length=64)
    # 临时对话（F34）：开启后这段对话不注入也不抽取记忆；关闭不删已有记忆。
    memory_off: bool | None = None

    @model_validator(mode="after")
    def require_update(self):
        if all(
            value is None
            for value in (
                self.title,
                self.pinned,
                self.favorite,
                self.archived,
                self.group_name,
                self.memory_off,
            )
        ):
            raise ValueError("至少提供一个要修改的会话字段")
        return self

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = " ".join(value.split())
        if not value:
            raise ValueError("会话标题不能为空")
        return value

    @field_validator("group_name")
    @classmethod
    def group_name_must_be_clean(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return " ".join(value.split())[:64]


class ConversationSkillOut(BaseModel):
    """对话里已启用的一项技能（菜单一次拿全：名称 + 一句话适用场景）。"""

    id: int
    name: str
    description: str = ""


class LegacyConversationSkillOut(BaseModel):
    """旧数据的只读回显（T24）：这段对话在"技能按对话启用"时代挂过的技能。

    只用于前端提示一次「技能已改为按下一条消息生效」；不参与任何提示词组装，
    也不随 PUT 之后再参与——它读的就是即将废弃的 ``assistant_conversation_skill``。
    """

    id: int
    name: str


class ConversationSkillLoadOut(BaseModel):
    """单个技能在本对话里的加载明细（R05）：完整块多长、实际拼进去多长。

    ``loaded_chars == requested_chars`` 未截断；``0 < loaded < requested`` 被截断；
    ``loaded_chars == 0`` 整块因预算跳过。前端只用它显示，不自己重算预算。
    """

    skill_id: int
    requested_chars: int = 0
    loaded_chars: int = 0


class ConversationSkillBudgetOut(BaseModel):
    """本对话的技能注入预算（前端菜单右侧显示"X / 12,000 字"并给截断 chip 标黄）。"""

    used_chars: int = 0
    loaded_chars: int = 0
    limit_chars: int = 12_000
    # 提示词被截断、或因预算整块未加载的技能 id：界面上两者都算"没完整加载"。
    truncated_skill_ids: list[int] = Field(default_factory=list)
    # 逐技能明细（R05）；默认空列表——不含该字段的旧响应照样能通过校验。
    per_skill: list[ConversationSkillLoadOut] = Field(default_factory=list)


class ConversationSkillsOut(BaseModel):
    """`GET/PUT /api/assistant/conversations/{id}/skills` 的统一载荷。"""

    skill_ids: list[int] = Field(default_factory=list)
    skills: list[ConversationSkillOut] = Field(default_factory=list)
    budget: ConversationSkillBudgetOut = Field(default_factory=ConversationSkillBudgetOut)


class ConversationSkillsUpdate(BaseModel):
    """整体替换一个对话启用的技能。上限（8 个）在服务层校验，以便返回中文提示。"""

    model_config = ConfigDict(extra="forbid")

    skill_ids: list[int] = Field(default_factory=list, max_length=200)


class ChatConversationForkRequest(BaseModel):
    """「在新对话中继续」：把原会话最近若干条消息复制成一段新会话。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="", max_length=120)
    message_limit: int = Field(default=10, ge=1, le=40)


class ChatMessageDeleteRequest(BaseModel):
    """批量删除消息（一次最多 200 条）。"""

    model_config = ConfigDict(extra="forbid")

    message_ids: list[int] = Field(min_length=1, max_length=200)

    @field_validator("message_ids")
    @classmethod
    def ids_must_be_unique(cls, value: list[int]) -> list[int]:
        return list(dict.fromkeys(value))


class ChatMessageDeleteResult(BaseModel):
    deleted: int


class ConversationToMaterialRequest(BaseModel):
    """把一段对话存进资料箱（内容用导出的 Markdown，助手之后能直接读它）。"""

    model_config = ConfigDict(extra="forbid")

    title: str = Field(default="", max_length=MAX_MATERIAL_TITLE_CHARS)
    category: str = Field(default="", max_length=64)
    note: str = Field(default="", max_length=1000)


class ChatAttachmentOut(BaseModel):
    name: str
    mime_type: str
    # document：PDF/DOCX 等文档，文字已在本地提取进 ``text``，原始文件不外发。
    kind: Literal["text", "image", "document"]
    size_bytes: int
    text: str = ""
    data_url: str = ""
    # 提取过程中的说明（例如内容过长只取了前一部分）；目前只有文档会产生。
    notes: list[str] = Field(default_factory=list)


class ChatMessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    role: Literal["user", "assistant"]
    content: str
    # 引用的消息 id（被引用消息删除后为 None，但 context.quoted 里仍有快照）。
    quoted_message_id: int | None = None
    attachments: list[ChatAttachmentOut] = Field(default_factory=list)
    # Q15：默认接口投影会剥离 context.tool_calls[*].result_text 并补 has_result_text=True；
    # 传 ?with_tool_results=1 时原样保留 result_text 供前端「技术细节」抽屉按需展开。
    context: dict[str, Any] = Field(default_factory=dict)
    # superseded（#13A）：被「重新生成」取代的旧回答。DB 保留、供审计/导出回看，
    # 但会话消息列表与模型历史都会过滤它，所以正常响应里不会出现这个值。
    # interrupted（#10）：进程重启前未完成而残留的 pending 回答，启动恢复标记为此态。
    status: Literal["pending", "complete", "error", "cancelled", "interrupted", "superseded"]
    error: str = ""
    model: str = ""
    # 消息类别（T01）：normal = 普通对话；proposal_result = 写操作终态的派生回写。
    # 回写消息只是历史记录，状态以 assistant_write_proposal 表为准（见系统提示的状态块）。
    kind: Literal["normal", "proposal_result"] = "normal"
    # 派生回写关联的提案 id（普通消息为 None）。
    proposal_id: str | None = None
    created_at: datetime


class ChatConversationBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    surface: ConversationSurface = "page"
    pinned: bool
    favorite: bool
    archived: bool = False
    group_name: str = ""
    # 临时对话（F34）：为真时这段对话不读写助手记忆；侧栏据此显示小图标。
    memory_off: bool = False
    # 列表里展示条数与最后活动时间，方便区分同名会话。
    message_count: int = 0
    created_at: datetime
    updated_at: datetime

    @field_serializer("updated_at")
    def _serialize_updated_at(self, value: datetime | None) -> str | None:
        """对外时间统一带时区（#13）：naive 按 UTC 补齐后再 isoformat。

        已有偏移的时间原样输出，不重复补时区（幂等）；None 透传。
        """
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value.isoformat()


class ChatConversationDetail(ChatConversationBrief):
    """会话详情。

    ``message_limit``（B5 按需加载）：>0 时 ``messages`` 只含最新 N 条，``messages_total``
    如实给全量条数、``has_earlier`` 标记是否还有更早的消息；=0 时全量下发（旧行为），
    ``has_earlier`` 恒为 False。更早的消息走
    ``GET /conversations/{id}/messages/earlier`` 分页补齐。
    """

    messages: list[ChatMessageOut] = Field(default_factory=list)
    messages_total: int = 0
    has_earlier: bool = False
    # T25：压缩状态（含摘要正文）。与 GET /context-usage 的 compaction 同一份，
    # 消息流据此在 covered_until_message_id 那条消息下方画压缩边界。
    compaction: ContextCompactionStateOut | None = None
    # T24：旧数据回显（只读）。有值时前端在消息流顶部给一行可关闭的提示，
    # 说明技能已改成"只作用于下一条消息"，不再影响任何模型请求。
    legacy_skills: list[LegacyConversationSkillOut] = Field(default_factory=list)


class ChatEarlierMessagesOut(BaseModel):
    """「加载更早」分页：``before_id`` 之前（更旧）的一批消息，按时间正序返回。"""

    items: list[ChatMessageOut] = Field(default_factory=list)
    has_earlier: bool = False


class AssistantToolOut(BaseModel):
    """一个可调用工具的对外声明（**只读元数据**：名称、说明、参数 schema）。

    说明文案直接来自工具注册表（就是发给模型的那份），不在这里另写一份人话版本——
    两处文案一旦分叉，"界面上说能做的事"与"模型实际能做的事"就会不一致。

    ``parameters`` 是 OpenAI 的 JSON Schema，**原样透出**（前端据此渲染参数说明）；
    它只描述入参形状，不含任何密钥、提示词或用户数据。
    """

    name: str
    category: str = "core"
    description: str = ""
    # 写工具会改动数据（新建/修改简历、台账等）；界面据此标注「会改动数据」。
    writes: bool = False
    parameters: dict[str, Any] = Field(default_factory=dict)


class AssistantToolListOut(BaseModel):
    """``GET /api/assistant/tools`` 的载荷：当前配置下可见的工具清单。"""

    items: list[AssistantToolOut] = Field(default_factory=list)
    count: int = 0


class ContextUsageBucket(BaseModel):
    """上下文用量的一个桶（需求 #6）。

    ``key`` 是固定枚举（system / tools / conversation / connectors / skills），**不翻译**：
    它是前后端共用的协议值，中文显示名在前端语言包里按 key 映射。
    """

    key: str
    # 估算 token（``services/llm/token_estimate``）。**不是**服务商口径，禁止用于计费。
    tokens: int = 0
    # 该桶占上下文窗口的百分比；窗口未设置（0）时是 null 而不是 0——没有分母就不猜。
    percent: float | None = None


class ContextUsageToolsDetail(BaseModel):
    """「工具」桶的两段拆分（需求 #5 B）：定义（schema）与结果各占多少 token。

    只做展示用的小字（前端按两者之和算"定义 x% · 结果 y%"），不参与总量计算——
    总量仍以 ``buckets[tools].tokens`` 为准。
    """

    schema_tokens: int = 0
    result_tokens: int = 0


class ContextUsageOut(BaseModel):
    """``GET /api/assistant/conversations/{id}/context-usage`` 的载荷。

    字段与流式事件 ``context_usage`` 的 ``usage`` 完全一致，前端一套类型两处复用。
    ``usage_actual`` 是上一轮服务商**实测**的输入 token；估算（``total``）/实测两者
    不合并、不换算。
    """

    buckets: list[ContextUsageBucket] = Field(default_factory=list)
    # 五桶之和（估算）。
    total: int = 0
    # 百分比分母（当前模型的 context_window_tokens）；0 = 未设置。
    window: int = 0
    window_source: Literal["manual", "reference", "fallback"] = "manual"
    trigger_tokens: int = 0
    default_trigger_tokens: int = 0
    percent: float | None = None
    # true = 旧消息没有落过用量，这里只有 system / conversation 两桶是估算出来的。
    partial: bool = False
    usage_actual: int | None = None
    # L-15b：本轮被 MCP 工具声明字符预算挡下、未下发给模型的工具数；0 = 没有被挡。
    mcp_omitted_tools: int = 0
    # #5 B：「工具」桶的定义/结果拆分；null = 旧消息没有这个字段（前端不显示小字）。
    tools_detail: ContextUsageToolsDetail | None = None
    # 压缩状态（#10）：null = 这个会话从来没压缩过。
    compaction: ContextCompactionStateOut | None = None


AssistantRunStatus = Literal["running", "done", "error", "cancelled"]


class AssistantActiveRunOut(BaseModel):
    """后台运行中的助手回复快照（#10：断流重连与全局生成中入口共用）。"""

    conversation_id: int
    conversation_title: str = ""
    surface: ConversationSurface = "page"
    message_id: int
    status: AssistantRunStatus
    last_seq: int = 0
    truncated: bool = False
    tool_steps: int = 0
    created_at: datetime
    finished_at: datetime | None = None


class AssistantRunCancelOut(BaseModel):
    """显式停止后台助手回复的响应契约（#10）。"""

    message_id: int
    status: Literal["pending", "complete", "error", "cancelled", "interrupted", "superseded"]
    cancelled: bool = False
