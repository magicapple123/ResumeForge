# SPDX-License-Identifier: Apache-2.0
"""岗位优化建议的生成历史（内部 + 外部两张表，Q14-B）。

建议本身**只读归档**：历史条目基于生成那一刻的简历正文与岗位快照，不提供「采纳并修改」
（拿旧正文的建议改当前简历会错位）。用户想改就重新生成，旧建议只用来回看「上次提了什么」。

设计要点：

- **两张表分开**：内部简历（``resume_record``）与外部简历（``external_resume``）的
  owner id 会撞号，绝不共用一张无 scope 的表；
- **不带 ``deleted_at``**：不登记回收站。历史随简历硬删除级联；简历软删（进回收站）期间
  历史行保留在库中，恢复简历后仍可查看；
- **快照列**：``job_title`` / ``company`` 是生成时的岗位快照，岗位后续被删历史仍可读；
  ``job_id`` 只作指路牌，不建外键；
- **每 owner 只保留最近 20 条**：裁剪在服务层单点实现（见
  ``services/resume/suggestion_history.py`` / ``services/external_resume_suggestion_history.py``），
  UI 不各自截断。
"""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from ..database import Base
from .profile import utcnow


class ResumeSuggestionHistory(Base):
    """一次内部简历岗位优化建议的生成记录。"""

    __tablename__ = "resume_suggestion_history"

    # 与迁移 0039 建的复合索引逐字一致：历史列表按简历归组、按时间倒序翻页。
    __table_args__ = (
        Index(
            "ix_resume_suggestion_history_resume_id_created_at",
            "resume_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # 内部简历被彻底删除时历史一起走：快照离开简历没有任何意义。
    resume_id: Mapped[int] = mapped_column(
        ForeignKey("resume_record.id", ondelete="CASCADE"), nullable=False, index=False
    )
    # 岗位指路牌：岗位被删后置空，标题/公司作为快照保留。
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    job_title: Mapped[str] = mapped_column(String(128), default="", server_default="")
    company: Mapped[str] = mapped_column(String(128), default="", server_default="")
    # 当时的建议条目：[{"priority","section","issue","suggestion","evidence"}]。
    suggestions: Mapped[list[dict[str, Any]]] = mapped_column(
        JSON, default=list, server_default="[]"
    )
    # 正文占提示词字符数 / 当前模型窗口推导的上限。列名用 ``limit_count`` 避免
    # SQL 关键字 ``limit``；API 输出时映射为 ``limit``。
    chars: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    limit_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    # 旧任务结果缺这几项时回落成「可采纳」，故允许 NULL。
    can_adopt: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    top_section: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


class ExternalResumeSuggestionHistory(Base):
    """一次外部简历岗位优化建议的生成记录。"""

    __tablename__ = "external_resume_suggestion_history"

    __table_args__ = (
        Index(
            "ix_external_resume_suggestion_history_external_resume_id_created_at",
            "external_resume_id",
            "created_at",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # 外部简历被彻底删除时历史一起走，与 ``external_resume_revision`` 同一口径。
    external_resume_id: Mapped[int] = mapped_column(
        ForeignKey("external_resume.id", ondelete="CASCADE"),
        nullable=False,
        index=False,
    )
    job_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    job_title: Mapped[str] = mapped_column(String(128), default="", server_default="")
    company: Mapped[str] = mapped_column(String(128), default="", server_default="")
    # 当时的建议条目与生成警告。
    items: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, server_default="[]")
    warnings: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)


__all__ = ["ExternalResumeSuggestionHistory", "ResumeSuggestionHistory"]
