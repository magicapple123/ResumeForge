# SPDX-License-Identifier: Apache-2.0
"""求职进度 Schema。

识别导入走"**先预览、再确认**"两步：解析接口只算不写，把"这条会新增 / 会更新 /
没变化"连同原因一起返回；用户确认后再提交真正的写入。这与岗位多份导入是同一条
原则——识别结果在用户核对之前不落库。

写入路径都不接受 `company_key` / `title_key`：合并键由服务层从公司名与岗位名算出，
不让调用方（包括模型）有机会构造一个"看起来一样但合并不到一起"的键。
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .extraction import (
    MAX_EXTRACTION_DOCUMENT_COUNT,
    MAX_EXTRACTION_IMAGE_COUNT,
    ExtractionDocumentInput,
    ExtractionImageInput,
)

MAX_TRACK_COMPANY_CHARS = 128
MAX_TRACK_TITLE_CHARS = 128
MAX_TRACK_STAGE_NOTE_CHARS = 64
MAX_TRACK_NOTE_CHARS = 4_000
MAX_TRACK_EVIDENCE_CHARS = 500
MAX_TRACK_NEXT_ACTION_CHARS = 255
MAX_TRACK_DATE_CHARS = 16
# 关联链接上限：与 ``application_track.link`` 的列宽逐字一致（String(2048)）。
# 长于一行的真实链接很少见，但带一串 UTM 参数的内推链接能轻松到 400+，512 会误伤。
MAX_TRACK_LINK_CHARS = 2048
# 列表响应的 note / evidence 是**预览**而非全文：超出截断加省略号，全文走详情
# 接口 GET /api/tracker/{id}（前端编辑表单打开时预取）。列表一次拖几十条，
# note 上限 4000 字，不截断的话求职看板的主读路径要白拖几百 KB。
TRACK_NOTE_PREVIEW_CHARS = 200
TRACK_EVIDENCE_PREVIEW_CHARS = 120
# 一次最多处理多少条识别结果：一封邮件通常只对应一条，一次粘贴几十条已经很多了。
MAX_TRACK_RECORDS = 30
MAX_TRACK_TEXT_CHARS = 50_000

_DATE_RE = re.compile(r"\A\d{4}-\d{2}-\d{2}\Z")

# 0070 时代挂在进度记录上的三个自由文本失败列，现已废弃（真实现是 0073 的投递任务项
# 稳定码）。保留成常量只为兼容垫片能一眼被找到、并被测试引用。
RETIRED_TRACK_FAILURE_KEYS: frozenset[str] = frozenset(
    {"failure_step", "failure_target", "failure_reason"}
)


def _is_date_or_empty(value: str) -> bool:
    """``YYYY-MM-DD`` 或空串，且必须是真实存在的日历日（挡掉 2026-02-31）。"""
    if not value:
        return True
    if not _DATE_RE.match(value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


class TrackRecordIn(BaseModel):
    """一条进度记录的内容（识别结果或手工填写），不含 id 与合并键。"""

    model_config = ConfigDict(extra="forbid")

    company: str = Field(default="", max_length=MAX_TRACK_COMPANY_CHARS)
    title: str = Field(default="", max_length=MAX_TRACK_TITLE_CHARS)
    status: str = Field(default="applied", max_length=24)
    stage_note: str = Field(default="", max_length=MAX_TRACK_STAGE_NOTE_CHARS)
    applied_at: str = Field(default="", max_length=MAX_TRACK_DATE_CHARS)
    status_date: str = Field(default="", max_length=MAX_TRACK_DATE_CHARS)
    next_action: str = Field(default="", max_length=MAX_TRACK_NEXT_ACTION_CHARS)
    next_action_date: str = Field(default="", max_length=MAX_TRACK_DATE_CHARS)
    note: str = Field(default="", max_length=MAX_TRACK_NOTE_CHARS)
    # 这一条是从哪句话看出来的。只存简短片段，不存整封邮件。
    evidence: str = Field(default="", max_length=MAX_TRACK_EVIDENCE_CHARS)

    @model_validator(mode="before")
    @classmethod
    def drop_retired_failure_keys(cls, data: Any) -> Any:
        """丢掉 0070 那三个已废弃的键（**向后兼容垫片**，不是业务逻辑）。

        0070 的自由文本三列（failure_step / failure_target / failure_reason）已废弃，
        真正的实现是 0073 的投递任务项稳定码（``apply_task_item``）。
        这个垫片只为旧客户端不 422：本模型是 ``extra="forbid"``，删掉字段后旧 payload
        会从"被接收"变成 422——那是对外契约的断崖式变更。

        三条约束：

        1. **静默丢弃**：不写库、不报错、不提示（这三个键在新模型里没有落点，
           留着只会让人以为它们还有效）；
        2. **不改调用方的对象**：入参可能是 dict / 其它 Mapping，复制一份再过滤；
        3. **只丢这三个键**：其它未知键仍然由 ``extra="forbid"`` 拒成 422。

        等一个发布周期（旧客户端都已升级）后可以删掉整个方法。
        """
        if not isinstance(data, Mapping):
            # 已经在别的形态里（例如 ORM 对象走 from_attributes、或模型实例再过一遍校验）。
            return data
        retired = RETIRED_TRACK_FAILURE_KEYS.intersection(data.keys())
        if not retired:
            return data
        return {key: value for key, value in data.items() if key not in RETIRED_TRACK_FAILURE_KEYS}

    @field_validator("status")
    @classmethod
    def status_must_be_known(cls, value: str) -> str:
        from ..vocabulary.tracker import STATUSES

        cleaned = (value or "").strip()
        if cleaned not in STATUSES:
            raise ValueError(f"未知的进度状态「{cleaned}」")
        return cleaned

    @field_validator("applied_at", "status_date", "next_action_date")
    @classmethod
    def dates_must_be_real(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not _is_date_or_empty(cleaned):
            raise ValueError("日期要写成 2026-09-18 这样的真实日期，或留空")
        return cleaned

    @model_validator(mode="after")
    def must_identify_a_position(self) -> TrackRecordIn:
        """没有公司或没有岗位，就无从判断它该并到哪一条上。"""
        self.company = self.company.strip()
        self.title = self.title.strip()
        self.stage_note = self.stage_note.strip()
        self.next_action = self.next_action.strip()
        self.note = self.note.strip()
        self.evidence = self.evidence.strip()
        if not self.company or not self.title:
            raise ValueError("请填写公司和岗位名称——进度要按这两项合并")
        return self


class TrackCreate(TrackRecordIn):
    """手工新建一条进度。"""

    job_id: int | None = Field(default=None, ge=1)
    resume_id: int | None = Field(default=None, ge=1)
    # 外部简历（T6）：用户在别处生成的原件。与 ``resume_id`` 互斥——一份进度记录的
    # "使用的简历"只能是一份，两个都非空说明调用方把两次选择叠在一起了。
    # 两张表 id 会撞号（``resume_record`` 与 ``external_resume`` 各从 1 开始），
    # 所以前端值域是复合串 ``internal:3`` / ``external:3``，落到这里才拆回两个字段。
    external_resume_id: int | None = Field(default=None, ge=1)
    # 投递渠道（RF-18）：用户自选"这份工作从哪来的"，默认未知。
    # 与 source（记录来源）是两个维度；未知是合法取值，不替用户编一个渠道。
    channel: str = Field(default="unknown", max_length=24)
    # 关联链接（替代已删除的「状态回读」）：用户在这一条上自己填的入口地址，
    # 例如招聘页 / 网申页 / 面试通知里的会议链接。空串 = 没填。
    # 校验与岗位的「投递链接」同一份实现（``schemas.common.validate_http_url``）。
    link: str = Field(default="", max_length=MAX_TRACK_LINK_CHARS)

    @field_validator("channel")
    @classmethod
    def channel_must_be_known(cls, value: str) -> str:
        from ..vocabulary.tracker import CHANNELS

        cleaned = (value or "").strip() or "unknown"
        if cleaned not in CHANNELS:
            raise ValueError(f"未知的投递渠道「{cleaned}」")
        return cleaned

    @field_validator("link")
    @classmethod
    def link_must_be_http(cls, value: str) -> str:
        """只放行 http/https 且有 host 的地址；`javascript:` / `file:` 一律拒。

        这条校验是**安全边界**而不是格式洁癖：``link`` 会被渲染成
        ``<a href target="_blank">``，放行 ``javascript:`` 等于把用户输入变成可执行脚本。
        """
        from .common import validate_http_url

        return validate_http_url(value, "关联链接")

    @model_validator(mode="after")
    def resume_links_are_exclusive(self) -> TrackCreate:
        """内部简历与外部简历**不能同时关联**（T6）。

        为什么用 422 而不是"后一个覆盖前一个"：两个字段同时非空只可能来自调用方
        把它们各自的两次选择叠在一个 payload 里（例如前端漏清另一侧）。静默挑一个
        会让界面显示 A、库里存 B，而这条记录的用途正是"这一版投给了谁"——猜错的
        代价比一次明确的报错大得多。

        清空关联不算冲突：两个都为 ``None`` 合法（"没记"就是没记），此时后端**保留**
        ``resume_title`` 标题快照（见 ``services/tracker._freeze_linked_resume``）。
        """
        if self.resume_id is not None and self.external_resume_id is not None:
            raise ValueError("使用的简历只能关联一份：内部简历与外部简历不能同时选，请取消其中一个")
        return self


class TrackUpdate(TrackCreate):
    """PUT 语义：整体替换一条进度。"""


class TrackStatusPatch(BaseModel):
    """``PATCH /api/tracker/{id}/status`` 的请求体（整改 #15）。

    只带"要改成哪个状态"（和可选的状态日期）。为什么不复用 ``TrackUpdate``：
    那是**整份替换**，要求 job_id/resume_id/channel/link/applied_at 全量回传——
    状态胶囊点一下就要带上整条记录，既容易撞上"内外简历互斥"校验，也会用本地旧快照
    覆盖别人刚改的字段。这里只碰 ``status``（+ 可选 ``status_date``）。
    """

    model_config = ConfigDict(extra="forbid")

    status: str = Field(max_length=24)
    # 空串 = 不改该字段（与 ``TrackCreate.status_date`` 同一套语义，同一个校验器）。
    status_date: str = Field(default="", max_length=MAX_TRACK_DATE_CHARS)

    @field_validator("status")
    @classmethod
    def status_must_be_known(cls, value: str) -> str:
        from ..vocabulary.tracker import STATUSES

        cleaned = (value or "").strip()
        if cleaned not in STATUSES:
            raise ValueError(f"未知的进度状态「{cleaned}」")
        return cleaned

    @field_validator("status_date")
    @classmethod
    def date_must_be_real(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not _is_date_or_empty(cleaned):
            raise ValueError("日期要写成 2026-09-18 这样的真实日期，或留空")
        return cleaned


class TrackQuickFieldsPatch(BaseModel):
    """``PATCH /api/tracker/{id}/quick-fields`` 的请求体（#13 快速编辑卡）。

    只带"阶段说明 + 下一步（文本与截止日期）"三项，语义是**整体覆盖这三个字段**：
    前端 Popover 卡里三个输入框始终同时提交，所以三个键都必填（``...``）——
    给默认值会让"调用方漏传 ``next_action``"被静默读成"清空下一步"，把用户的
    待办抹掉而不报错。

    为什么不用 ``TrackUpdate``：那是整份替换，要求 job_id/resume_id/channel/link/
    applied_at 全量回传，既会撞上"内外简历互斥"校验，也会用前端手里的旧快照覆盖
    别人刚改的字段。这里三个字段与 status / 简历关联 / 投递渠道互不相干。

    校验复用常量与 :func:`_is_date_or_empty`；``extra="forbid"`` 挡住"以为能顺手改
    status"的调用方（改状态有自己的端点，它要写事件）。
    """

    model_config = ConfigDict(extra="forbid")

    stage_note: str = Field(max_length=MAX_TRACK_STAGE_NOTE_CHARS)
    next_action: str = Field(max_length=MAX_TRACK_NEXT_ACTION_CHARS)
    # 空串 = 没有截止日期（只有文本也合法）；``2026-02-31`` 这类不存在的日历日 → 422。
    next_action_date: str = Field(max_length=MAX_TRACK_DATE_CHARS)

    @field_validator("next_action_date")
    @classmethod
    def date_must_be_real(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not _is_date_or_empty(cleaned):
            raise ValueError("日期要写成 2026-09-18 这样的真实日期，或留空")
        return cleaned

    @model_validator(mode="after")
    def strip_text_fields(self) -> TrackQuickFieldsPatch:
        """两端空白去掉再落库：用户手打的东西几乎总带一个尾随空格。

        与 ``TrackRecordIn`` 同一口径（那里也 ``strip()``），否则"清空"会变成
        "存了一个空格"——卡片上不显示内容，但字段非空，空态入口就不出现了。
        """
        self.stage_note = self.stage_note.strip()
        self.next_action = self.next_action.strip()
        return self


class TrackOut(TrackCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source: str
    # 所用简历的标题快照（RF-17）：简历被删（resume_id 变 NULL）后仍可读；
    # 空 = 历史关联未知。
    resume_title: str = ""
    created_at: datetime
    updated_at: datetime
    # CR-19：最近一次「已联系」跟进决策的时刻（naive UTC）；没联系过为 None。
    # 只读派生字段：由接口层按 ``application_follow_up`` 批查询补齐，不在请求模型里。
    latest_followup: datetime | None = None
    # 岗位深链（整改 #7）：这一行"点岗位名能去哪"的岗位 id。
    # **只读派生**：``job_id`` 有值时就是它（且岗位未删），否则按"同公司 + 岗位名相等
    # 或为进度标题前缀"求**唯一命中**（见 ``services/tracker_job_link.py``）。
    # 不进 ``TrackCreate``/``TrackUpdate``：它是展示层算出来的，写回去就变成一次
    # 用户无法撤销的猜测性关联。
    job_link_id: int | None = None


class TrackCreateOut(TrackOut):
    """POST result distinguishes a new row from an unchanged existing row."""

    created: bool


class TrackListOut(BaseModel):
    """列表 + 漏斗统计。统计随列表一起下发，免得前端为了画漏斗再拉一次全量。"""

    items: list[TrackOut]
    total: int
    # 各状态计数（含计数为 0 的状态），界面据此画漏斗。
    status_counts: dict[str, int] = Field(default_factory=dict)
    active_count: int
    offer_count: int
    rejected_count: int
    # 本月投递数：按 applied_at 落在当前自然月统计。
    month_count: int


class TrackStatsOut(BaseModel):
    """只带漏斗统计、不带列表行（P1-2）：前端画漏斗不再为此拖 500 行大响应。

    字段口径与 :class:`TrackListOut` 的统计部分完全一致；``summarize`` 本就是
    SQL 聚合，独立成端点后旧列表端点的统计字段保留不动（兼容）。
    """

    total: int
    status_counts: dict[str, int] = Field(default_factory=dict)
    active_count: int
    offer_count: int
    rejected_count: int
    month_count: int


class TrackMergePreview(BaseModel):
    """一条识别结果合并后会怎样——**不写库**，只回答"会发生什么"。"""

    record: TrackRecordIn
    action: str
    # 面向用户的原因，例如"已有记录处于「面试」，这条更早，保留现有进度"。
    reason: str
    # 合并前该条记录的当前状态；新建时为空串。
    current_status: str = ""


class TrackParseRequest(BaseModel):
    """粘贴的通知文本、通知截图或邮件导出文档（可同时给）。"""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(default="", max_length=MAX_TRACK_TEXT_CHARS)
    images: list[ExtractionImageInput] = Field(
        default_factory=list, max_length=MAX_EXTRACTION_IMAGE_COUNT
    )
    documents: list[ExtractionDocumentInput] = Field(
        default_factory=list, max_length=MAX_EXTRACTION_DOCUMENT_COUNT
    )

    @model_validator(mode="after")
    def require_text_or_attachments(self) -> TrackParseRequest:
        if not self.text.strip() and not self.images and not self.documents:
            raise ValueError("请粘贴通知内容，或上传至少一张截图或一份文档")
        return self


class TrackParseOut(BaseModel):
    items: list[TrackMergePreview]
    # ai / local：如实告诉用户这次是靠模型还是靠本地关键词匹配。
    parse_engine: str
    notes: list[str] = Field(default_factory=list)


class TrackApplyRequest(BaseModel):
    """用户确认后的写入。只提交勾选的条目。"""

    model_config = ConfigDict(extra="forbid")

    items: list[TrackRecordIn] = Field(default_factory=list, max_length=MAX_TRACK_RECORDS)
    # 这些条目的来源标记，默认「识别导入」；投递台自动记录时不走这个接口。
    source: str = Field(default="recognized", max_length=16)

    @field_validator("source")
    @classmethod
    def source_must_be_known(cls, value: str) -> str:
        from ..vocabulary.tracker import SOURCES

        cleaned = (value or "").strip() or "recognized"
        if cleaned not in SOURCES:
            raise ValueError(f"未知的记录来源「{cleaned}」")
        return cleaned


class TrackApplyItemResult(BaseModel):
    company: str
    title: str
    action: str
    status: str
    reason: str = ""


class TrackApplyOut(BaseModel):
    items: list[TrackApplyItemResult]
    created: int
    updated: int
    unchanged: int


# ===== 申请状态回读（R-15 C）已整条移除 =====
# 原先这里有 5 个 probe schema（条目 / 结果 / 设置 in&out / 两种请求）。回读功能连同
# ``tracker.probe.*`` 设置与门户 Cookie 一起删除，改为记录自带「关联链接」（见下方
# ``TrackCreate.link``）。要恢复请参考 git 历史，不要在这里留半套 schema。


__all__ = [
    "MAX_TRACK_RECORDS",
    "RETIRED_TRACK_FAILURE_KEYS",
    "TrackApplyItemResult",
    "TrackApplyOut",
    "TrackApplyRequest",
    "TrackCreate",
    "TrackListOut",
    "TrackMergePreview",
    "TrackOut",
    "TrackParseOut",
    "TrackParseRequest",
    "TrackQuickFieldsPatch",
    "TrackRecordIn",
    "TrackStatsOut",
    "TrackStatusPatch",
    "TrackUpdate",
]
