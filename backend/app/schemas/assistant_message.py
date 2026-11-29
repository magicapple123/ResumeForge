# SPDX-License-Identifier: Apache-2.0
"""助手消息请求体及其子结构（Pydantic v2）。

从 ``assistant.py`` 拆出：只承载「用户发一条消息」这条请求链路上的入参契约，
不反向 import ``assistant.py``，避免循环依赖。既有调用方仍可经
``schemas.assistant`` 重导出路径访问。
"""

import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_ASSISTANT_MESSAGE_CHARS = 20_000
MAX_ATTACHMENT_DATA_CHARS = 7_100_000


class AssistantAttachmentInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=255)
    mime_type: str = Field(default="", max_length=100)
    data: str = Field(min_length=1, max_length=MAX_ATTACHMENT_DATA_CHARS)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        value = value.strip()
        if not value or any(ord(char) < 32 for char in value):
            raise ValueError("附件名称无效")
        return value


# 思考强度的**常见取值**（不含"不发送"的空串）：`none`=明确关闭、low/medium/high=档位，
# `minimal`/`xhigh`/`max` 见各家的推理模型文档。**它只是建议，不是白名单**——各家的档位
# 词汇不一样，所以界面上允许自定义，这里只约束格式。
REASONING_EFFORT_SUGGESTIONS = ("none", "low", "medium", "high")

# 自定义档位的格式：ASCII 标识符风格，长度 ≤32。放行的是"服务商自创的词"（xhigh、max…），
# 挡住的是"空白、中文、超长串"这类一定发不出去的值。
REASONING_EFFORT_PATTERN = r"^[A-Za-z0-9._-]*$"
MAX_REASONING_EFFORT_CHARS = 32


def normalize_reasoning_effort(value: str) -> str:
    """校验并归一化思考强度；空串表示"不发送该参数"（沿用服务商默认）。"""
    effort = str(value or "").strip()
    if not effort:
        return ""
    if len(effort) > MAX_REASONING_EFFORT_CHARS:
        raise ValueError(f"思考强度不能超过 {MAX_REASONING_EFFORT_CHARS} 个字符")
    if not re.fullmatch(REASONING_EFFORT_PATTERN, effort):
        raise ValueError("思考强度只能包含字母、数字、点、下划线和连字符")
    return effort


#: T25 界面上下文里 selected.type 的白名单（与后端重查表一一对应）。
CLIENT_SELECTION_TYPES = (
    "job",
    "resume",
    "material",
    "claim",
    "knowledge",
    "tracker",
    "reminder",
    "interview_experience",
)


class AssistantClientSelection(BaseModel):
    """用户选中对象的**结构化标识**：只收 type+id，不收标题/正文（T25）。"""

    model_config = ConfigDict(extra="forbid")

    type: Literal[
        "job",
        "resume",
        "material",
        "claim",
        "knowledge",
        "tracker",
        "reminder",
        "interview_experience",
    ]
    id: int = Field(ge=1)


class AssistantClientContext(BaseModel):
    """当前界面上下文（T25）：route/view 也只是线索，标题一律由服务端重查。"""

    model_config = ConfigDict(extra="forbid")

    route: str = Field(default="", max_length=160)
    view: str = Field(default="", max_length=64)
    selected: AssistantClientSelection | None = None


class AssistantMessageCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(default="", max_length=MAX_ASSISTANT_MESSAGE_CHARS)
    job_id: int | None = Field(default=None, ge=1)
    resume_id: int | None = Field(default=None, ge=1)
    # T29：`ResumeRef` 复合引用（``internal:12`` / ``external:7``），与提醒表单、助手只读
    # 工具同一套写法。**纯加法**：``resume_id`` 保留给旧客户端与旧会话（历史消息快照里
    # 还是单表 id），两个都给了以本字段为准。上限 32 只挡超长垃圾串：合法写法最长
    # ``external:2147483647``（18 字符），解析失败的判定交给 ``services.resume_ref``。
    resume_ref: str | None = Field(default=None, max_length=32)
    # #15：一条消息可同时关联多份岗位（≤3）与多份简历（≤2）。**纯加法**：单值
    # ``job_id`` / ``resume_ref`` 保留给旧客户端与历史消息快照；后端合并去重后统一装配。
    job_ids: list[int] | None = Field(default=None, max_length=3)
    resume_refs: list[str] | None = Field(default=None, max_length=2)
    # 保留字段是为了兼容旧版客户端，但现在助手默认读取本地完整个人资料，前端不再提供
    # 关闭开关。无论旧客户端传 false 还是新客户端省略，都在校验后归一为 True。
    include_profile: bool = True
    web_search: bool = False
    # 写入授权（RF-01）：用户对**本次请求**显式同意助手写库的唯一通道，默认 False
    # （只读问答，行为与历史版本一致）。True 时写工具直接执行；False 时写工具转为
    # 待确认提案（REST 端点批准后才执行）。模型文本声称"用户已确认"改变不了它。
    allow_write: bool = False
    # T11 数据权限的「读」轴请求级覆盖：None = 沿用全局设置（旧客户端零改动），
    # True/False = 本次请求覆盖。流式路径每轮工具循环必须认这个覆盖，否则覆盖会被静默忽略。
    relaxed_mode: bool | None = None
    compaction_threshold_tokens: int | None = Field(default=None, ge=1, le=2_000_000)
    # 有思考模式的大模型可以在这里调整推理强度；不支持该参数的服务商会被忽略。
    # 取值可以自定义（各家档位词汇不同），格式见 `normalize_reasoning_effort`。
    reasoning_effort: str = Field(default="", max_length=MAX_REASONING_EFFORT_CHARS)

    @field_validator("reasoning_effort")
    @classmethod
    def check_reasoning_effort(cls, value: str) -> str:
        return normalize_reasoning_effort(value)

    # 「引用某条消息追问」：指向同一会话里的某条消息，模型会在引用上下文中作答。
    quoted_message_id: int | None = Field(default=None, ge=1)
    attachments: list[AssistantAttachmentInput] = Field(default_factory=list, max_length=4)
    # T24：本条消息要使用的技能（**消息级**，只作用于这一次发送，发送后前端清空）。
    # 上限（8 个）由服务层 ``validate_conversation_skill_ids`` 校验并给出中文提示；
    # 这里只留一个防滥用的硬上限（200 远大于 8）。
    skill_ids: list[int] = Field(default_factory=list, max_length=200)
    # 本次请求的界面语言（`zh-CN` / `en-US` 这类 BCP 47 标记）。**前端可选传**：
    # 不传就是空串，旧客户端零改动。它不是简历输出语言，只服务 #35 数据边界审计的
    # `language` 一列；权威值仍是用户显式保存的界面语言（`PUT /api/settings/locale`），
    # 这里只是"用户还没保存过界面语言"时的一次补充。
    locale: str = Field(default="", max_length=16)
    # T25 共享应用状态：用户在哪一页、选中了哪条记录。**前端输入不可信**——后端会按
    # 当前数据集重查对象并取服务端标题（见 api/assistant_client_context.py）。
    client_context: AssistantClientContext | None = None

    @field_validator("locale")
    @classmethod
    def strip_locale(cls, value: str) -> str:
        # 审计日志按 `language=<值>` 直接 grep，前后的空白会破坏这个契约。
        return (value or "").strip()

    @model_validator(mode="after")
    def require_content_or_attachment(self):
        self.content = self.content.strip()
        self.include_profile = True
        if not self.content and not self.attachments:
            raise ValueError("请输入问题或添加附件")
        return self
