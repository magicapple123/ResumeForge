# SPDX-License-Identifier: Apache-2.0
"""岗位模型：保存手动录入或从粘贴文本解析后确认的岗位。"""

from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Boolean, DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.vocabulary.job import JOB_STATUS_APPLIED as JOB_STATUS_APPLIED
from app.vocabulary.job import JOB_STATUS_CLOSED as JOB_STATUS_CLOSED
from app.vocabulary.job import JOB_STATUS_OPEN as JOB_STATUS_OPEN
from app.vocabulary.job import JOB_STATUSES as JOB_STATUSES

from ..database import Base
from .profile import utcnow

# 岗位状态词表已下沉到 ``app/vocabulary/job.py``（D8：契约层不再经由 models 取词表）。
# 本模块无 ``__all__``，逐个用 ``X as X`` 显式 re-export（既是再导出、又不被当成未使用
# 导入），既有 ``from app.models.job import JOB_STATUSES`` 导入路径不变。


class Job(Base):
    __tablename__ = "job"

    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(128))
    company: Mapped[str] = mapped_column(String(128), default="")
    location: Mapped[str] = mapped_column(String(64), default="")
    salary: Mapped[str] = mapped_column(String(64), default="")
    job_type: Mapped[str] = mapped_column(String(32), default="校招")  # 校招/实习/社招/其他
    description: Mapped[str] = mapped_column(Text, default="")  # JD 全文
    requirements: Mapped[str] = mapped_column(Text, default="")  # 任职要求（可选）
    additional_info: Mapped[str] = mapped_column(Text, default="")  # 福利、流程等招聘补充信息
    # 规则解析出的技能标签：[{"name": "Python", "category": "编程语言"}, ...]
    keywords: Mapped[list[Any]] = mapped_column(JSON, default=list)
    # 保留该列以兼容历史数据；新岗位只会由手动添加接口写入默认值。
    source: Mapped[str] = mapped_column(String(64), default="手动添加")
    source_url: Mapped[str] = mapped_column(String(512), default="")  # 投递链接
    posted_at: Mapped[str] = mapped_column(String(32), default="")  # 发布时间的原始文本
    status: Mapped[str] = mapped_column(String(16), default=JOB_STATUS_OPEN, index=True)
    note: Mapped[str] = mapped_column(Text, default="")
    # 备注里的图片（受限的 base64 data URL 列表）：招聘截图、内推码截图等。
    note_images: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    favorite: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # 0013（#28E）：收藏时间。NULL = 从未收藏或已取消（收藏写、取消清空）；
    # 老数据由迁移用 updated_at 回填并把 estimated 置真——updated_at 会被后续编辑刷新，
    # 所以回填值只是近似值，界面必须标「时间不详」而不是当精确时间展示。
    favorited_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    favorited_at_estimated: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="0", nullable=False
    )
    # 招聘信息的录入方式，用于方便用户溯源：手动填写 / 粘贴文本识别 / 图片识别 /
    # 文档识别 / 备选岗位导入。旧数据为空字符串，界面按"未记录"处理。
    recognition_source: Mapped[str] = mapped_column(String(32), default="", server_default="")
    # 用户可见、可编辑的「来源」字段（0042）：这条招聘信息从哪来的（如"BOSS直聘"/"内推"）。
    # 曾经它以「来源：…」一行的形式自动追加在备注末尾——用户删不掉、编辑空备注还会被补回来；
    # 现在单开一列，备注只存用户自己写的内容。历史备注里的来源行由 0042 迁移迁到这一列。
    origin_source: Mapped[str] = mapped_column(String(64), default="", server_default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    # 编辑时间；`onupdate` 在 ORM 更新时自动刷新，是岗位列表"最近修改"排序的依据。
    # **收藏不许刷新它**（T15/R2）：favorite / favorited_at 走
    # ``services.favorites.update_favorite``（Core UPDATE + 写回本列自身抑制 onupdate）。
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    # 软删除时间戳：NULL 表示「没删」。列表查询一律加 `deleted_at IS NULL`，
    # 回收站里则只看非 NULL 的行（见 ``services/trash.py``）。
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # 15A：用户显式「忽略这条岗位的僵尸提示」。置真后 14A 体检不再报 ``ghost_job``，
    # 但采集侧照常记采样——用户关掉的是提示，不是要求我们停止记录历史。
    # 只在这里存 bool，不存"为什么忽略"：理由只有一种（用户看过了、仍然想投）。
    ghost_ignored: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="0", nullable=False
    )
    # AI 解读缓存（R2）：{"fingerprint","generated_at","result"}。放在岗位上而不是
    # 单独的日志表——解读针对的是"这条岗位的这段描述"，岗位删了它就没有意义。
    # 指纹在每次读取时与当前内容比对，不一致即标记"可能过期"，但**不自动作废**：
    # 用户可能只是补了个标签，旧解读仍值得看。
    analysis_cache: Mapped[dict] = mapped_column(JSON, default=dict, server_default="{}")
    # 0042（ISSUE-005）：仅投递队列、不进岗位广场。置真后岗位广场的列表/筛选/搜索/统计/收藏/
    # 导出/助手与首页计数全部不可见；投递队列、投递记录、匹配分析、JD 抽屉等按 id 读取照常。
    queue_only: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="0", nullable=False
    )
