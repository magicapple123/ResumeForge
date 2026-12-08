# SPDX-License-Identifier: Apache-2.0
"""求职识别的规则词表与纯函数（可离线单测，不含数据库访问）。

规则版本 5 的三处修复（真实数据反馈）：

- 「综合素质测评 / 测评」进 assessment 词表：腾讯「邀请你参加综合素质测评」不再因
  正文顺带提到「进入面试」被判 interview；
- 主题级优先级：「欢迎投递…职位」「已收到你的申请」这类**回执型主题**优先于正文
  里的流程描述（投递邀请正文常列出"简历筛选--在线测评--面试"后续流程）；
- 拒信 / Offer / HR 回复只认明确语义，英文宽泛单词不再单独作为求职依据。

同时维护服务商域名黑名单：github.com / gitlab.com / google.com / microsoft.com /
apple.com / amazon.com / npmjs.com 等"非招聘域名"不参与"已知公司域名"强关系。
"""

from __future__ import annotations

import re

from ...models.mail_content import (
    MAIL_CATEGORY_APPLICATION_RECEIPT,
    MAIL_CATEGORY_ASSESSMENT,
    MAIL_CATEGORY_HR_REPLY,
    MAIL_CATEGORY_INTERVIEW,
    MAIL_CATEGORY_OFFER,
    MAIL_CATEGORY_OTHER,
    MAIL_CATEGORY_REJECTION,
)

#: 业务规则版本：任一规则/词表变化就 +1；启动时据此对已有数据补一次重识别。
RECOGNITION_RULES_VERSION = 5

#: 免费邮箱域名不参与"已知公司域名"的强关系判断。
FREE_MAIL_DOMAINS: frozenset[str] = frozenset(
    {
        "gmail.com",
        "googlemail.com",
        "qq.com",
        "foxmail.com",
        "163.com",
        "126.com",
        "yeah.net",
        "outlook.com",
        "hotmail.com",
        "live.com",
        "yahoo.com",
        "icloud.com",
        "me.com",
        "aol.com",
        "protonmail.com",
        "proton.me",
    }
)
#: 非招聘服务商域名：OAuth / 开发者平台 / 账号安全通知，不参与已知公司域名强关系。
SERVICE_DOMAINS: frozenset[str] = frozenset(
    {
        "github.com",
        "githubusercontent.com",
        "gitlab.com",
        "bitbucket.org",
        "google.com",
        "googleapis.com",
        "accounts.google.com",
        "microsoft.com",
        "microsoftonline.com",
        "login.microsoftonline.com",
        "apple.com",
        "amazon.com",
        "aws.amazon.com",
        "npmjs.com",
        "pypi.org",
        "docker.com",
        "slack.com",
        "notion.so",
        "figma.com",
        "vercel.com",
        "cloudflare.com",
        "stripe.com",
        "openai.com",
        "anthropic.com",
        "heroku.com",
        "digitalocean.com",
        "atlassian.com",
        "zoom.us",
        "linkedin.com",
    }
)

#: 拒信关键词：只放**明确结束语义**（按钮文案「拒绝」、客套话「不合适」不算）。
REJECTION_KEYWORDS: tuple[str, ...] = (
    "很遗憾",
    "十分遗憾",
    "非常遗憾",
    "未通过",
    "未能通过",
    "无法继续",
    "流程结束",
    "流程终止",
    "不再推进",
    "感谢关注，但",
    "感谢您的关注，但",
    "不予录用",
    "未获录用",
    "暂不匹配",
    "not moving forward",
    "unfortunately",
    "we regret",
    "not selected",
    "position has been filled",
    "no longer under consideration",
)
#: 测评关键词：包含「综合素质测评 / 测评」这类真实校招邮件写法。
ASSESSMENT_KEYWORDS: tuple[str, ...] = (
    "综合素质测评",
    "综合素质测试",
    "职业测评",
    "性格测评",
    "人才测评",
    "测评",
    "在线测评",
    "测评邀请",
    "测评通知",
    "测评链接",
    "校招测评",
    "笔试通知",
    "笔试邀请",
    "在线笔试",
    "在线测试",
    "编程测试",
    "能力测评",
    "coding test",
    "online assessment",
    "assessment link",
)
#: 面试关键词。
INTERVIEW_KEYWORDS: tuple[str, ...] = (
    "面试邀请",
    "邀请您参加面试",
    "邀请你参加面试",
    "面试通知",
    "面试安排",
    "安排面试",
    "视频面试",
    "线上面试",
    "电话面试",
    "进入面试",
    "面试时间",
    "面试邀约",
    "一面",
    "二面",
    "终面",
    "hr 面",
    "interview invitation",
    "invite you to interview",
    "schedule an interview",
)
#: 投递回执/投递邀请关键词。
APPLICATION_RECEIPT_KEYWORDS: tuple[str, ...] = (
    "欢迎投递",
    "感谢投递",
    "感谢您投递",
    "感谢你的投递",
    "简历已收到",
    "简历已查收",
    "申请已提交",
    "已收到你的申请",
    "已收到您的申请",
    "已收到你投递的简历",
    "投递成功",
    "投递已收到",
    "application received",
    "thank you for applying",
    "thanks for applying",
)
#: 回执型**主题**短语：主题命中时优先于正文里的流程描述。
RECEIPT_SUBJECT_PHRASES: tuple[str, ...] = (
    "欢迎投递",
    "感谢投递",
    "感谢您投递",
    "感谢你的投递",
    "已收到你的申请",
    "已收到您的申请",
    "已收到你投递的简历",
    "简历已收到",
    "申请已提交",
    "投递成功",
    "投递已收到",
    "application received",
    "thank you for applying",
    "thanks for applying",
)
#: 兼容旧导出（外部/测试只读该结构时仍可用）。
CATEGORY_KEYWORDS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (MAIL_CATEGORY_REJECTION, REJECTION_KEYWORDS),
    (MAIL_CATEGORY_ASSESSMENT, ASSESSMENT_KEYWORDS),
    (MAIL_CATEGORY_INTERVIEW, INTERVIEW_KEYWORDS),
    (MAIL_CATEGORY_APPLICATION_RECEIPT, APPLICATION_RECEIPT_KEYWORDS),
)

#: Offer 语义分两档：强短语任意位置；「录用通知/发放 offer」要求主题开头或直接对话
#: 上下文，避免「招聘流程：…--发放录用通知」这种流程说明被当成 Offer。
OFFER_STRONG_PHRASES: tuple[str, ...] = (
    "正式录用",
    "已录用",
    "获得录用",
    "入职邀请",
    "offer letter",
    "offer of employment",
    "we are pleased to offer",
    "pleased to offer you",
    "congratulations on your offer",
)
OFFER_SUBJECT_PHRASES: tuple[str, ...] = (
    "录用通知",
    "offer 通知",
    "offer通知",
    "录用意向",
)
OFFER_GENERIC_PHRASES: tuple[str, ...] = (
    "录用通知",
    "发放 offer",
    "发放offer",
    "offer 已发",
    "offer已发",
)
_OFFER_DIRECT_MARKERS: tuple[str, ...] = (
    "恭喜",
    "您",
    "你",
    "欢迎加入",
    "请查收",
    "现正式",
    "我们决定",
    "正式向",
)

#: 中文求职关键词（中文语境歧义小）。
CHINESE_JOB_KEYWORDS: tuple[str, ...] = (
    "招聘",
    "岗位",
    "职位",
    "简历",
    "投递",
    "应聘",
    "申请",
    "面试",
    "测评",
    "笔试",
    "录用",
    "入职",
    "校招",
    "社招",
    "内推",
    "背调",
    "招聘团队",
)
#: 英文只认明确短语；单字 application / position / career / resume / cv 不再参与。
EXPLICIT_ENGLISH_JOB_PHRASES: tuple[str, ...] = (
    "job application",
    "application received",
    "interview invitation",
    "invite you to interview",
    "schedule an interview",
    "job offer",
    "offer letter",
    "we are hiring",
    "hiring team",
    "talent acquisition",
    "recruiter",
    "recruiting team",
    "position applied",
    "your application",
    "thank you for applying",
    "campus recruitment",
    "career opportunity",
)
#: 兼容旧导入名。
JOB_KEYWORDS: tuple[str, ...] = CHINESE_JOB_KEYWORDS + EXPLICIT_ENGLISH_JOB_PHRASES

SENDER_HINTS: tuple[str, ...] = (
    "hr",
    "recruit",
    "talent",
    "career",
    "jobs",
    "campus",
    "zhaopin",
    "xiaozhao",
)
#: 账号/授权/安全类通知：即使域名在已知公司域名里，也不能据此进求职视图。
_OAUTH_SECURITY_PHRASES: tuple[str, ...] = (
    "oauth",
    "authorization",
    "authorisation",
    "access token",
    "third-party application",
    "third party application",
    "verify your email",
    "verify your account",
    "password reset",
    "reset your password",
    "new login",
    "sign-in attempt",
    "security alert",
    "verification code",
    "验证码",
    "登录验证",
    "安全提醒",
    "应用授权",
    "第三方应用",
    "授权登录",
)
#: 类别 → 建议的求职进度状态（复用 models/tracker 的稳定状态码词表）。
_SUGGESTED_STATUS: dict[str, str] = {
    MAIL_CATEGORY_APPLICATION_RECEIPT: "applied",
    MAIL_CATEGORY_HR_REPLY: "screening",
    MAIL_CATEGORY_ASSESSMENT: "assessment",
    MAIL_CATEGORY_INTERVIEW: "interview",
    MAIL_CATEGORY_OFFER: "offer",
    MAIL_CATEGORY_REJECTION: "rejected",
}

_REPLY_SUBJECT_RE = re.compile(r"^\s*(?:(?:re|fw|fwd|答复|回复|回覆|转发)\s*[:：])", re.IGNORECASE)
_QUOTE_MARKERS: tuple[str, ...] = (
    "写道",
    "wrote:",
    "-----原始邮件-----",
    "------------------ original message",
    "在 20",
)


def text_bundle(thread, messages) -> dict:
    """断言/识别用的文本包：只取主题、参与发件人与正文截断（不外发附件内容）。"""
    subject = getattr(thread, "subject", "") or ""
    body_parts: list[str] = []
    senders: list[str] = []
    for message in messages[:10]:
        if message.body_text:
            body_parts.append(message.body_text[:4000])
        if message.from_address:
            senders.append(message.from_address)
    return {
        "subject": subject[:500],
        "senders": senders[:10],
        "body": "\n".join(body_parts)[:8000],
    }


def sender_domain(address: str) -> str:
    value = (address or "").strip().casefold()
    return value.rsplit("@", 1)[-1] if "@" in value else ""


def is_service_domain(domain: str) -> bool:
    return (domain or "").strip().casefold() in SERVICE_DOMAINS


def is_known_company_domain_candidate(domain: str) -> bool:
    """可参与"已知公司域名"的域名：非免费邮箱、非服务商、看起来像公司域。"""
    cleaned = (domain or "").strip().casefold()
    if not cleaned or "." not in cleaned:
        return False
    if cleaned in FREE_MAIL_DOMAINS or cleaned in SERVICE_DOMAINS:
        return False
    return not any(cleaned == item or cleaned.endswith("." + item) for item in SERVICE_DOMAINS)


def match_offer(text: str) -> str:
    """Offer 判定：强短语直接命中；泛化短语要求主题开头或直接对话上下文。"""
    lowered = (text or "").casefold()
    stripped = lowered.lstrip()
    for phrase in OFFER_STRONG_PHRASES:
        if phrase in lowered:
            return phrase
    for phrase in OFFER_SUBJECT_PHRASES:
        if stripped.startswith(phrase):
            return phrase
    for phrase in OFFER_GENERIC_PHRASES:
        start = 0
        while True:
            position = lowered.find(phrase, start)
            if position < 0:
                break
            window = lowered[max(0, position - 30) : position + len(phrase) + 30]
            if any(marker in window for marker in _OFFER_DIRECT_MARKERS):
                return phrase
            start = position + len(phrase)
    return ""


def _first_keyword(lowered: str, keywords: tuple[str, ...]) -> str:
    for keyword in keywords:
        if keyword in lowered:
            return keyword
    return ""


def match_category(text: str) -> tuple[str, str]:
    """类别判定（主题线索优先于正文流程描述）。

    优先级：拒信 → Offer → 主题回执 → 主题测评 → 主题面试 → 正文测评 → 正文面试 →
    正文回执。这样"欢迎投递…职位"正文即使列出"简历筛选--在线测评--面试"流程也按
    投递回执归类；"腾讯邀请你参加综合素质测评"按主题判 assessment，不会被正文里
    顺带提到的"进入面试"抢走。
    """
    lowered = (text or "").casefold()
    subject_line = lowered.split("\n", 1)[0]
    rejection = _first_keyword(lowered, REJECTION_KEYWORDS)
    if rejection:
        return MAIL_CATEGORY_REJECTION, rejection
    offer_keyword = match_offer(text)
    if offer_keyword:
        return MAIL_CATEGORY_OFFER, offer_keyword
    receipt_subject = _first_keyword(subject_line, RECEIPT_SUBJECT_PHRASES)
    if receipt_subject:
        return MAIL_CATEGORY_APPLICATION_RECEIPT, receipt_subject
    assessment_subject = _first_keyword(subject_line, ASSESSMENT_KEYWORDS)
    if assessment_subject:
        return MAIL_CATEGORY_ASSESSMENT, assessment_subject
    interview_subject = _first_keyword(subject_line, INTERVIEW_KEYWORDS)
    if interview_subject:
        return MAIL_CATEGORY_INTERVIEW, interview_subject
    assessment = _first_keyword(lowered, ASSESSMENT_KEYWORDS)
    if assessment:
        return MAIL_CATEGORY_ASSESSMENT, assessment
    interview = _first_keyword(lowered, INTERVIEW_KEYWORDS)
    if interview:
        return MAIL_CATEGORY_INTERVIEW, interview
    receipt = _first_keyword(lowered, APPLICATION_RECEIPT_KEYWORDS)
    if receipt:
        return MAIL_CATEGORY_APPLICATION_RECEIPT, receipt
    return MAIL_CATEGORY_OTHER, ""


def has_reply_context(subject: str, body: str, *, has_outbound: bool = False) -> bool:
    """真正的"回复"语境：主题回复前缀 / 引用块 / 会话里已有收发往来。"""
    if _REPLY_SUBJECT_RE.match(subject or ""):
        return True
    lowered = (body or "").casefold()
    if any(marker in lowered for marker in _QUOTE_MARKERS):
        return True
    return bool(has_outbound)


def is_oauth_or_security_notification(text: str) -> bool:
    lowered = (text or "").casefold()
    return any(phrase in lowered for phrase in _OAUTH_SECURITY_PHRASES)


def first_job_keyword(lowered_text: str) -> str:
    for keyword in JOB_KEYWORDS:
        if keyword in lowered_text:
            return keyword
    return ""


def first_sender_hint(senders: list[str]) -> str:
    for address in senders:
        local = address.split("@", 1)[0].casefold()
        for hint in SENDER_HINTS:
            if local == hint or local.startswith(hint) or local.endswith(hint):
                return local[:40]
    return ""


def suggested_status_for(category: str) -> str:
    return _SUGGESTED_STATUS.get(category, "")


__all__ = [
    "APPLICATION_RECEIPT_KEYWORDS",
    "ASSESSMENT_KEYWORDS",
    "CATEGORY_KEYWORDS",
    "CHINESE_JOB_KEYWORDS",
    "EXPLICIT_ENGLISH_JOB_PHRASES",
    "FREE_MAIL_DOMAINS",
    "INTERVIEW_KEYWORDS",
    "JOB_KEYWORDS",
    "OFFER_GENERIC_PHRASES",
    "OFFER_STRONG_PHRASES",
    "OFFER_SUBJECT_PHRASES",
    "RECEIPT_SUBJECT_PHRASES",
    "RECOGNITION_RULES_VERSION",
    "REJECTION_KEYWORDS",
    "SENDER_HINTS",
    "SERVICE_DOMAINS",
    "first_job_keyword",
    "first_sender_hint",
    "has_reply_context",
    "is_known_company_domain_candidate",
    "is_oauth_or_security_notification",
    "is_service_domain",
    "match_category",
    "match_offer",
    "sender_domain",
    "suggested_status_for",
    "text_bundle",
]
