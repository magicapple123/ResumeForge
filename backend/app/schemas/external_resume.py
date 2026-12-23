# SPDX-License-Identifier: Apache-2.0
"""外部简历的请求/响应结构（清单 `21.3–21.5）。

三个边界刻意用结构表达，而不是靠调用方记得：

- **只读快照**：回显里没有可编辑正文、没有版式参数，只有原件引用与提取文本；
- **扫描件允许没有文字**：`has_text=False` 是一个合法的上传结果（行照样创建），
  界面据此标「未提取到文字」；正文为空时绝不能被当成"检查通过"；
- **检查项是条目化结论、没有总分**：`checks` 里每个 key 是稳定协议值（前端按它取
  语言包文案），长度/比例/覆盖率按 key 解释，不提供任何汇总分数。
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

# 单份外部简历文件上限：与面试材料链路同一个数（10 MB）。一份简历远用不到这个量级，
# 它只是"别把整本手册传上来"的闸。
MAX_EXTERNAL_RESUME_BYTES = 10 * 1024 * 1024
# 文件名的展示上限（与模型 name 列一致）。
MAX_NAME_CHARS = 256
# 备注上限：与内部简历 `MAX_RESUME_NOTE_CHARS`（schemas/resume.py）同一个数。两处都写
# 字面量而不是互相 import：schemas 之间不建依赖边，读这一行就知道口径是多少。
MAX_EXTERNAL_NOTE_CHARS = 2000
# 检查项 key 的闭集（协议值，永不翻译）。顺序即界面展示顺序；`keywords` 只在有 JD
# 时出现（没有该分项 ≠ 0 分）。
ANALYSIS_CHECK_KEYS: tuple[str, ...] = (
    "placeholder",
    "quantification",
    "contact",
    "length",
    "weak_wording",
    "keywords",
)


class ExternalResumeBrief(BaseModel):
    """列表/上传回显的一行（不含正文，列表不需要 20k 字）。"""

    id: int
    file_id: int
    name: str
    # 原件的 MIME（由 user_file 带出）：前端据此决定"原件"标签是 iframe 预览还是下载。
    mime: str = ""
    text_chars: int
    # 上传时是否提取到了文字。false = 扫描件/无文字层：原件可预览，但不能做文本检查、
    # 也不能直接"用于面试"（面试材料正文要求非空）。
    has_text: bool
    job_id: int | None = None
    job_title: str = ""
    # 关联岗位的公司名：岗位进回收站时为空串（与标题同口径，不绕过 live 条件）。
    job_company: str = ""
    # ===== 收藏与备注（迁移 0031 / T28）=====
    # 是否收藏。收藏是**标记**不是编辑：写它不许刷新 `updated_at`（R2「点星星跳行」）。
    favorite: bool = False
    # 收藏时刻；null = 从没收藏过（取消收藏时清回 null）。
    favorited_at: datetime | None = None
    # 用户备注（"这份是给甲方的那版"）。空串 = 没写，界面据此不渲染备注行。
    note: str = ""
    created_at: datetime
    updated_at: datetime
    # 上传接口的警告（如"没有文字层"）；列表/详情默认空——警告属于"这次上传的结果"。
    warnings: list[str] = Field(default_factory=list)


class ExternalResumeDetail(ExternalResumeBrief):
    """详情：在列表字段之上带提取到的正文（界面「查看文本」直接用）。"""

    text: str = ""
    # 当前版本的来源协议值（``upload`` / ``edit`` / ``restore`` / ``recognize``）；
    # 历史遗留行取不到时为空串，前端按"无标记"处理。``recognize`` = 机器识别，需核对。
    current_source: str = ""
    # 上传时的原件名（Q5）：导出弹窗的「原件名」选项要预览它，缺失时为空串。
    original_name: str = ""


class ExternalResumeUnitOut(BaseModel):
    """列表的**顶层条目**（组级分页，2026-12-04 #2）。

    一条要么是「同岗位组」（该岗位有至少两份有效外部简历），要么是「独立文件」
    （单份的岗位 / 没有关联岗位）。两种形态共用同一组字段，前端只按 `kind` 决定渲染：

    - `key` 是稳定的顶层主键（`job:<id>` / `file:<id>`），分页与展开状态都以它为键；
    - `total_count` 是**该岗位全部有效文件**的份数（不受关键词影响），
      `matched_count` 是当前筛选命中的份数——两者在搜索时不同，界面用「N 份匹配」
      区分"这个岗位一共几份"与"这次搜到几份"；
    - `files` 是当前筛选命中、且属于这一条的文件（组：该岗位命中的全部文件，
      独立文件：它自己）；组内按最近更新倒序、时间相同按 id 倒序。
    - `favorite_count` / `earliest_created_at` 是**全量口径**的聚合（2026-12-04 002/003/006）：
      组头收藏列要画「三态星」、上传时间列要给组内**最早**的那一个时间。两者都不能跟着
      `keyword` 走，也不能从 `files` 里数——`files` 只是本次命中的那几份。
      独立文件取自身（`favorite_count` = 0/1、`earliest_created_at` = 它自己的上传时间）。
      两个字段都带默认值：老响应 / 老夹具没有它们时前端按「0 / 无」渲染，不会整片报错。
    """

    key: str
    kind: Literal["group", "file"]
    job_id: int | None = None
    job_title: str = ""
    #: 组头岗位公司名（聚合自同岗位的有效 Job 行；回收站岗位不贡献）。
    job_company: str = ""
    total_count: int
    matched_count: int
    #: 组头摘要：最近更新的那一份（独立文件就是它自己）。
    latest_name: str = ""
    latest_updated_at: datetime | None = None
    #: 组内已收藏份数（0 … `total_count`）；独立文件取自身。
    favorite_count: int = 0
    #: 组内最早上传时间（`min(created_at)`）；独立文件取自身。
    earliest_created_at: datetime | None = None
    files: list[ExternalResumeBrief] = Field(default_factory=list)


class ExternalResumeListOut(BaseModel):
    items: list[ExternalResumeBrief]
    total: int
    page: int
    page_size: int
    #: 组级分页（`?group=job`）才填：顶层条目（组 + 独立文件），按页下发。
    #: 默认空数组 = 旧的按文件列表，既有调用方读 `items` / `total` 的行为不变。
    units: list[ExternalResumeUnitOut] = Field(default_factory=list)
    #: 顶层条目总数（分页器的 total）。`total` 始终是**命中文件数**，两者不能混用。
    top_total: int | None = None


class ExternalResumeUpdateInput(BaseModel):
    """PATCH：改名 / 关联岗位。

    `job_id` 用 `model_fields_set` 区分"没传"与"显式传 null（取消关联）"：只用
    `None` 当默认值会让"取消关联"永远做不到。
    """

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=MAX_NAME_CHARS)
    job_id: int | None = Field(default=None, ge=1)


class ExternalResumeFavoriteInput(BaseModel):
    """收藏开关：只认 `favorite` 一个字段。

    `extra="forbid"` 是刻意的：收藏**只改标记**，连 `note` 一起传上来是调用方写错了，
    与其静默忽略、不如 422 出来（否则"顺手存备注"会变成一条没生效的请求）。
    """

    model_config = ConfigDict(extra="forbid")

    favorite: bool


class ExternalResumeNoteInput(BaseModel):
    """备注：空串 = 清空（与内部简历 `ResumeNoteUpdate` 同一口径）。

    上限在 Pydantic 与 `services/external_resume_actions.set_note` 各挡一次：schema 给
    422，服务层给"直接调服务"的调用方（测试夹具 / 将来的批量导入）同一个边界。
    """

    model_config = ConfigDict(extra="forbid")

    note: str = Field(default="", max_length=MAX_EXTERNAL_NOTE_CHARS)


class AnalysisHit(BaseModel):
    """一条原文证据：1 基行号 + 截断后的原文片段。"""

    line: int
    text: str


class KeywordCoverage(BaseModel):
    """关键词覆盖（只有 JD 抽得出目标词时才出现）。"""

    target: list[str]
    matched: list[str]
    missing: list[str]
    # 命中词数 / 目标词数；与 `count`/`sample_size` 同一口径，单独给一份便于前端直接显示。
    coverage_ratio: float


class AnalysisCheck(BaseModel):
    """一类文本检查的结论。

    按 key 解释数字：

    - `placeholder`：count = 命中占位符的行数；
    - `quantification`：count = 含数字/百分号的行数，ratio = count / sample_size；
    - `contact`：count = 手机号与邮箱出现的总次数；
    - `length`：count = 正文字数，sample_size = 内容行数（估算页数在顶层）；
    - `weak_wording`：count = 弱表述开头的行数，ratio = count / sample_size；
    - `keywords`：count = 命中的目标词数，sample_size = 目标词总数，ratio = 覆盖率，
      `keywords` 字段给出逐词清单。
    """

    key: str
    count: int = 0
    ratio: float | None = None
    sample_size: int = 0
    # 最多 10 条原文证据（count 才是全量）；不做分页——这是"抽查几条"的视图。
    items: list[AnalysisHit] = Field(default_factory=list)
    keywords: KeywordCoverage | None = None


class ExternalResumeAnalysisOut(BaseModel):
    """一次文本检查的完整结果：**没有总分**，只有条目化结论与篇幅事实。"""

    resume_id: int
    text_chars: int
    line_count: int
    # 按每页约 1200 字估算，仅展示用（不做版式检查）。
    estimated_pages: float
    has_text: bool
    checks: list[AnalysisCheck] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class ExternalResumeSuggestion(BaseModel):
    """一条岗位化建议：问题 + 改法 + 可在简历正文里逐字定位的原文片段。

    ``fragment`` 必须是简历正文中**逐字出现**的一段（后端校验不通过就不下发）；
    前端据此定位到对应编辑块，定位不到的片段不会出现在列表里。
    """

    priority: Literal["high", "medium", "low"] = "medium"
    issue: str
    suggestion: str
    fragment: str = ""


class ExternalResumeSuggestionsOut(BaseModel):
    """岗位化建议结果：不改动简历，只给条目化建议与提示性警告。"""

    resume_id: int
    job_id: int | None = None
    job_title: str = ""
    company: str = ""
    items: list[ExternalResumeSuggestion] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


# 单块 / 单段的新文字上限：够改一整段，也挡得住"手滑把整份简历粘进一个块"。
MAX_EDIT_TEXT_CHARS = 4000
# 编辑单元类型（协议值，永不翻译）：PDF 文本块 / Word 段落 / 整篇纯文本。
EDIT_KINDS: tuple[str, ...] = ("pdf", "docx", "text")


class ExternalResumeBlockOut(BaseModel):
    """一个可点选的编辑单元。

    PDF 的块带 bbox / 字号 / 行距 / 对齐（前端据此画点选热区并按原参数显示）；
    DOCX 段落与整篇文本没有纸面坐标，几何字段全为 0。
    """

    block_id: str
    # 1 基页码；docx / text 恒为 0（不分页）。
    page: int = 0
    text: str = ""
    editable: bool = True
    # 不可编辑的原因码（可编辑时为空串）：pdf_block_rotated / docx_paragraph_not_editable …
    reason: str = ""
    x0: float = 0.0
    y0: float = 0.0
    x1: float = 0.0
    y1: float = 0.0
    size: float = 0.0
    leading: float = 0.0
    # left / center / right / justify
    align: str = ""


class ExternalResumeBlocksHealth(BaseModel):
    """读侧体检（#13 L2）：这一版的文本层是否可能已经被打散。

    ``ok=False`` 时前端显示「这一版可能已损坏」+「恢复到上一版」；它只是**提示**，
    不阻止继续编辑（正常简历也可能有若干单字块）。
    """

    ok: bool = True
    single_char_ratio: float = 0.0
    block_count: int = 0


class ExternalResumeBlocksOut(BaseModel):
    """一份外部简历的编辑视图：格式 + 编辑单元 + 页面尺寸（PDF 才有）。"""

    resume_id: int
    kind: str
    page_count: int = 0
    page_width: float = 0.0
    page_height: float = 0.0
    blocks: list[ExternalResumeBlockOut] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    # #13：PDF 的读侧体检；DOCX / TXT 不解析版面，为 None。
    health: ExternalResumeBlocksHealth | None = None


class ExternalResumeEditInput(BaseModel):
    """一次改字：改哪一块、改成什么、要不要顺手把下方内容下移。

    ``shift_below`` 是用户在溢出确认里选「下移并保存」时才传的量（pt，正数向下）；
    默认 0 = 什么都不动（与 Acrobat 的文本框行为一致）。
    """

    model_config = ConfigDict(extra="forbid")

    block_id: str = Field(min_length=1, max_length=64)
    text: str = Field(default="", max_length=MAX_EDIT_TEXT_CHARS)
    # 上限取"一页高度"的量级：块变高几百 pt 是正常情形，卡太紧会把合法的下移挡成 422。
    shift_below: float = Field(default=0.0, ge=0.0, le=1000.0)


class ExternalResumeRevisionOut(BaseModel):
    """历史版本列表的一行（不复制正文：字节在各 `user_file` 里）。"""

    id: int
    file_id: int
    text_chars: int
    has_text: bool
    # upload / edit / restore
    source: str
    created_at: datetime
    # 是否当前版本（`file_id` 与简历当前 file_id 相同）。
    current: bool = False
    # #36：这一版文件占用字节（来自 `user_file.size`，文件缺失按 0）。
    size_bytes: int = 0
    # #36：是否可手动清理。False 时 ``blocked_reason`` 给原因码（current / original /
    # referenced），前端据此把勾选框置灰并说明原因。
    deletable: bool = True
    blocked_reason: str = ""
    # #36：这份简历被多少条投递记录引用（队列行 + 已执行条目；简历级计数，不是版本级）。
    ref_count: int = 0
    # #13 L1：相邻两版都是编辑、字数却暴涨 >50%（或从有文字变成没文字）时，标这一版
    # 「可能已损坏」。只读已存字段，不解析 PDF。
    suspicious: bool = False
    # Q5：这一版文件的上传原件名（导出弹窗按「原件名」下载旧版时预览它）。
    original_name: str = ""


class ExternalResumeRevisionsOut(BaseModel):
    resume_id: int
    items: list[ExternalResumeRevisionOut] = Field(default_factory=list)
    total: int = 0
    # #36：全部版本去重后的文件占用字节（同一 file_id 只计一次）。
    total_bytes: int = 0


class ExternalResumeRevisionsCleanupRequest(BaseModel):
    """#36 手动清理旧版本：勾选要删除的版本 id 清单（去重、上限 500）。"""

    model_config = ConfigDict(extra="forbid")

    revision_ids: list[int] = Field(max_length=500)

    @field_validator("revision_ids")
    @classmethod
    def _dedupe(cls, value: list[int]) -> list[int]:
        if not value:
            raise ValueError("请至少选择一个版本")
        return list(dict.fromkeys(value))


class ExternalResumeRevisionsCleanupOut(BaseModel):
    """清理结果：实际删除条数 + 清理后剩余版数与占用（前端据此刷新汇总行）。"""

    deleted: int
    total: int
    total_bytes: int


class ExternalResumeRevisionTextOut(BaseModel):
    """某一版历史版本的正文（T12：点「对比」时才取，列表里不带）。

    正文按需从那一版自己的文件重新提取，所以 `text` 可能与 ``text_chars`` 对不上
    （提取是启发式的：同一份 PDF 用不同库版本读，行数可能差几处）。界面只用它做
    **行级对比**，字数仍以列表里的 `text_chars` 为准——那一个数是当初落库时算的。
    """

    revision_id: int
    text: str = ""
    text_chars: int = 0
    has_text: bool = False


class ExternalResumeBlockMeasureIn(BaseModel):
    """保存前预算：只给新文字（块 id 在路径里）。"""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(default="", max_length=MAX_EDIT_TEXT_CHARS)


class ExternalResumeBlockMeasureOut(BaseModel):
    """预算结果：放不放得下、要缩到多少、还能再写几行。"""

    block_id: str
    page: int = 0
    lines_before: int = 0
    lines: int = 0
    delta_pt: float = 0.0
    overflow: bool = False
    scale: float = 1.0
    font_size: float = 0.0
    scaled: bool = False
    available_pt: float = 0.0
    spare_lines: int = 0


class ExternalResumeEditOut(BaseModel):
    """编辑结果：新的简历详情 + 新版本 + 几何变化（前端画红框 / 提示用）。"""

    resume: ExternalResumeDetail
    revision: ExternalResumeRevisionOut
    kind: str
    block_id: str
    page: int = 0
    # 块高变化（pt，> 0 = 变高）。docx / text 恒为 0。
    delta_pt: float = 0.0
    # 新文字是否压到下方内容 / 是否缩过字号 / 是否执行了下移。
    overflow: bool = False
    scaled: bool = False
    shifted: bool = False
    lines_before: int = 0
    lines_after: int = 0
    # #11：实际字号比例（1.0 = 原字号）与下方可用空间（pt）。
    scale: float = 1.0
    available_pt: float = 0.0
    warnings: list[str] = Field(default_factory=list)


class ExternalResumeRestoreOut(BaseModel):
    """恢复到某个历史版本的结果：返回刷新后的详情 + 新写入的那条版本。"""

    resume: ExternalResumeDetail
    revision: ExternalResumeRevisionOut
    warnings: list[str] = Field(default_factory=list)


class ExternalResumeRecognizeOut(BaseModel):
    """扫描件 / 图片识别出文字后的结果：新版本（``source=recognize``）+ 识别链路来源。

    ``parser`` 与面试材料链路同口径：``ocr`` DeepSeek OCR、``vision`` 视觉模型；
    界面据此说明"原件发给了谁"。识别结果必须人工核对，警告里带这条提示。
    """

    resume: ExternalResumeDetail
    revision: ExternalResumeRevisionOut
    parser: str = "vision"
    warnings: list[str] = Field(default_factory=list)


__all__ = [
    "ANALYSIS_CHECK_KEYS",
    "EDIT_KINDS",
    "MAX_EDIT_TEXT_CHARS",
    "MAX_EXTERNAL_NOTE_CHARS",
    "MAX_EXTERNAL_RESUME_BYTES",
    "MAX_NAME_CHARS",
    "AnalysisCheck",
    "AnalysisHit",
    "ExternalResumeAnalysisOut",
    "ExternalResumeBlockOut",
    "ExternalResumeBlocksOut",
    "ExternalResumeBrief",
    "ExternalResumeDetail",
    "ExternalResumeEditInput",
    "ExternalResumeEditOut",
    "ExternalResumeFavoriteInput",
    "ExternalResumeListOut",
    "ExternalResumeNoteInput",
    "ExternalResumeRecognizeOut",
    "ExternalResumeRestoreOut",
    "ExternalResumeRevisionOut",
    "ExternalResumeRevisionTextOut",
    "ExternalResumeRevisionsCleanupOut",
    "ExternalResumeRevisionsCleanupRequest",
    "ExternalResumeRevisionsOut",
    "ExternalResumeSuggestion",
    "ExternalResumeSuggestionsOut",
    "ExternalResumeUpdateInput",
    "KeywordCoverage",
]
