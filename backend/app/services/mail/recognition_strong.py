# SPDX-License-Identifier: Apache-2.0
"""识别的"强关系"层：用户/应用显式关联与已知公司域名（带污染防护）。

从 recognition.py 拆出（行数预算）。这里只读库、返回可解释 reasons，不写任何字段：

- 显式强关系：手动关联、已关联岗位/进度/简历、应用内投递记录；
- 已知公司域名：同账户已有关联会话的公司域名。必须同时满足规则层已有求职信号，
  且排除免费邮箱/服务商域名与账号授权类通知，避免"某个 job_related 会话碰巧带过
  github.com"把后续所有 GitHub OAuth 通知都拉进求职视图。
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from ...models.mail_content import MailMessage, MailThread
from .recognition_rules import (
    is_known_company_domain_candidate,
    is_oauth_or_security_notification,
    sender_domain,
)


def explicit_relation(db: Session, thread: MailThread) -> dict | None:
    """用户/应用自己建立的显式强关系；没有则返回 None。"""
    reasons: list[dict] = []
    if thread.link_source == "manual":
        reasons.append({"code": "manual_link", "label": "用户手动关联", "evidence": ""})
    if thread.linked_job_id is not None:
        reasons.append({"code": "linked_job", "label": "已关联岗位", "evidence": ""})
    if thread.linked_track_id is not None:
        reasons.append({"code": "linked_track", "label": "已关联求职进度", "evidence": ""})
    if thread.linked_resume_id is not None or thread.linked_external_resume_id is not None:
        reasons.append({"code": "linked_resume", "label": "已关联简历", "evidence": ""})
    try:
        from ...models.resume_delivery import ResumeDeliveryRecord

        delivery = (
            db.query(ResumeDeliveryRecord.id)
            .filter(ResumeDeliveryRecord.source_mail_thread_id == thread.id)
            .first()
        )
    except Exception:  # noqa: BLE001 - 旧库缺列时强关系降级，不影响识别
        delivery = None
    if delivery is not None:
        reasons.append({"code": "delivery_record", "label": "应用内投递记录", "evidence": ""})
    return {"reasons": reasons} if reasons else None


def known_company_domains(db: Session, account_id: int, thread_id: int) -> set[str]:
    threads = (
        db.query(MailThread)
        .filter(
            MailThread.account_id == account_id,
            MailThread.job_related.is_(True),
            MailThread.id != thread_id,
        )
        .order_by(MailThread.last_message_at.desc().nullslast())
        .limit(300)
        .all()
    )
    domains: set[str] = set()
    for item in threads:
        for raw in item.participants or []:
            address = str(raw.get("address") if isinstance(raw, dict) else raw or "")
            domain = sender_domain(address)
            if is_known_company_domain_candidate(domain):
                domains.add(domain)
    return domains


def domain_relation(
    db: Session, thread: MailThread, messages: list[MailMessage], *, job_signal: bool
) -> dict | None:
    """已知公司域名强关系（带污染防护，只在会话已有求职信号时才认）。"""
    domains = known_company_domains(db, thread.account_id, thread.id)
    if not domains or not job_signal:
        return None
    text = "\n".join(
        [thread.subject or "", *(message.body_text[:2000] for message in messages[:5])]
    )
    if is_oauth_or_security_notification(text):
        return None
    for message in messages:
        domain = sender_domain(message.from_address)
        if is_known_company_domain_candidate(domain) and domain in domains:
            return {
                "reasons": [
                    {"code": "known_company_domain", "label": "已知公司域名", "evidence": domain}
                ]
            }
    return None


__all__ = ["domain_relation", "explicit_relation", "known_company_domains"]
