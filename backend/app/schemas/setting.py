# SPDX-License-Identifier: Apache-2.0
"""设置 Schema：当前大模型配置、配置记录与联网搜索设置。"""

from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

# LLM 配置与探测相关的常量/模型已迁至 ``schemas/setting_llm.py``；这里 re-export，
# 保持 ``from app.schemas.setting import LLMConfig`` 等既有导入路径不变。
from .setting_llm import (  # noqa: F401  (re-export：保持既有导入路径)
    API_STYLES,
    MIN_MAX_TOKENS,
    RESERVED_EXTRA_BODY_KEYS,
    THINKING_STYLE_UNMANAGED,
    THINKING_STYLES,
    UNLIMITED_MAX_TOKENS,
    LLMApiKeyRevealResult,
    LLMConfig,
    LLMConfigOut,
    LLMConfigRecordCreate,
    LLMConfigRecordOut,
    LLMGlobalRecordOut,
    LLMModelsRequest,
    LLMModelsResult,
    LLMSessionKeyIn,
    LLMSessionKeyOut,
    LLMTestRequest,
    LLMTestResult,
    LLMThinkingRequest,
    LLMThinkingResult,
)

# 搜索深度三档（P4-08）：摘要 / 标准 / 深入。**唯一真值是 `depth`**，旧的
# `fetch_pages` 只保留"读得懂、认得回"的兼容映射，见 `SearchConfig`。
SEARCH_DEPTHS = ("snippet", "standard", "deep")
# `depth` → 旧 `fetch_pages` 的等价档位（方向一：回显与旧前端兼容）。
DEPTH_TO_FETCH_PAGES = {"snippet": 0, "standard": 2, "deep": 3}
# 旧 `fetch_pages` → `depth`（方向二：0 → 摘要；1–2 → 标准；3 → 深入）。
FETCH_PAGES_TO_DEPTH = {0: "snippet", 1: "standard", 2: "standard", 3: "deep"}


class SearchConfig(BaseModel):
    """联网搜索设置。

    多个来源会并发查询后合并去重：Bing RSS 与 DuckDuckGo 开箱可用，SearXNG 需要
    用户填自己的实例地址（公共实例经常限流，所以不预置默认值）。DeepSeek / Tavily /
    Jina 需要单独的 API Key，**默认不启用**——没配 key 时它不参与并发，不会"假装搜索成功"。

    ## 搜索深度（P4-08）

    ``depth`` 是**唯一真值**：``snippet`` 不抓正文、``standard`` 抓 2 页各 2 段、
    ``deep`` 抓 5 页各 3 段。旧字段 ``fetch_pages`` 保留为**只读兼容**——存量的
    「抓取正文的条数」读出来按 ``0→snippet / 1–2→standard / 3→deep`` 折算成档位，
    保存时只写 ``depth``（见 ``services.web_search_settings``），所以两套值不会各说一套。
    """

    sources: list[
        Literal["bing", "duckduckgo", "searxng", "deepseek", "tavily", "jina", "custom"]
    ] = Field(default_factory=lambda: ["bing", "duckduckgo"], min_length=1, max_length=7)
    # 自建 SearXNG 实例根地址，例如 http://localhost:8080
    searxng_url: str = Field(default="", max_length=512)
    # 搜索深度。默认「标准」：只给摘要的搜索回答不了"这个岗位具体做什么"。
    depth: Literal["snippet", "standard", "deep"] = "standard"
    # **已弃用**：只读兼容旧配置与旧前端；写入端只认 `depth`。
    fetch_pages: int = Field(default=0, ge=0, le=3)
    # 每次搜索**最多**返回多少条（上限，不是精确值：模型可用 limit 要更少；
    # 实际条数还受单个来源的取数上限与去重/相关性过滤限制）。
    max_results: int = Field(default=8, ge=1, le=50)
    # DeepSeek Search / Fetch 的密钥。**这里永远不应出现明文**：读取时是掩码
    # （``********``）或空串，真实密钥由 settings_service 加密后单独存储。
    deepseek_api_key: str = Field(default="", max_length=200)
    # **只读**：运行时是否已有可用的 DeepSeek 密钥（含借用当前模型 Key）。
    # 导入弹窗据此在「显式 DeepSeek 网页抓取」时提前提示「去配置」，而不是让用户
    # 点一次预览才拿到失败。写入端忽略该字段。
    deepseek_key_ready: bool = Field(default=False)
    # Tavily / Jina 的密钥（同上：读取时只可能是掩码或空串）。
    tavily_api_key: str = Field(default="", max_length=200)
    jina_api_key: str = Field(default="", max_length=200)
    # --- CR-09 自定义搜索来源（v1 只有一套）---
    # 模板决定端点与字段映射的默认值；``custom_*`` 留空即用模板默认。
    custom_template: Literal["moonshot", "generic"] = "moonshot"
    #: 卡片上的显示名（空 = 用模板名）。
    custom_name: str = Field(default="", max_length=40)
    #: 根地址（http/https，公网域名或本机回环；不接受内网 IP 字面量）。
    custom_base_url: str = Field(default="", max_length=512)
    #: 端点**只能是相对路径**（SSRF 边界：路径不能改写目标主机）。
    custom_search_path: str = Field(default="", max_length=200)
    custom_fetch_path: str = Field(default="", max_length=200)
    #: 响应里结果数组的位置（``a.b`` / ``a[0].b``）。
    custom_results_field: str = Field(default="", max_length=120)
    #: 搜索响应是否直接带回正文（默认开：省一次抓取）。
    custom_include_content: bool = True
    #: 自定义端点的密钥（与其它 Key 同口径：只回掩码、加密落盘、不进备份明文）。
    custom_api_key: str = Field(default="", max_length=200)

    @model_validator(mode="before")
    @classmethod
    def depth_from_legacy_fetch_pages(cls, data: Any) -> Any:
        """旧配置只有 `fetch_pages` 时把它折算成 `depth`（显式给了 `depth` 就以它为准）。"""
        if not isinstance(data, dict) or "depth" in data:
            return data
        raw_pages = data.get("fetch_pages")
        if raw_pages is None:  # 没配或显式 null 都按「没有旧配置」处理
            return data
        try:
            legacy = int(raw_pages)
        except (TypeError, ValueError):
            return data
        return {**data, "depth": FETCH_PAGES_TO_DEPTH.get(legacy, "standard")}

    @model_validator(mode="after")
    def fill_legacy_fetch_pages(self) -> "SearchConfig":
        """调用方没给 `fetch_pages` 时按 `depth` 折算，让旧前端读到的值也是对的。

        旧前端只认 `fetch_pages`（0~3）；不折算的话它会把"标准档"显示成"只取摘要"，
        用户改了别的字段一保存就把深度降回摘要。
        """
        if "fetch_pages" not in self.model_fields_set:
            # `depth` 已确定（显式或由旧值折算），回填等价的旧取值。
            # 模型没有开 `validate_assignment`，这里直接赋值不会再次触发校验。
            self.fetch_pages = DEPTH_TO_FETCH_PAGES.get(self.depth, 2)
        return self

    @field_validator("sources")
    @classmethod
    def sources_must_be_unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("deepseek_api_key", "tavily_api_key", "jina_api_key", "custom_api_key")
    @classmethod
    def api_key_must_be_stripped(cls, value: str) -> str:
        # 粘贴时带的首尾空白/换行不能进密文，否则鉴权必然失败。
        return value.strip()

    @field_validator("custom_base_url")
    @classmethod
    def custom_base_url_must_be_public_http(cls, value: str) -> str:
        from .search_custom import normalize_custom_base_url

        return normalize_custom_base_url(value)

    @field_validator("custom_search_path", "custom_fetch_path")
    @classmethod
    def custom_endpoint_must_be_relative(cls, value: str) -> str:
        from .search_custom import validate_custom_path

        return validate_custom_path(value)

    @field_validator("custom_results_field")
    @classmethod
    def custom_field_must_be_simple(cls, value: str) -> str:
        from .search_custom import validate_custom_field

        return validate_custom_field(value)

    @field_validator("searxng_url")
    @classmethod
    def searxng_url_must_be_http(cls, value: str) -> str:
        value = value.strip().rstrip("/")
        if not value:
            return ""
        if not value.startswith(("http://", "https://")):
            raise ValueError("SearXNG 地址必须以 http:// 或 https:// 开头")
        return value

    @property
    def page_budget(self) -> int:
        """本档位要抓几页正文（0 = 只取摘要）。"""
        return {"snippet": 0, "standard": 2, "deep": 5}[self.depth]

    def configured_sources(self) -> list[str]:
        """真正会参与并发的来源：需要 Key / 地址而没配的不入列。

        **这不是白名单**——只是"没凭据就跑不起来"的诚实过滤：没配 Key 的 Tavily
        若出现在可用列表里，用户会以为在用它。
        """
        available: list[str] = []
        for source in dict.fromkeys(self.sources or ["bing"]):
            if source == "searxng" and not self.searxng_url:
                continue
            if source == "deepseek" and not self.deepseek_api_key:
                continue
            if source == "tavily" and not self.tavily_api_key:
                continue
            if source == "jina" and not self.jina_api_key:
                continue
            if source == "custom":
                # 自定义源至少要有一个能打到的根地址；generic 还要求搜索端点。
                if not self.custom_base_url:
                    continue
                if self.custom_template == "generic" and not self.custom_search_path:
                    continue
            available.append(source)
        return available


class ReminderPopupSetting(BaseModel):
    """应用打开时是否弹出近期提醒（默认开）。"""

    enabled: bool = True


class InlineFormatPreviewSetting(BaseModel):
    """制作台：未编辑时按真实行内样式预览（含字号，默认关）。"""

    enabled: bool = False


class TrayIconFollowSystemSetting(BaseModel):
    """桌面版：托盘图标是否跟随系统主题（默认关，应用内主题优先）。"""

    enabled: bool = False


class WebFormRelaxedModeSetting(BaseModel):
    """网申填表「放宽模式」开关（默认关）。

    开启后程序会尝试代点下拉/弹层选项并代勾用户逐条确认过的声明项；日期选择器与
    文件上传仍不代做。边界描述见 ``engine.core.relaxed_kind``。
    """

    enabled: bool = False


class AssistantRelaxedModeSetting(BaseModel):
    """求职助手「放宽模式」开关（默认关）。

    开启后助手可读取完整资料：姓名、电话等敏感身份字段，网申填表的真实填写值，
    以及历史对话。提前告知的边界（前端卡片与系统提示都会写明）：**API 密钥等
    凭据与全局配置无论如何都不会发送给模型**，简历照片的二进制内容也不发送。
    """

    enabled: bool = False


#: 助手生成中「再发一条」的两种处理方式（与前端 ``AssistantMidTurnMode`` 逐字一致）。
#: ``queue`` = 排队等本轮结束（默认，Enter 一直是它）；``interrupt`` = 插到队首并打断本轮。
AssistantMidTurnMode = Literal["queue", "interrupt"]


class AssistantTurnSetting(BaseModel):
    """助手输入区与长回答显示的两项设置（清单 #17 + #18，同一条记录）。

    两项放在同一个对象里：它们都是"这一轮怎么发 / 这条回答怎么显示"的助手行为参数，
    设置页在同一张卡里改，整对象 PUT（只带一项会把另一项打回默认）。

    - ``mid_turn_mode``：生成中再发一条 = 排队（默认）还是打断并发送；
    - ``expand_long_replies``：长回答挂载时是否默认展开（默认收起）。
    """

    mid_turn_mode: AssistantMidTurnMode = "queue"
    expand_long_replies: bool = False


class WebFormLiveOrbSetting(BaseModel):
    """网申填表「历历球」（悬浮球）的总开关（清单 #26，默认开）。

    语义是**全浏览器统一记忆**：关一次，所有网站的 live 会话都不再自动出现；
    读写的真实入口在 ``services/webform/live_targets``（本次只提供设置存储与端点，
    存储值由 #26 的实现在切换时读写）。
    """

    enabled: bool = True


class BrowserDockSetting(BaseModel):
    """投递台 / 网申填表打开的浏览器是否贴靠简历通窗口，以及贴靠宽度（清单 #22）。

    ``width`` 范围 480–1600：小于 480 放不下网申表单的主要控件，大于 1600 在常见
    1080p 主屏上一定越界（越界夹取由 #22 的 ``dock_args`` 负责，这里只存用户意愿）。
    """

    enabled: bool = True
    width: int = Field(default=720, ge=480, le=1600)


#: 划词区域（协议值，与前端 ``TOU_TU_SELECTION_REGIONS`` 逐字一致）。
TouTouSelectionRegion = Literal["resume-experience", "job-description", "clipboard", "text"]

#: 划词浮条可显示的动作（协议值，与前端 ``TouTouSelectionActionId`` 逐字一致）。
#: 放在 schema 层是为了让拼错的动作 id 直接 422，而不是落库后变成一个永远不显示的名字。
TouTouSelectionActionId = Literal[
    "rewrite",
    "star",
    "numbers",
    "check-duplicates",
    "jd-match",
    "keywords",
    "explain",
    "copy",
    "save-material",
    "recognize",
    "ask-assistant",
    "reminder",
    "translate",
]


class AskAssistantSetting(BaseModel):
    """划词「问助手」三项：跳转目标、是否自动发送、拼接在选中文本后的后缀。

    默认值即产品决策：打开悬浮球助手、**不**自动发送、后缀「请帮我分析这段内容：」。
    后缀是喂给模型的 prompt 片段，不是界面文案，所以没有翻译版本。
    """

    target: Literal["floating", "page"] = "floating"
    auto_send: bool = False
    suffix: str = "请帮我分析这段内容："


class AssistantOrbSetting(BaseModel):
    """「投投」悬浮球的用户设置（入口默认开，提示标语与划词浮条默认也开）。

    ``ask_assistant`` 与 ``selection_actions`` 都是**可选兼容字段**：老客户端/老数据
    不带它们时按默认回落（问助手三项走产品默认、动作表走前端代码里的 ``REGION_ACTIONS``），
    因此本轮零数据库迁移——设置仍存在同一个 KV 键里，整对象读写。
    """

    enabled: bool = True
    # 两个子开关都默认开以兼容老数据：存量裸 bool（与缺该字段的旧对象）读回时补 True。
    tips_enabled: bool = True
    selection_enabled: bool = True  # 选中文字后浮出动作条（Q9）。
    ask_assistant: AskAssistantSetting = Field(default_factory=AskAssistantSetting)
    #: 按区域覆盖浮条动作；``None`` = 没配过（前端回落到代码默认表）。
    selection_actions: dict[TouTouSelectionRegion, list[TouTouSelectionActionId]] | None = None

    @field_validator("selection_actions")
    @classmethod
    def _reject_empty_region(
        cls,
        value: dict[TouTouSelectionRegion, list[TouTouSelectionActionId]] | None,
    ) -> dict[TouTouSelectionRegion, list[TouTouSelectionActionId]] | None:
        """每个区域至少保留 1 个动作：全关掉的区域等于把那条浮条废掉。"""
        if value is None:
            return value
        empty = [region for region, actions in value.items() if not actions]
        if empty:
            raise ValueError(f"每个区域至少要保留一个动作：{', '.join(empty)}")
        return value


class AutoBackupIntervalSetting(BaseModel):
    """自动备份间隔（天）。用户可在设置页调整，保存进 KV 后下次调度检查即生效。"""

    interval_days: int = Field(default=7, ge=1, le=365)


#: 助手「可读取的数据范围」的 10 个稳定键（#4）。**这里是不重复定义的那一份**：
#: 请求模型用它做校验（拼错一个词 → 422），服务层 ``assistant_tools.data_scope`` 用
#: ``get_args`` 从它派生 ``SCOPE_KEYS``。为什么定义在 schemas：``test_import_direction``
#: 禁止 schemas 反过来依赖 services，而"哪些键合法"本身就是接口契约。
#: 顺序 = 界面上开关的顺序（前端直接用后端返回的 ``scope_keys``）。
#:
#: ``mail`` 是 2026-12 求职邮件中心新增的敏感数据源：升级后**默认关闭**，不沿用
#: 「缺键全开」——邮件正文的敏感度与岗位/简历不同，必须由用户显式开启（见 data_scope）。
AssistantDataScopeKey = Literal[
    "jobs",
    "applications",
    "outreach",
    "resumes",
    "external_resumes",
    "profile_claims",
    "materials",
    "knowledge",
    "interview",
    "mail",
]


class AssistantDataScopeSetting(BaseModel):
    """求职助手「可读取的数据范围」：10 个稳定键的**子集**（空数组 = 全关）。

    这是**数据出网边界**（哪些数据可以进模型上下文），不是界面过滤——关掉某个范围后
    界面照旧能看能改，只是助手读不到。请求只接受 :data:`AssistantDataScopeKey` 里的键：
    拼错一个词会被 422 拒绝，而不是静默变成"没勾上"（后者用户以为关掉了、实际没关，
    或以为开着、其实关着，两种都更糟）。
    """

    scopes: list[AssistantDataScopeKey] = Field(default_factory=list, max_length=10)

    @field_validator("scopes")
    @classmethod
    def scopes_must_be_unique(
        cls, value: list[AssistantDataScopeKey]
    ) -> list[AssistantDataScopeKey]:
        # 合法性由 Literal 保证；这里只去重（同一个键勾两次不该产生两条记录）。
        return list(dict.fromkeys(value))


class AssistantDataScopePresetOut(BaseModel):
    """一个预设（键名 + 它包含的范围）。前端只用键名取文案，不自己复制一份集合。"""

    key: str
    scopes: list[str]


class AssistantDataScopeOut(BaseModel):
    """当前生效的数据范围 + 匹配到的预设（都不匹配 = ``custom``）。"""

    scopes: list[str]
    preset: str
    scope_keys: list[str] = Field(default_factory=list)
    presets: list[AssistantDataScopePresetOut] = Field(default_factory=list)


class AssistantLimitSetting(BaseModel):
    """求职助手的两条运行上限：工具轮次上限与整链时间预算。

    默认值与 ``services/assistant_limits`` 逐项一致（30 轮 / 1800 秒），由单测钉住。
    两者都能随时改：轮次上限**下一轮**即刻生效，预算**下一次请求**生效。越界直接由
    这里拒绝（422），不静默夹到边界——用户以为设成了 5 而实际被夹成 1 更糟。
    """

    max_tool_rounds: int = Field(default=30, ge=1, le=100)
    stream_budget_seconds: int = Field(default=1800, ge=1, le=86400)


class AssistantSearchLimitSetting(BaseModel):
    """一轮回答最多执行几次联网搜索（默认 5，范围 1–50）。

    独立成一条设置而不是塞进 ``AssistantLimitSetting``：那样一次保存会把「轮次 / 预算」
    两项与搜索额度绑在一起，用户在别的卡上改一个数字也可能顺手改掉搜索额度。

    实际生效值还要再受工具轮次上限约束（``min(设置值, 工具轮次上限 - 2)``）——这里只
    校验用户填的数字本身；越界直接 422，不静默夹到边界（用户以为设成了 50 而实际被夹成
    1，比报错更糟）。
    """

    max_web_searches: int = Field(default=5, ge=1, le=50)


class ExportSaveLocationIn(BaseModel):
    """导出产物保存位置的控制请求；目录只能由本机原生选择器提供。"""

    clear: bool = False


class ExportSaveLocationOut(BaseModel):
    """当前生效的导出落盘位置（空串 = 默认浏览器下载目录）。"""

    path: str = ""


NAVIGATION_CORE_KEYS = frozenset({"/", "/jobs", "/resumes", "/profile", "/apply", "/settings"})
NAVIGATION_OPTIONAL_KEYS = frozenset(
    {
        "/webform",
        "/tracker",
        "/analytics",
        "/favorites",
        "/assistant",
        "/materials",
        "/knowledge",
        "/skills",
        "/interview",
        "/claims",
        "/trash",
    }
)


class NavigationVisibility(BaseModel):
    """用户隐藏的导航模块；隐藏只影响入口，不删除数据或路由。"""

    hidden: list[str] = Field(default_factory=list, max_length=32)

    @field_validator("hidden")
    @classmethod
    def hidden_must_be_unique_and_safe(cls, value: list[str]) -> list[str]:
        cleaned = [str(item).strip() for item in value if str(item).strip()]
        return list(dict.fromkeys(cleaned))


class AgentTaskEventsSetting(BaseModel):
    """提醒到期自动生成任务卡开关（默认关；只建卡、不执行任何写操作）。"""

    enabled: bool = False
