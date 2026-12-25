# SPDX-License-Identifier: Apache-2.0
"""I-10 默认值登记表（数据）。改默认值只改这里；类型与判定见 ``settings_default_types``。"""

from __future__ import annotations

from ..config import get_settings
from .browser.boss_keepalive import KEY_BOSS_KEEPALIVE
from .browser.session_cookie_keepalive import (
    DEFAULT_SESSION_COOKIE_DAYS,
    KEY_KEEP_SESSION_COOKIES,
    KEY_SESSION_COOKIE_DAYS,
)
from .settings_default_types import SettingDefault


def _all_scope_keys() -> list[str]:
    """助手 9 个数据范围的键（**延迟到取值时**再导入）。

    为什么不在模块顶层 import：``assistant_tools`` 包在导入期会一路拉起
    ``settings_service``，而本文件正是 ``settings_service`` 的依赖——顶层导入会成环
    （ImportError: partially initialized module）。``SettingDefault.default`` 支持无参
    可调用，延迟求值即可，语义不变。
    """
    from .assistant_tools.data_scope import SCOPE_KEYS

    # mail 是新增敏感数据源，升级后默认关闭；「恢复默认」也必须回到这个默认，
    # 否则一次重置就悄悄把邮件读取权打开了。
    return sorted(key for key in SCOPE_KEYS if key != "mail")


REGISTRY_ENTRIES: tuple[SettingDefault, ...] = (    # —— 卡：AI 模型（scope=model）——
    SettingDefault(
        key="llm_config",
        scope="model",
        kind="fields",
        default={
            "temperature": 0.1,
            "timeout_seconds": 120,
            "max_tokens": 0,
            "api_style": "openai",
            "top_p": None,
            "frequency_penalty": None,
            "presence_penalty": None,
            "seed": None,
            "top_k": None,
            "repetition_penalty": None,
            "stop": [],
            "thinking_budget": None,
            "thinking_enabled": False,
            "thinking_effort": "",
            "thinking_style": "auto",
            "context_window_tokens": 0,
            "extra_body": {},
        },
        note="只重置调参；api_key / base_url / model / provider 属于「配置身份」，保留",
    ),
    SettingDefault(
        key="assistant_compaction_model",
        scope="model",
        default="",
        note="空串 = 跟随当前生效模型",
    ),
    SettingDefault(
        key="assistant_compaction_mask_percent",
        scope="model",
        default=60,
        note="与 assistant_compaction.DEFAULT_MASK_PERCENT 一致",
    ),
    SettingDefault(
        key="assistant_compaction_summary_percent",
        scope="model",
        default=75,
        note="与 assistant_compaction.DEFAULT_SUMMARY_PERCENT 一致",
    ),
    # —— 卡：语音转写（scope=asr）——
    SettingDefault(
        key="asr_config",
        scope="asr",
        kind="fields",
        default={"base_url": "", "model": "", "protocol": "openai"},
        note="迁移前的旧键；api_key 单独一行（asr_api_key），不在本字段表内",
    ),
    SettingDefault(
        key="asr_api_key",
        scope="asr",
        storage="text",
        default="",
        resettable=False,
        note="密钥：单独一行、加密存放，永不重置（用户点一下就会丢 Key）",
    ),
    # —— 卡：求职助手（scope=assistant）——
    SettingDefault(
        key="assistant_permission",
        scope="assistant",
        default="read_only",
        note="四档最低档；放宽读取等于扩大发往模型的个人信息面",
    ),
    SettingDefault(
        key="assistant_relaxed_mode",
        scope="assistant",
        default=False,
        note="旧键（读轴）；与新四档同步写入，重置时一并回默认",
    ),
    SettingDefault(
        key="assistant_max_tool_rounds",
        scope="assistant",
        default=30,
        note="与 assistant_limits.DEFAULT_MAX_TOOL_ROUNDS 一致",
    ),
    SettingDefault(
        key="assistant_max_web_searches",
        scope="assistant",
        default=5,
        note="与 assistant_limits.DEFAULT_MAX_WEB_SEARCHES 一致；实际生效值还受工具轮次上限约束",
    ),
    SettingDefault(
        key="assistant_stream_budget_seconds",
        scope="assistant",
        default=lambda: get_settings().assistant_stream_budget_seconds,
        note="默认跟随部署配置（1800 秒），删行即回部署默认",
    ),
    SettingDefault(
        key="assistant_tool_result_max_chars",
        scope="assistant",
        default=12000,
        note="与 assistant_limits.DEFAULT_TOOL_RESULT_MAX_CHARS 一致；0 = 不限",
    ),
    SettingDefault(
        key="assistant_memory_auto_extract",
        scope="assistant",
        default=False,
        note="后台自动写记忆，默认关（与其它「助手主动行为」同一口径）",
    ),
    SettingDefault(
        key="assistant_memory_inject",
        scope="assistant",
        default=True,
        note="记忆注入总开关（T23）：默认开，升级不改变既有行为",
    ),
    # 助手「可读取的数据范围」（#4）：缺键 = 既有 9 个范围全开、新增的 mail 关闭，
    # 空数组 = 全关。默认值写成排序后的 9 个键，与 data_scope.DEFAULT_SCOPES 的空库
    # 读回值逐项相等（守卫见 tests/test_settings_defaults.py 的 _READERS 与
    # tests/test_assistant_data_scope.py）。
    SettingDefault(
        key="assistant_data_scopes",
        scope="assistant",
        default=_all_scope_keys,
        note="9 个既有范围全开、求职邮件默认关闭；关掉的范围不再进入模型上下文（数据出网边界）",
    ),
    SettingDefault(
        key="agent_task_events_enabled",
        scope="assistant",
        default=False,
        note="提醒到期自动建卡，默认关：只建卡、不执行写操作",
    ),
    SettingDefault(
        key="assistant_turn",
        scope="assistant",
        # 整份出厂值与 `AssistantTurnSetting().model_dump()` 逐字段一致：
        # 生成中再发一条默认**排队**（与 Enter 的既有行为一致），长回答默认收起。
        default={"mid_turn_mode": "queue", "expand_long_replies": False},
        note="助手回合设置（#17 中途插入模式 / #18 长回答默认展开），默认排队 + 收起",
    ),
    # CR-22：到期通知与「任务卡」开关**解耦**。提醒是产品承诺的功能，默认开——
    # 关掉它才需要用户显式动作；任务卡是否生成是另一件事，仍由上一行决定。
    SettingDefault(
        key="notify_reminder_due",
        scope="assistant",
        default=True,
        note="提醒到点通知（inbox + 通道），默认开；关闭后扫描不写任何通知",
    ),
    # CR-29：通知分组其余五个开关。口径是「要你做决定的默认打断，只告知结果的默认安静」：
    # 等待确认会卡住任务推进 → 默认开；任务/批次完成只是结果 → 默认关，回来看铃铛即可。
    SettingDefault(
        key="notify_task_waiting",
        scope="assistant",
        default=True,
        note="有任务等你确认时写一条通知（决策类，默认打断）",
    ),
    SettingDefault(
        key="notify_task_done",
        scope="assistant",
        default=False,
        note="任务完成提示（结果类，默认安静；inbox 仍由铃铛体现）",
    ),
    SettingDefault(
        key="notify_batch_done",
        scope="assistant",
        default=False,
        note="投递/采集批次完成提示（结果类，默认安静）",
    ),
    SettingDefault(
        key="notify_sound",
        scope="assistant",
        default=True,
        note="完成提示音；与通知通道分开，关掉通知不必连声音一起关",
    ),
    SettingDefault(
        key="notify_quiet_hours",
        scope="assistant",
        default=False,
        note="静默时段（22:00–08:00）：不弹窗、不出声，inbox 照常记录；默认关",
    ),
    # —— 卡：网申填表（scope=webform）——
    SettingDefault(
        key="webform_relaxed_mode",
        scope="webform",
        default=False,
        note="会代点下拉/弹层控件，默认关",
    ),
    SettingDefault(
        key="webform_live_orb_enabled",
        scope="webform",
        # 整份出厂值与 `WebFormLiveOrbSetting().model_dump()` 逐字段一致。语义是
        # 「全浏览器统一记忆」（#26）：关一次 = 所有网站的历历球都不再自动出现，默认开。
        default={"enabled": True},
        note="网申历历球总开关，默认开；#26 的持久化真源就是这一行",
    ),
    # —— 卡：界面与导航（scope=ui）——
    SettingDefault(
        key="reminder_popup_on_start",
        scope="ui",
        default=True,
        note="提醒弹窗是产品承诺的功能，默认开",
    ),
    SettingDefault(
        key="assistant_orb_enabled",
        scope="ui",
        # 整份出厂值：与 `AssistantOrbSetting()` 的 model_dump 逐字段一致（守卫会逐字比对）。
        # `ask_assistant` / `selection_actions` 是 2026-12 新加的可选字段，老库里没有它们时
        # 读回即填这份默认值，因此不需要任何迁移。
        default={
            "enabled": True,
            "tips_enabled": True,
            "selection_enabled": True,
            "ask_assistant": {
                "target": "floating",
                "auto_send": False,
                "suffix": "请帮我分析这段内容：",
            },
            "selection_actions": None,
        },
        note="悬浮球三开关默认全开、问助手默认开悬浮球且不自动发送（与 AssistantOrbSetting() 一致）",
    ),
    SettingDefault(
        key="editor_inline_format_preview",
        scope="ui",
        default=False,
        note="未编辑时按真实行内样式预览；默认关，避免每次点击多一拍",
    ),
    SettingDefault(
        key="tray_icon_follow_system",
        scope="ui",
        default=False,
        note="桌面版：托盘图标跟随系统主题（兜底开关）；默认关，应用内主题优先",
    ),
    SettingDefault(
        key="navigation_visibility",
        scope="ui",
        default={"hidden": []},
        note="默认不隐藏任何入口",
    ),
    # —— 卡：投递台（scope=apply）——
    SettingDefault(
        key="apply_blocklist",
        scope="apply",
        default={"companies": [], "keywords": []},
        note="空清单 = 不屏蔽任何公司/关键词",
    ),
    SettingDefault(key="apply_greeting_templates", scope="apply", default=[]),
    SettingDefault(
        key="browser_dock",
        scope="apply",
        # 整份出厂值与 `BrowserDockSetting().model_dump()` 一致：#22 贴靠默认**开**
        # （这是该需求的核心价值），宽度 720（480–1600 之外由模型校验拒绝）。
        default={"enabled": True, "width": 720},
        note="投递台/网申浏览器贴靠开关与宽度（#22 的存储层），默认开、720px",
    ),
    # —— T8 招呼语配图（scope=apply）——
    # 两个键都 ``resettable=False``，理由与 T1 的登录保持三键同一口径：它们不是"改错了要
    # 回去"的参数，而是用户对**外发内容**的明确意愿。发图不可撤回、且比文本更容易被站点
    # 判成营销，一键「恢复默认」把它悄悄关掉（或悄悄改回某张图）都不该是默认动作。
    # 注意：``resettable=True`` 还要求 ``tests/test_settings_defaults.py::_READERS`` 登记
    # 真实读取口（那份守卫逐键遍历）；本卡不改那个文件，因此这里保持不可重置。
    SettingDefault(
        key="apply.greeting_image_enabled",
        scope="apply",
        default=False,
        resettable=False,
        note="T8 兜底总开关：默认关（发图是主动外发内容，必须用户显式打开）",
    ),
    SettingDefault(
        key="apply.greeting_image_id",
        scope="apply",
        default=None,
        resettable=False,
        note="T8 全局默认图（user_file.id）；空 = 没有默认图。行内选择优先于它",
    ),
    # —— 卡：专用浏览器登录保持（T1：L1 会话续期 + K2 BOSS 保活）——
    # 三个键刻意 resettable=False：``browser.keep_session_cookies`` 的键名里带 "cookie"，
    # 会被 SECRET_KEY_MARKERS 判成密钥类（导入期硬校验要求这类键不可重置）；另外两个
    # 与它同一张卡、同一口径，一起排除在「恢复默认」之外——它们不是"改错了要回去"的
    # 参数，而是用户主动表达"我就要长期登录 / 我就要它别再访问 BOSS"的意愿。
    SettingDefault(
        key=KEY_KEEP_SESSION_COOKIES,
        scope="browser",
        default=True,
        resettable=False,
        note="L1 会话 Cookie 续期总开关；默认开＝用户要的行为",
    ),
    SettingDefault(
        key=KEY_SESSION_COOKIE_DAYS,
        scope="browser",
        default=DEFAULT_SESSION_COOKIE_DAYS,
        resettable=False,
        note="续期天数只接受 30/90/365；读端越界一律落回 90",
    ),
    SettingDefault(
        key=KEY_BOSS_KEEPALIVE,
        scope="apply",
        default=True,
        resettable=False,
        note="K2：每天后台访问一次 BOSS 首页保活；关闭后零 CDP 调用",
    ),
    # —— 卡：投递跟踪（scope=tracking）——
    SettingDefault(
        key="analytics_weekly_goal",
        scope="tracking",
        kind="fields",
        default={"target": 0},
        note="0 = 没设目标（不显示进度压力）",
    ),
    # （T2 已删「申请状态回读」整条链路：tracker.probe.enabled / page_url / cookie 三个
    #  键由 T1 在同一批里代删，守卫见 test_settings_defaults 的 registry 断言。）
    # —— 卡：备份与导出（scope=backup）——
    SettingDefault(
        key="export_save_location",
        scope="backup",
        storage="text",
        default="",
        note="空串 = 仅浏览器下载（默认行为）",
    ),
    SettingDefault(
        key="auto_backup_interval_days",
        scope="backup",
        default=lambda: max(1, get_settings().auto_backup_interval_days),
        note="默认跟随部署配置（7 天）",
    ),
    # —— 卡：操作习惯（scope=interaction）——
    SettingDefault(
        key="batch_operation_config",
        scope="interaction",
        default={},
        note="两节参数（生成/导出）；空对象 = 两节都未配置",
    ),
    # —— 迁移前的联网搜索旧键（只登记密钥那一行，禁止重置）——
    SettingDefault(
        key="search_deepseek_api_key",
        scope="search",
        storage="text",
        default="",
        resettable=False,
        note="迁移前的旧密钥行（保留作回滚面包屑）；密钥一律不可重置",
    ),
)
