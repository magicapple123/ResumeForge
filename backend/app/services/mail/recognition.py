# SPDX-License-Identifier: Apache-2.0
"""求职邮件识别：分层、可解释、可纠错（契约第 3 节）。

层次（越靠前越强，命中即不再往下猜）：

1. **强关系**：用户手动关联（`link_source=manual`）、已关联岗位/进度/简历、
   应用内投递记录（`resume_delivery_record.source_mail_thread_id`）、已知公司域名；
2. **规则**：公司/岗位/招聘意图/回执/面试/测评/Offer/拒信关键词 + 发件人线索；
3. **AI（可选）**：只对规则**不确定**的候选、且设置 `ai_classify_enabled=True` 时，
   由调用方注入的 `ai_classifier(text_bundle) -> dict|None` 判断；本模块不 import
   `services/mail_ai`（避免循环依赖），也不直接发网络请求。

本模块**只写** `mail_thread` 的识别/求职视图字段与 `mail_message.job_related`：
绝不写 tracker / reminder / 投递账本。手动纠错（`job_view` / `link_source`）优先，
后续自动判断不得覆盖。
"""

from __future__ import annotations

import logging

from sqlalchemy.orm import Session

from ...models.mail_content import (
    MAIL_CATEGORIES,
    MAIL_CATEGORY_HR_REPLY,
    MAIL_CATEGORY_OTHER,
    MAIL_JOB_VIEW_AUTO,
    MAIL_SOURCE_AI,
    MAIL_SOURCE_MANUAL,
    MAIL_SOURCE_NONE,
    MAIL_SOURCE_RULE,
    MAIL_SOURCE_STRONG,
    MailMessage,
    MailThread,
)
from ...models.profile import utcnow
from .common import dataset_key
from .recognition_record import extract_record, tracker_suggestion
from .recognition_rules import (
    FREE_MAIL_DOMAINS,
    RECOGNITION_RULES_VERSION,
    first_job_keyword,
    first_sender_hint,
    has_reply_context,
    is_oauth_or_security_notification,
    match_category,
    suggested_status_for,
    text_bundle,
)
from .recognition_strong import domain_relation, explicit_relation

logger = logging.getLogger(__name__)


def _messages(db: Session, thread: MailThread) -> list[MailMessage]:
    return (
        db.query(MailMessage)
        .filter(MailMessage.thread_id == thread.id)
        .order_by(MailMessage.received_at.asc(), MailMessage.id.asc())
        .all()
    )


def _manual_result(thread: MailThread, rule: dict) -> dict:
    """手动会话的识别结果。

    用户手动纠正的是**求职视图 / 岗位关联**（job_view、link_source、linked_*），这些
    字段绝不被自动判断覆盖；但"分类"没有手动入口，仍按最新规则重算，否则用户会一直
    看到旧规则留下的错误分类标签（例如把视频面试邀约标成拒信）。
    """
    reasons = [
        {
            "code": "manual_override",
            "label": "用户已手动设置求职视图/关联，自动识别不覆盖这些字段",
            "evidence": "",
        },
        *list(rule.get("reasons") or []),
    ]
    return {
        "category": rule["category"],
        "source": MAIL_SOURCE_MANUAL,
        "job_related": bool(thread.job_related),
        "reasons": reasons[:20],
        "evidence": str(rule.get("evidence") or ""),
        "suggested_status": suggested_status_for(rule["category"]) or thread.suggested_status or "",
        "track_id": thread.linked_track_id,
        "ai_used": False,
    }


def _is_manual(thread: MailThread) -> bool:
    return thread.link_source == MAIL_SOURCE_MANUAL or thread.job_view != MAIL_JOB_VIEW_AUTO


def _rule_result(thread: MailThread, messages: list[MailMessage]) -> dict:
    bundle = text_bundle(thread, messages)
    text = f"{bundle['subject']}\n{bundle['body']}"
    lowered = text.casefold()
    category, keyword = match_category(text)
    sender_hit = first_sender_hint(bundle["senders"])
    matched_job_keyword = first_job_keyword(lowered)
    # HR 回复不是关键词类别：必须是真的回复语境（主题 Re:/答复:、引用块或已有收发往来），
    # 且会话本身有求职信号；否则「请回复」「HR 部门」都会把普通通知判成 hr_reply。
    if (
        category == MAIL_CATEGORY_OTHER
        and has_reply_context(
            bundle["subject"], bundle["body"], has_outbound=bool(thread.has_outbound)
        )
        and (sender_hit or matched_job_keyword or thread.has_outbound)
    ):
        category = MAIL_CATEGORY_HR_REPLY
        keyword = bundle["subject"][:40] or "conversation"
    oauth_notice = is_oauth_or_security_notification(text)
    reasons: list[dict] = []
    if category != MAIL_CATEGORY_OTHER:
        reasons.append(
            {
                "code": f"keyword_{category}",
                "label": "主题/正文命中明确语义",
                "evidence": keyword[:80],
            }
        )
    has_resume_attachment = any(
        message.has_attachment and "简历" in (message.subject or "") for message in messages
    )
    job_related = bool(
        category != MAIL_CATEGORY_OTHER
        or matched_job_keyword
        or sender_hit
        or has_resume_attachment
    )
    if oauth_notice and category == MAIL_CATEGORY_OTHER:
        # 账号/授权类通知：即使有英文宽泛词命中也绝不进求职视图。
        job_related = False
        if matched_job_keyword:
            matched_job_keyword = ""
    if matched_job_keyword:
        reasons.append(
            {
                "code": "job_keyword",
                "label": "出现明确求职相关词",
                "evidence": matched_job_keyword[:80],
            }
        )
    if sender_hit:
        reasons.append({"code": "sender_hint", "label": "发件人像招聘方", "evidence": sender_hit})
    if not reasons:
        reasons.append({"code": "no_rule_match", "label": "未命中规则，识别不确定", "evidence": ""})
    return {
        "category": category,
        "source": MAIL_SOURCE_RULE if job_related else MAIL_SOURCE_NONE,
        "job_related": job_related,
        "reasons": reasons,
        "evidence": keyword or matched_job_keyword or "",
        "sender_hit": bool(sender_hit),
    }


def _ai_judge(db: Session, thread: MailThread, bundle: dict, ai_classifier) -> dict | None:
    if ai_classifier is None:
        return None
    try:
        from .settings import get_ai_classify_enabled

        if not get_ai_classify_enabled(db):
            return None
    except Exception:  # noqa: BLE001 - 设置读取失败按关闭处理
        return None
    try:
        payload = ai_classifier(
            {
                "subject": bundle["subject"],
                "senders": bundle["senders"],
                "body_excerpt": bundle["body"][:2000],
            }
        )
    except Exception:  # noqa: BLE001 - AI 回调失败降级为规则结果
        logger.info("邮件 AI 分类回调失败 thread_id=%s", thread.id)
        return None
    if not isinstance(payload, dict):
        return None
    category = str(payload.get("category") or MAIL_CATEGORY_OTHER)
    if category not in MAIL_CATEGORIES:
        category = MAIL_CATEGORY_OTHER
    job_related = payload.get("job_related")
    return {
        "category": category,
        "job_related": bool(job_related)
        if job_related is not None
        else category != MAIL_CATEGORY_OTHER,
    }


def recognize_thread(
    db: Session,
    thread: MailThread,
    *,
    ai_classifier=None,
    ignore_manual: bool = False,
) -> dict:
    """识别一个会话，返回可解释结果（**不写库**；写库走 apply_recognition）。

    顺序：显式强关系 → 规则 → 已知公司域名（需已有求职信号，防域名污染）→
    仅"规则不确定"时才请求注入的 AI 回调。类别始终按规则/ AI 得出，
    强关系只影响 job_related 与可解释来源，绝不把"OAuth application"这类
    服务商通知直接放进求职视图。

    ``ignore_manual=True`` 时跳过"手动优先"短路（用于「交回自动判断」reset）：
    不改变 ``linked_job_id`` / ``linked_track_id`` / ``link_source`` 等关联字段，
    只是不让手动结论把规则/AI 的新判断挡在门外。默认 ``False``，其它调用点
    行为不变。
    """
    messages = _messages(db, thread)
    rule = _rule_result(thread, messages)
    if not ignore_manual and _is_manual(thread):
        return _manual_result(thread, rule)
    strong = explicit_relation(db, thread)
    if strong is None:
        domain_hit = domain_relation(
            db, thread, messages, job_signal=bool(rule["job_related"] or rule.get("sender_hit"))
        )
        if domain_hit is not None:
            strong = domain_hit
    reasons = list(strong["reasons"] if strong else [])
    reasons.extend(rule["reasons"])
    category = rule["category"]
    category_source = rule["source"]
    source = MAIL_SOURCE_STRONG if strong is not None else category_source
    job_related = strong is not None or rule["job_related"]
    evidence = rule["evidence"]
    ai_used = False
    bundle = text_bundle(thread, messages)
    text = f"{bundle['subject']}\n{bundle['body']}"
    if (
        strong is None
        and category == MAIL_CATEGORY_OTHER
        and not job_related
        and not is_oauth_or_security_notification(text)
    ):
        decided = _ai_judge(db, thread, bundle, ai_classifier)
        if decided is not None:
            category = decided["category"]
            job_related = decided["job_related"]
            source = MAIL_SOURCE_AI
            ai_used = True
            reasons.append(
                {
                    "code": "ai_classified",
                    "label": "规则不确定，由模型判断（用户已允许）",
                    "evidence": "",
                }
            )
    suggested_status = suggested_status_for(category)
    if not suggested_status:
        extracted, extracted_evidence = tracker_suggestion(thread, messages)
        suggested_status = extracted
        evidence = evidence or extracted_evidence
    record = extract_record(thread, messages, category, evidence)
    if not suggested_status:
        suggested_status = str(record.get("status") or "")
    return {
        "category": category,
        "source": source,
        "job_related": bool(job_related),
        "reasons": reasons,
        "evidence": evidence,
        "suggested_status": suggested_status,
        "record": record,
        "track_id": thread.linked_track_id,
        "ai_used": ai_used,
    }


def apply_recognition(db: Session, thread: MailThread, result: dict) -> bool:
    """把识别结果写进会话/邮件（尊重手动纠错），返回是否有字段变化。"""
    manual = _is_manual(thread)
    category = str(result.get("category") or MAIL_CATEGORY_OTHER)
    if category not in MAIL_CATEGORIES:
        category = MAIL_CATEGORY_OTHER
    changed = thread.category != category
    thread.category = category
    classification = {
        "category": category,
        "source": str(result.get("source") or MAIL_SOURCE_NONE),
        "reasons": list(result.get("reasons") or [])[:20],
        "evidence": str(result.get("evidence") or "")[:500],
        "ai_used": bool(result.get("ai_used")),
    }
    record = result.get("record")
    if isinstance(record, dict) and record:
        classification["record"] = record
    if thread.classification != classification:
        thread.classification = classification
        changed = True
    suggested_status = str(result.get("suggested_status") or "")
    if suggested_status and thread.suggested_status != suggested_status:
        thread.suggested_status = suggested_status[:32]
        thread.suggested_at = utcnow()
        changed = True
    track_id = result.get("track_id")
    if track_id is not None and thread.suggested_track_id != int(track_id):
        thread.suggested_track_id = int(track_id)
        changed = True
    if not manual:
        job_related = bool(result.get("job_related"))
        source = str(result.get("source") or MAIL_SOURCE_NONE)
        if thread.job_related != job_related:
            thread.job_related = job_related
            changed = True
        if thread.job_related_source != source:
            thread.job_related_source = source
            changed = True
        if thread.job_view != MAIL_JOB_VIEW_AUTO:
            thread.job_view = MAIL_JOB_VIEW_AUTO
    if changed:
        for message in _messages(db, thread):
            message.job_related = bool(thread.job_related)
    return changed


def refresh_thread_recognition(db: Session, thread: MailThread, *, ai_classifier=None) -> dict:
    """识别 + 落库（同步/手动重识别共用入口）。"""
    result = recognize_thread(db, thread, ai_classifier=ai_classifier)
    apply_recognition(db, thread, result)
    return result


def reclassify_threads(db: Session, *, limit: int = 200, ai_classifier=None) -> int:
    """重扫最近的一批会话（设置页/升级后回填用）；返回实际变更数。"""
    threads = (
        db.query(MailThread)
        .filter(MailThread.dataset_key == dataset_key())
        .order_by(MailThread.last_message_at.desc().nullslast(), MailThread.id.desc())
        .limit(max(1, int(limit)))
        .all()
    )
    changed = 0
    for thread in threads:
        if refresh_thread_recognition(db, thread, ai_classifier=ai_classifier):
            changed += 1
    db.commit()
    return changed


def refresh_envelope_recognition(db: Session, folder_ids: list[int]) -> int:
    """同步完成后重算本轮涉及会话的识别（只写识别字段，不写 tracker/提醒）。"""
    from ...models.mail_content import MailMessage, MailThread

    if not folder_ids:
        return 0
    rows = (
        db.query(MailMessage.thread_id)
        .filter(
            MailMessage.folder_id.in_(folder_ids),
            MailMessage.thread_id.isnot(None),
        )
        .distinct()
        .all()
    )
    changed = 0
    for row in rows:
        thread_id = row[0]
        if thread_id is None:
            continue
        thread = db.get(MailThread, int(thread_id))
        if thread is None:
            continue
        try:
            if refresh_thread_recognition(db, thread):
                changed += 1
        except Exception:  # noqa: BLE001 - 识别失败不影响同步成功
            logger.warning("邮件识别失败 thread_id=%s", thread_id, exc_info=True)
    db.flush()
    return changed


def migrate_recognition_rules(db: Session, *, force: bool = False, ai_classifier=None) -> dict:
    """按规则版本号对已有数据补一次重识别（启动时调用一次即可）。

    - 只重跑 link_source 非 manual 且 job_view=auto 的会话；manual / 手动移出/加入
      的会话绝不被覆盖；
    - 版本未变化且未 force 时直接返回（零写入）；
    - 版本号存 AppSetting key mail_recognition_rules_version。
    """
    from .settings import get_recognition_rules_version, save_recognition_rules_version

    previous = get_recognition_rules_version(db)
    if not force and previous == RECOGNITION_RULES_VERSION:
        return {
            "version": RECOGNITION_RULES_VERSION,
            "previous_version": previous,
            "scanned": 0,
            "changed": 0,
            "skipped": "up_to_date",
        }
    # 扫描全部会话：自动会话完整重算；手动会话在 apply_recognition 里只刷新
    # 分类/classification/suggested（job_view / link_source / linked_* 保持用户原值），
    # 否则旧规则留下的错误分类标签会一直显示在用户手动加入求职视图的邮件上。
    threads = db.query(MailThread).order_by(MailThread.id.asc()).all()
    changed = 0
    for thread in threads:
        try:
            if refresh_thread_recognition(db, thread, ai_classifier=ai_classifier):
                changed += 1
        except Exception:  # noqa: BLE001 - 单条识别失败不阻断整轮迁移
            logger.warning("邮件识别迁移失败 thread_id=%s", thread.id, exc_info=True)
    save_recognition_rules_version(db, RECOGNITION_RULES_VERSION)
    db.commit()
    return {
        "version": RECOGNITION_RULES_VERSION,
        "previous_version": previous,
        "scanned": len(threads),
        "changed": changed,
        "skipped": "",
    }


__all__ = [
    "FREE_MAIL_DOMAINS",
    "apply_recognition",
    "reclassify_threads",
    "RECOGNITION_RULES_VERSION",
    "migrate_recognition_rules",
    "recognize_thread",
    "refresh_envelope_recognition",
    "refresh_thread_recognition",
]
