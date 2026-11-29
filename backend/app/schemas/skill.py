# SPDX-License-Identifier: Apache-2.0
"""助手技能 Schema：列表项、详情、创建与更新，以及导入/安装的请求与响应。"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_SKILL_NAME_CHARS = 64
MAX_SKILL_DESCRIPTION_CHARS = 255

# 技能上限（T14 统一口径）：提示词进系统提示，注入了就占预算；知识文件进数据库与备份。
# 这组数字必须与**模型看到的工具描述**一致（create_skill / update_skill 的 description），
# 由 backend/tests/test_skill_limits_guard.py 正则交叉校验——两处写不同数字时模型会按
# 更宽的口径调用，最后在保存时撞 422，用户看到的是"助手说能加，实际加不进去"。
MAX_SKILL_PROMPT_CHARS = 12_000
MAX_SKILL_FILE_CHARS = 20_000
MAX_SKILL_FILES = 30
# 单文件限制挡不住"30 个都贴着上限"的技能包；合计上限才是真正约束上下文/备份体积的那条。
MAX_SKILL_TOTAL_FILE_CHARS = 60_000
MAX_SKILL_FILE_PATH_CHARS = 255


class AssistantSkillFileInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    path: str = Field(min_length=1, max_length=MAX_SKILL_FILE_PATH_CHARS)
    content: str = Field(default="", max_length=MAX_SKILL_FILE_CHARS)

    @field_validator("path")
    @classmethod
    def path_must_stay_inside_the_skill(cls, value: str) -> str:
        """知识文件路径最多两层（``references/x.md``），且不能越出技能目录。

        #24 起导入要吃 Agent Skills 标准包，标准包用 ``references/`` ``assets/``
        ``scripts/`` 区分内容；只允许一层的旧规则会让"导入成功但一编辑就 422"——
        详情接口原样回传 ``references/x.md``，工作台再提交时被自己的校验拒掉。
        ``..``、绝对路径与盘符仍然禁止：那是路径穿越。
        """
        value = value.strip().replace("\\", "/")
        if not value:
            raise ValueError("知识文件名不能为空")
        parts = [part for part in value.split("/") if part]
        if any(part in {".", ".."} for part in parts) or ":" in value:
            raise ValueError("知识文件名不能包含路径穿越")
        if len(parts) > 4:
            raise ValueError("知识文件路径最多四层，如 references/x.md")
        return "/".join(parts)


# 详情接口一次最多回传多少知识文件正文；超出后只回文件名，避免一个超大技能包
# 把响应撑到几十 MB（工作台编辑时会用到正文，所以不能只给清单）。
# 与合计上限对齐：合法的技能包（<=60,000 字）永远能完整加载，不会出现"能保存却读不全"。
MAX_SKILL_DETAIL_FILE_CHARS = MAX_SKILL_TOTAL_FILE_CHARS


class AssistantSkillFileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    path: str
    size_bytes: int
    content: str = ""


class AssistantSkillOut(BaseModel):
    """技能列表项。``prompt`` 正文不回传：列表只需要展示元信息。"""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    enabled: bool
    source_name: str
    prompt_chars: int
    files: list[str]
    updated_at: datetime
    # 0016（#31D/E）：四段内容的另外三段 + 版本 + 生成/验证状态。
    # 手工导入的老技能默认空串 / 1 / 0 / 空状态，界面不显示徽标。
    when_to_use: str = ""
    steps: str = ""
    pitfalls: str = ""
    version: int = 1
    generated: bool = False
    validation_status: str = ""
    last_loaded_at: datetime | None = None


class AssistantSkillDetail(AssistantSkillOut):
    """技能详情：查看与编辑都需要提示词正文和文件内容。"""

    prompt: str = ""
    file_details: list[AssistantSkillFileOut] = Field(default_factory=list)
    # 为真表示有知识文件因超出上限没带正文；前端此时不要覆盖式提交 files，
    # 否则会把没加载到的内容写丢。
    files_truncated: bool = False


class AssistantSkillCreate(BaseModel):
    """在工作台里手工创建技能。"""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=MAX_SKILL_NAME_CHARS)
    description: str = Field(default="", max_length=MAX_SKILL_DESCRIPTION_CHARS)
    prompt: str = Field(default="", max_length=MAX_SKILL_PROMPT_CHARS)
    # deprecated（T14）：技能改为按对话启用；保留字段兼容旧客户端，但不再影响注入。
    enabled: bool = True
    files: list[AssistantSkillFileInput] = Field(default_factory=list, max_length=MAX_SKILL_FILES)

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("技能名称不能为空")
        return value

    @model_validator(mode="after")
    def files_must_fit_the_total_budget(self) -> "AssistantSkillCreate":
        total = sum(len(item.content) for item in self.files)
        if total > MAX_SKILL_TOTAL_FILE_CHARS:
            raise ValueError(
                f"知识文件合计不能超过 {MAX_SKILL_TOTAL_FILE_CHARS:,} 字符，"
                f"当前 {total:,} 字符；请减少文件数量或精简内容"
            )
        return self

    def require_prompt(self) -> "AssistantSkillCreate":
        if not self.prompt.strip():
            raise ValueError("请填写技能提示词：它决定这个技能让助手怎么做")
        return self


class AssistantSkillUpdate(BaseModel):
    """更新技能；只提交要改的字段。``files`` 提交时整体替换。"""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=MAX_SKILL_NAME_CHARS)
    description: str | None = Field(default=None, max_length=MAX_SKILL_DESCRIPTION_CHARS)
    prompt: str | None = Field(default=None, max_length=MAX_SKILL_PROMPT_CHARS)
    # deprecated（T14）：全局开关不再参与注入，保留字段兼容旧客户端（工作台已不再提交它）。
    enabled: bool | None = None
    files: list[AssistantSkillFileInput] | None = Field(default=None, max_length=MAX_SKILL_FILES)

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank_when_set(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = " ".join(value.split())
        if not value:
            raise ValueError("技能名称不能为空")
        return value

    @model_validator(mode="after")
    def files_must_fit_the_total_budget(self) -> "AssistantSkillUpdate":
        # 只提交部分字段时 files 为 None（不动已有文件），此时不校验合计。
        total = sum(len(item.content) for item in self.files or ())
        if total > MAX_SKILL_TOTAL_FILE_CHARS:
            raise ValueError(
                f"知识文件合计不能超过 {MAX_SKILL_TOTAL_FILE_CHARS:,} 字符，"
                f"当前 {total:,} 字符；请减少文件数量或精简内容"
            )
        return self


# ---------------------------------------------------------------------------
# 导入 / 安装（#24 标准包、#25 URL 与 GitHub）
# ---------------------------------------------------------------------------


class AssistantSkillImportOut(AssistantSkillOut):
    """导入结果：技能本身 + **导入边界**。

    ``warnings`` 说清这次导入做了什么妥协：``scripts`` 已保存但不执行、二进制被跳过、
    名称与目录不一致、未声明许可证……这些边界写在文档里没人看，必须随结果回给界面。
    """

    warnings: list[str] = Field(default_factory=list)


class AssistantSkillInstallRequest(BaseModel):
    """从链接或 GitHub 安装技能包。

    不带 ``path`` 时先**列出候选**（一个仓库常有多个技能）；带 ``path`` 时导入选中的那个。
    """

    model_config = ConfigDict(extra="forbid")

    source: Literal["url", "github"] = "url"
    url: str | None = Field(default=None, max_length=2_000)
    repo: str | None = Field(default=None, max_length=200)
    ref: str | None = Field(default=None, max_length=100)
    path: str | None = Field(default=None, max_length=MAX_SKILL_FILE_PATH_CHARS * 2)

    @model_validator(mode="after")
    def source_must_be_complete(self) -> "AssistantSkillInstallRequest":
        if self.source == "url":
            if not (self.url or "").strip():
                raise ValueError("请填写技能包的下载地址")
            if self.repo:
                raise ValueError("按链接安装时不接受 repo 参数")
        else:
            if not (self.repo or "").strip():
                raise ValueError("请填写仓库名（owner/repo）")
            if self.url:
                raise ValueError("按 GitHub 安装时不接受 url 参数")
        return self


class AssistantSkillCandidate(BaseModel):
    """一个可选安装的候选技能（仓库或压缩包里的一个 SKILL.md）。"""

    path: str
    name: str
    description: str = ""
    license: str = ""
    file_count: int = 0
    scripts: int = 0
    # 主文件被跳过或解析失败：前端置灰不可装，``blocked_reason`` 说明原因。
    blocked: bool = False
    blocked_reason: str = ""


class AssistantSkillInstallOut(BaseModel):
    """安装结果：候选清单 + 已导入的技能（二选一，取决于是否已选中）。"""

    label: str
    candidates: list[AssistantSkillCandidate] = Field(default_factory=list)
    imported: AssistantSkillImportOut | None = None
    # 候选清单阶段就能说清的边界（被跳过的超限 / 二进制成员等）。
    warnings: list[str] = Field(default_factory=list)
