# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心：AI 起草、AI 分类与投投邮件读取范围的请求/响应结构。

模型固定为 deepseek-flash（服务层常量），密钥只从进程环境 DEEPSEEK_API_KEY 读取，
任何响应与日志都不回显密钥。AI 输出始终是可编辑草稿；外发预览复用现有
services/llm/outbound_preview（正文只留在本次响应内存里）。
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .mail import MAX_BODY_LENGTH, MAX_SUBJECT_LENGTH, MailAssistantScopeMode

MailAiDraftMode = Literal["reply", "reply_all", "forward", "compose"]
MailAiLength = Literal["short", "standard", "detailed", ""]


class MailAiRequirementsIn(BaseModel):
    """本次起草要求；本次填写优先于保存的默认偏好。"""

    model_config = ConfigDict(extra="forbid")

    instruction: str = Field(default="", max_length=2000)
    tone: str = Field(default="", max_length=64)
    length: str = Field(default="", max_length=64)
    language: str = Field(default="", max_length=16)


class MailAiDraftIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: MailAiDraftMode = "reply"
    message_id: int | None = None
    thread_id: int | None = None
    account_id: int | None = None
    # compose 模式下的写信上下文（收件人/主题/当前正文）。
    to: list[str] = Field(default_factory=list, max_length=100)
    subject: str = Field(default="", max_length=MAX_SUBJECT_LENGTH)
    body_text: str = Field(default="", max_length=MAX_BODY_LENGTH)
    requirements: MailAiRequirementsIn = Field(default_factory=MailAiRequirementsIn)
    # 勾选后把本次要求保存为默认偏好。
    save_defaults: bool = False

    @property
    def has_context(self) -> bool:
        return self.message_id is not None or self.thread_id is not None or bool(self.subject)


class MailAiDraftOut(BaseModel):
    subject: str = ""
    body_text: str = ""
    model: str = "deepseek-flash"
    # 复用 outbound_preview.build_outbound_preview 的响应（memory_only，不含完整正文日志）。
    outbound_preview: dict = Field(default_factory=dict)
    # 本次实际用到的上下文说明，界面据此告诉用户"模型看到了什么"。
    context_used: list[str] = Field(default_factory=list)
    # True = 未配置密钥 / 模型不可用，此时 body_text 为空并给 error 原因。
    degraded: bool = False
    error: str = ""
    generated_at: datetime | None = None


class MailAiPreferencesOut(BaseModel):
    tone: str = ""
    length: str = ""
    language: str = ""
    instruction: str = ""
    updated_at: datetime | None = None


class MailAiPreferencesUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tone: str = Field(default="", max_length=64)
    length: str = Field(default="", max_length=64)
    language: str = Field(default="", max_length=16)
    instruction: str = Field(default="", max_length=2000)
    clear: bool = False


class MailAiStatusOut(BaseModel):
    configured: bool
    model: str = "deepseek-flash"
    key_source: str = "env:DEEPSEEK_API_KEY"
    reason: str = ""
    classify_enabled: bool = False


class MailAiClassifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_ids: list[int] = Field(default_factory=list, max_length=20)


class MailAiClassifyItemOut(BaseModel):
    message_id: int
    category: str = "other"
    source: str = "ai"
    confidence: float = 0.0
    reasons: list[dict] = Field(default_factory=list)
    evidence: str = ""
    suggested_status: str = ""


class MailAiClassifyOut(BaseModel):
    items: list[MailAiClassifyItemOut] = Field(default_factory=list)
    skipped: int = 0
    ai_used: bool = False
    error: str = ""


class MailAssistantScopeStatusOut(BaseModel):
    """只读范围状态：投投设置页/邮件页共用，避免两处各算一次。"""

    enabled: bool = False
    scope: MailAssistantScopeMode = "job"
    account_ids: list[int] = Field(default_factory=list)
    thread_id: int | None = None
    effective_label: str = ""
