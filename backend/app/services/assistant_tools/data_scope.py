# SPDX-License-Identifier: Apache-2.0
"""助手「可读取的数据范围」：10 个稳定范围 + 3 个预设 + 一张工具归属表。

这是**数据出网边界**，不是界面过滤：范围关掉后，该范围的数据不再进入模型的任何
通路（工具不下发、显式引用报结构化错误、界面选中被丢弃、总览裁剪并如实说明）。
界面上用户仍然看得到、改得动那些数据——两者不是一回事，卡片文案也必须这么写。

## 10 个范围（键名稳定，前端与系统提示共用）

``jobs`` 岗位（含备选岗位、岗位发现、适配度分析）/
``applications`` 投递与求职进度（队列、投递记录、进度、统计看板、诊断）/
``outreach`` 外联（内推、提醒、分享包）/
``resumes`` 内部简历（正文、版本、变体、版式、质检）/
``external_resumes`` 外部简历（上传的 PDF 等）/
``profile_claims`` 个人资料与事实台账（含求职偏好）/
``materials`` 资料箱（含文件副本库）/
``knowledge`` 知识库与技能（含产品文档、技能知识文件）/
``interview`` 面试（模拟面试、深挖、面经、题库、复盘）/
``mail`` 求职邮件（邮件正文、会话、识别与岗位关联；2026-12 新增，**默认关闭**）。

## mail 的默认值（唯一例外）

前 9 个范围沿用「缺键 = 全开」的升级行为；``mail`` 是新增敏感数据源，缺键时**关闭**。
``DEFAULT_SCOPES`` 因此不含 mail：用户显式保存过含 mail 的数组才会开启它。空数组仍
表示全关；已知键集合与开关顺序由 schemas 的 ``AssistantDataScopeKey`` 唯一派生。

## 存储（零迁移）

``AppSetting`` 是 ``key`` + JSON ``Text`` 的 KV 表，直接存 ``assistant_data_scopes``：
**缺键 = 全开**（升级后行为不变）、**空数组 = 全关**、未知 key 忽略并 warning。
值损坏同样按"缺键"处理（回到已验证的默认），并留一条 warning——宁可全开也不要让
一个坏字节把用户锁在"助手什么都不能读"里，而这正是升级那一刻的默认体验。

## 工具归属表（``TOOL_SCOPE``）

**覆盖全部已注册工具**（守卫测试逐个比对注册表，漏标/重标/未知键即红）。值为
``None`` 表示"这个工具不读任何用户数据，不受范围门禁"：

- ``get_overview``：它必须能在全部范围关闭时照样被调用，才能如实回答"已关闭"而不是
  "0 条"；裁剪在 handler 内部按范围做（见 ``job_tools._tool_get_overview``）；
- 联网搜索三件（``web_search`` / ``research_company`` / ``web_extract``）：只把用户
  写下的查询词发出去，不含本地数据；
- 历史对话与网申填充四条：用户已拍板由权限档位 ``requires_relaxed`` 管理，不进本表；
- 三个 ``task_*``：任务卡本身不含用户数据，它每一步调用的工具仍逐个受本门禁。

其余工具一律归一个范围。跨域工具按"它把哪类数据带出本地"归类：``diagnose_recent_errors``
归 ``applications``（读的是投递/网申失败与后台任务日志）、``list_share_packages`` 归
``outreach``（对外分享的简历快照）、版式模板归 ``resumes``（只服务于简历排版）。

``external_resumes`` 有两条**只读**工具（``list_external_resumes`` / ``get_external_resume``，
#3：助手可以自己发现并读当前版本正文），它们归本范围、范围关掉即不下发且直呼被拒；
**写入**不随之上线：请求级 ``resume_ref`` 与 ``run_resume_quality_check`` 的 ``resume_ref``
解析出 ``kind == "external"`` 后在写路径上仍被拦下并给出结构化错误
（``rewrite_policy.EXTERNAL_READ_ONLY``），外部简历对助手只读这条口径不变。
"""

from __future__ import annotations

import json
import logging
from typing import get_args

from sqlalchemy.orm import Session

from ...models.setting import AppSetting
from ...schemas.setting import AssistantDataScopeKey

logger = logging.getLogger(__name__)

#: ``AppSetting.key``（KV 表，值是 JSON 字符串）。
SETTING_KEY = "assistant_data_scopes"

#: 10 个范围键：**单一真值在 schema 的 ``Literal``**（接口契约与这里是同一份）。
#: ``get_args`` 保留字面量的书写顺序，因此它就是界面上的开关顺序。
SCOPE_KEYS: tuple[str, ...] = get_args(AssistantDataScopeKey)

#: 面向用户/模型的中文名（结构化错误文案与系统提示共用，避免两处措辞漂移）。
SCOPE_LABELS: dict[str, str] = {
    "jobs": "岗位",
    "applications": "投递与求职进度",
    "outreach": "内推与提醒",
    "resumes": "内部简历",
    "external_resumes": "外部简历",
    "profile_claims": "个人资料与事实台账",
    "materials": "资料箱",
    "knowledge": "知识库与技能",
    "interview": "面试记录",
    "mail": "求职邮件",
}

#: 预设：键名稳定（前后端与文案共用），值为范围集合。
PRESETS: dict[str, tuple[str, ...]] = {
    # 「全部」就是字面意义上的全部（Q-17）：按钮写着「全部」，却把求职邮件排除在外，
    # 用户点完会以为助手能读邮件、实际读到的是"未授权"。默认值（DEFAULT_SCOPES）仍不含
    # mail —— 那是"缺键时"的升级口径，与用户主动点「全部」是两件事。
    "all": tuple(SCOPE_KEYS),
    # 求职闭环：投递一条龙需要的六个范围；不含面试记录、资料箱与知识库。
    "job_loop": (
        "jobs",
        "applications",
        "outreach",
        "resumes",
        "external_resumes",
        "profile_claims",
    ),
    # 最小：只让助手看岗位与简历原文。
    "minimal": ("jobs", "resumes"),
}

#: 缺键 / 损坏时的默认值：升级前已存在的 9 个范围全部开启（升级不改变既有行为），
#: 新增的 mail 范围默认关闭——邮件属于新增敏感数据源，不能因「缺键全开」自动开放。
DEFAULT_SCOPES: frozenset[str] = frozenset(key for key in SCOPE_KEYS if key != "mail")

#: 工具 → 范围（``None`` = 不受范围门禁，理由见模块 docstring）。
#: **新增工具必须在这里加一行**，守卫测试会逐个比对 ``_registry`` 的注册表。
TOOL_SCOPE: dict[str, str | None] = {
    # —— core ——
    "search_product_docs": "knowledge",
    "read_skill_knowledge": "knowledge",
    "get_overview": None,
    "list_jobs": "jobs",
    "get_job": "jobs",
    "create_job": "jobs",
    "update_job": "jobs",
    "list_resumes": "resumes",
    "get_resume": "resumes",
    "get_profile": "profile_claims",
    "update_profile": "profile_claims",
    "add_profile_entry": "profile_claims",
    "list_application_tracks": "applications",
    "get_application_track": "applications",
    "create_application_track": "applications",
    "update_application_track": "applications",
    # —— data ——
    "list_materials": "materials",
    "get_material": "materials",
    "create_material": "materials",
    "update_material": "materials",
    "list_claims": "profile_claims",
    "get_claim": "profile_claims",
    "create_claim": "profile_claims",
    "update_claim": "profile_claims",
    "list_candidate_jobs": "jobs",
    "get_candidate_job": "jobs",
    "create_candidate_job": "jobs",
    "update_candidate_job": "jobs",
    "import_candidate_job": "jobs",
    "list_skills": "knowledge",
    "get_skill": "knowledge",
    "create_skill": "knowledge",
    "update_skill": "knowledge",
    "list_format_templates": "resumes",
    "create_format_template": "resumes",
    "update_format_template": "resumes",
    "list_user_files": "materials",
    "read_user_file": "materials",
    "get_job_preferences": "profile_claims",
    "create_job_preference": "profile_claims",
    "update_job_preference": "profile_claims",
    "queue_list": "applications",
    "queue_update_priority": "applications",
    "apply_start": "applications",
    "search_knowledge": "knowledge",
    # Q-30 助手产出可下载文件：导出读简历归 resumes；写文本文件/出 PDF 落资料箱归 materials。
    "export_resume": "resumes",
    "write_text_file": "materials",
    "write_document_pdf": "materials",
    # —— relaxed（另由 requires_relaxed 管理，故不重复纳入范围门禁）——
    "list_web_form_fills": None,
    "get_web_form_fill": None,
    "list_chat_conversations": None,
    "get_chat_conversation": None,
    # —— report ——
    "list_interview_sessions": "interview",
    "get_interview_report": "interview",
    "list_drill_sessions": "interview",
    "get_drill_report": "interview",
    "list_interview_experiences": "interview",
    "create_interview_experience": "interview",
    "list_question_banks": "interview",
    "get_question_bank": "interview",
    "list_reviews": "interview",
    "get_interview_review": "interview",
    "create_interview_review": "interview",
    "update_resume_layout": "resumes",
    "update_resume": "resumes",
    "list_reminders": "outreach",
    "create_reminder": "outreach",
    "update_reminder": "outreach",
    "list_referrals": "outreach",
    "create_referral": "outreach",
    "update_referral": "outreach",
    "list_share_packages": "outreach",
    "create_share_package": "outreach",
    "list_apply_queue": "applications",
    "list_apply_records": "applications",
    "get_analytics_overview": "applications",
    "list_match_analyses": "jobs",
    "get_job_match": "jobs",
    "analyze_job_match": "jobs",
    "list_knowledge": "knowledge",
    "get_knowledge": "knowledge",
    "create_knowledge": "knowledge",
    "update_knowledge": "knowledge",
    # —— search（公开资料，不含本地数据）——
    "web_search": None,
    "research_company": None,
    # —— document（简历文档类）——
    "get_resume_status": "resumes",
    "list_versions": "resumes",
    "create_resume_version": "resumes",
    "restore_resume_version": "resumes",
    "list_variants": "resumes",
    "get_entry": "resumes",
    "update_resume_field": "resumes",
    "add_resume_entry": "resumes",
    "reorder_sections": "resumes",
    "set_entry_layout": "resumes",
    # —— quality（只读质检）——
    "run_resume_quality_check": "resumes",
    "check_ats_match": "resumes",
    "get_resume_preflight": "resumes",
    "compare_resume_versions": "resumes",
    # —— diagnosis ——
    "diagnose_recent_errors": "applications",
    # —— web ——
    "web_extract": None,
    "import_jobs_from_url": "jobs",
    # —— tasks ——
    "task_create": None,
    "task_status": None,
    "task_cancel": None,
    # —— external_resume（#3 外部简历只读枚举与正文读取）——
    "list_external_resumes": "external_resumes",
    "get_external_resume": "external_resumes",
    # —— mail（求职邮件中心只读工具；范围默认关闭，由用户在设置里显式开启）——
    "search_mail": "mail",
    "get_mail_message": "mail",
    "list_mail_threads": "mail",
    "summarize_mail_actions": "mail",
    # —— ISSUE-017 工具按需发现（只读注册表/MCP 元数据，不受范围门禁）——
    "search_tools": None,
    "load_tool_schema": None,
}


def tool_scope(name: str) -> str | None:
    """工具所属范围；``None`` = 不受范围门禁或未登记。"""
    return TOOL_SCOPE.get(name)


def is_tool_in_scope(name: str, scopes: frozenset[str]) -> bool:
    """``name`` 在给定范围集合下是否可见（不受门禁的工具恒 True）。"""
    scope = TOOL_SCOPE.get(name)
    return scope is None or scope in scopes


def normalize(scopes: object) -> frozenset[str]:
    """把任意输入规范成已知范围集合；未知 key 忽略并 warning（不抛错、不静默全开）。"""
    if not isinstance(scopes, (list, tuple, set, frozenset)):
        logger.warning("助手数据范围不是数组（%r），已按默认全部开启处理", type(scopes))
        return DEFAULT_SCOPES
    enabled: set[str] = set()
    for item in scopes:
        key = str(item).strip()
        if key in SCOPE_KEYS:
            enabled.add(key)
        else:
            logger.warning("助手数据范围里有未知 key %r，已忽略", key)
    return frozenset(enabled)


def get_enabled_scopes(db: Session) -> frozenset[str]:
    """当前开启的范围。**每轮工具循环都重读**（与 ``get_max_tool_rounds`` 同一个口）。

    缺键（升级后首次运行）= 全开；空数组 = 全关；值损坏 / 类型不对 = 按缺键处理并
    warning（见模块 docstring）。
    """
    row = db.get(AppSetting, SETTING_KEY)
    if row is None:
        return DEFAULT_SCOPES
    try:
        raw = json.loads(row.value)
    except (json.JSONDecodeError, TypeError):
        logger.warning("助手数据范围设置数据损坏，已按默认全部开启处理")
        return DEFAULT_SCOPES
    if raw is None:
        # 显式 null：与缺键同义（用户没表达过"关掉哪个"）。
        return DEFAULT_SCOPES
    return normalize(raw)


def save_enabled_scopes(db: Session, scopes: object) -> frozenset[str]:
    """保存范围（整数组落库）。未知 key 已在前置校验拒掉，这里只做保序规范化。"""
    enabled = normalize(scopes)
    ordered = [key for key in SCOPE_KEYS if key in enabled]
    row = db.get(AppSetting, SETTING_KEY)
    serialized = json.dumps(ordered, ensure_ascii=False)
    if row is None:
        db.add(AppSetting(key=SETTING_KEY, value=serialized))
    else:
        row.value = serialized
    db.commit()
    return enabled


def preset_of(scopes: frozenset[str]) -> str:
    """与哪个预设完全一致；都不一致返回 ``"custom"``。"""
    for key, members in PRESETS.items():
        if set(members) == set(scopes):
            return key
    return "custom"


def disabled_scopes(scopes: frozenset[str]) -> tuple[str, ...]:
    """被关闭的范围（固定顺序，便于文案与断言逐项比对）。"""
    return tuple(key for key in SCOPE_KEYS if key not in scopes)


def disabled_labels(scopes: frozenset[str]) -> list[str]:
    """被关闭范围的中文名。"""
    return [SCOPE_LABELS[key] for key in disabled_scopes(scopes)]


def denied_detail(scope: str) -> str:
    """结构化拒绝文案（引用被关范围的对象时回给用户/模型）。"""
    label = SCOPE_LABELS.get(scope, scope)
    return f"数据范围「{label}」已被你在设置里关闭，助手不能读取它。请到「设置 → 助手行为 → 数据范围」打开后再试。"


def scope_notice_block(scopes: frozenset[str]) -> str:
    """系统提示里的「本轮数据范围」块；全部开启时返回空串（默认提示逐字不变）。"""
    labels = disabled_labels(scopes)
    if not labels:
        return ""
    joined = "、".join(labels)
    return "\n".join(
        [
            f"【本轮数据范围（用户设置）】用户已在「设置 → 助手行为 → 数据范围」里关闭了：{joined}。",
            "- 这些范围的数据**不会**通过任何工具或上下文发给你：相关工具不在你的工具列表里，"
            "即使直接调用工具名也会被拒绝。",
            "- 不要为这些范围承诺“我查一下”，也不要声称“已经查过了”；更不要凭历史消息或常识"
            "编造其中的内容。",
            "- 用户问到这些内容时，如实说明该范围已被关闭，并告诉他去「设置 → 助手行为 → "
            "数据范围」打开后再问；不要把它说成“没有数据”或“0 条”。",
        ]
    )


__all__ = [
    "DEFAULT_SCOPES",
    "PRESETS",
    "SCOPE_KEYS",
    "SCOPE_LABELS",
    "SETTING_KEY",
    "TOOL_SCOPE",
    "denied_detail",
    "disabled_labels",
    "disabled_scopes",
    "get_enabled_scopes",
    "is_tool_in_scope",
    "normalize",
    "preset_of",
    "save_enabled_scopes",
    "scope_notice_block",
    "tool_scope",
]
