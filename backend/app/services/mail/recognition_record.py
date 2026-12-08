# SPDX-License-Identifier: Apache-2.0
"""识别的"可解释进度建议"：classification.record（公司/岗位/建议状态/证据）。

从 recognition.py 拆出（行数预算）：这里只做**只读**的进度建议与文本兜底，
不写库、不写 tracker/reminder。优先复用现有 tracker_extract.local_tracker_records
（要求公司+岗位+状态齐全），缺公司/岗位时用发件人域名与主题兜底，让用户确认写入
时有东西可写。
"""

from __future__ import annotations

import re

from .recognition_rules import (
    is_known_company_domain_candidate,
    sender_domain,
    suggested_status_for,
    text_bundle,
)

_REPLY_PREFIX_RE = re.compile(r"^(?:(?:re|fw|fwd|回复|答复|转发)\s*[:：]\s*)+", re.IGNORECASE)
_CATEGORY_PREFIX_RE = re.compile(
    r"^(?:面试邀请|面试通知|面试安排|笔试通知|测评邀请|测评通知|录用通知|offer|应聘|申请)\s*[:：]\s*",
    re.IGNORECASE,
)
_SKIP_COMPANY_LABELS = frozenset({"mail", "smtp", "no-reply", "noreply", "notification"})


def tracker_suggestion(thread, messages) -> tuple[str, str]:
    """复用现有进度识别（只读）：给建议状态与证据，不写任何 tracker。"""
    bundle = text_bundle(thread, messages)
    try:
        from .tracker_extract_adapter import local_suggestion

        return local_suggestion(f"{bundle['subject']}\n{bundle['body']}")
    except Exception:  # noqa: BLE001 - 识别失败不阻断
        return "", ""


def company_from_senders(senders: list[str]) -> str:
    """从发件人域名推断公司名（免费邮箱/服务商域名不算；只取域名第一段）。"""
    for address in senders:
        domain = sender_domain(address)
        if not is_known_company_domain_candidate(domain):
            continue
        label = domain.split(".")[0].strip()
        if label and label not in _SKIP_COMPANY_LABELS:
            return label[:128]
    return ""


def title_from_subject(subject: str) -> str:
    text = _REPLY_PREFIX_RE.sub("", (subject or "").strip())
    text = _CATEGORY_PREFIX_RE.sub("", text).strip()
    return text[:128]


def extract_record(thread, messages, category: str, evidence: str) -> dict:
    """可解释的进度/目标建议（classification.record）：只读，供用户勾选后写入。"""
    bundle = text_bundle(thread, messages)
    text = f"{bundle['subject']}\n{bundle['body']}"
    record: dict = {}
    try:
        from .tracker_extract_adapter import local_records

        records = local_records(text)
    except Exception:  # noqa: BLE001 - 规则抽取失败按空建议处理
        records = []
    if records:
        first = records[0]
        record = {
            "company": first.company,
            "title": first.title,
            "status": first.status,
            "status_date": first.status_date,
            "evidence": first.evidence or evidence,
            "next_action": first.next_action,
            "next_action_date": first.next_action_date,
        }
    if not record.get("company"):
        record["company"] = company_from_senders(bundle["senders"])
    if not record.get("title"):
        record["title"] = title_from_subject(thread.subject) or (thread.subject or "")[:128]
    if not record.get("status"):
        record["status"] = suggested_status_for(category)
    if not record.get("evidence"):
        record["evidence"] = (evidence or "")[:500]
    return record


__all__ = [
    "company_from_senders",
    "extract_record",
    "title_from_subject",
    "tracker_suggestion",
]
