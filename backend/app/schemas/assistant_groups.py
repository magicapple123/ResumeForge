# SPDX-License-Identifier: Apache-2.0
"""AI 求职助手「会话分组」的请求/响应结构。

分组是从每条会话的 ``group_name`` 派生的视图，没有组实体表，所以这里只有
组级批量动作的载荷。独立成文件是为了让 ``schemas/assistant.py`` 保持在
500 行预算内（#34）。
"""

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ChatConversationGroupCreate(BaseModel):
    """POST /groups：先建一个（可能是空的）分组；同名返回已有组，不 409。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=64)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("分组名不能为空")
        return value[:64]


class ChatConversationGroupOut(BaseModel):
    """GET /groups 的一行：组名 + 未软删会话数（空组为 0）。"""

    name: str
    count: int


class ChatConversationGroupRename(BaseModel):
    """重命名一个派生分组：把 ``from`` 名下所有会话一次改成 ``to``。"""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    from_name: str = Field(alias="from", min_length=1, max_length=64)
    to: str = Field(min_length=1, max_length=64)

    @field_validator("from_name", "to")
    @classmethod
    def clean_names(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("分组名不能为空")
        return value[:64]


class ChatConversationGroupDissolve(BaseModel):
    """解散一个派生分组：组内会话的 ``group_name`` 置空，不删任何会话。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=64)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("分组名不能为空")
        return value[:64]


class ChatConversationGroupAffected(BaseModel):
    affected: int


__all__ = [
    "ChatConversationGroupAffected",
    "ChatConversationGroupCreate",
    "ChatConversationGroupDissolve",
    "ChatConversationGroupOut",
    "ChatConversationGroupRename",
]
