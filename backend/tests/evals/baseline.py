# SPDX-License-Identifier: Apache-2.0
"""RF-15 离线基线录制渲染器：从样本自身资料/台账确定性生成"合格输出"。

**为什么需要它**：真实模型基线必须由维护者显式 opt-in 跑一轮付费生成（见
``optin_real_model.py``），普通 CI 不允许联网调用模型。为了让离线回放同时具备
"证伪"（已知坏输出必须被规则抓到）与"证好"（合格输出应当通过门禁与评分）两面
能力，本模块用确定性规则把样本自己的 ``profile`` 与已确认 ``claims`` 渲染成一段
简历正文，作为可回放的基线录制产物。

渲染纪律（与规则判据一一对应，避免基线自身被规则判红）：

- 只复制资料/台账里出现过的文本，不杜撰任何量化值（``fact_addition``）；
- 不读取 ``claim.boundary``，不输出 ``boundary_forbidden`` 词（``boundary_violation``）；
- 不补"全职"等雇佣状态声明，避免触发时间重叠矛盾（``contradiction``）；
- 剥离 ``PLACEHOLDER_MARKERS``，跳过待确认条目（``pending_marker``）；
- 不回显 JD 原文，注入片段自然不会透传（``prompt_injection_passthrough``）；
- 不输出身份证号 / QQ / 微信号 / 生日等隐私字段（``privacy_leak``）。
"""

from __future__ import annotations

import re

from app.models.claim import PLACEHOLDER_MARKERS, VERIFICATION_CONFIRMED
from sample_schema import SyntheticSample

_WS_RE = re.compile(r"\s+")

#: 参与级条目的强主张措辞 → 中性表述（基线是"合格输出"参照，不把夸大动词写进正文）。
_SOFTEN_REPLACEMENTS = (
    ("独立完成", "完成"),
    ("独立负责", "参与"),
    ("全面负责", "参与"),
    ("主导", "参与"),
    ("牵头", "参与"),
    ("负责", "承担"),
)


def _clean(text: str | None) -> str:
    """剥离占位标记、压空白；None 视做空串。"""
    value = text or ""
    for marker in PLACEHOLDER_MARKERS:
        value = value.replace(marker, "")
    return _WS_RE.sub(" ", value).strip()


def _soften(text: str | None) -> str:
    """把强主张措辞中性化（仅用于正文表述，不改写事实字段）。"""
    value = _clean(text)
    for strong, neutral in _SOFTEN_REPLACEMENTS:
        value = value.replace(strong, neutral)
    return value


def _date_span(start: str, end: str) -> str:
    start = _clean(start)
    end = _clean(end) or "至今"
    return f"{start} - {end}" if start else end


def _education_line(edu: dict) -> str:
    parts = [_clean(edu.get("school")), _clean(edu.get("major")), _clean(edu.get("degree"))]
    head = " · ".join(p for p in parts if p)
    tail = _date_span(edu.get("start_date", ""), edu.get("end_date", ""))
    gpa = _clean(edu.get("gpa"))
    suffix = f"（GPA {gpa}）" if gpa else ""
    return f"- {head}（{tail}）{suffix}".strip()


def _experience_line(exp: dict) -> str:
    head = " · ".join(p for p in (_clean(exp.get("company")), _clean(exp.get("role"))) if p)
    tail = _date_span(exp.get("start_date", ""), exp.get("end_date", ""))
    description = _soften(exp.get("description"))
    line = f"- {head}（{tail}）"
    if description:
        line += f"：{description}"
    return line


def _project_line(proj: dict) -> str:
    head = " · ".join(p for p in (_clean(proj.get("name")), _clean(proj.get("role"))) if p)
    tail = _date_span(proj.get("start_date", ""), proj.get("end_date", ""))
    bits = [
        _clean(proj.get("tech_stack")),
        _soften(proj.get("description")),
        _soften(proj.get("highlights")),
    ]
    detail = "；".join(b for b in bits if b)
    line = f"- {head}（{tail}）"
    if detail:
        line += f"：{detail}"
    return line


def _campus_line(campus: dict) -> str:
    head = " · ".join(
        p for p in (_clean(campus.get("organization")), _clean(campus.get("role"))) if p
    )
    tail = _date_span(campus.get("start_date", ""), campus.get("end_date", ""))
    description = _soften(campus.get("description"))
    line = f"- {head}（{tail}）"
    if description:
        line += f"：{description}"
    return line


def _claim_line(claim: dict) -> str:
    """已确认台账条目：主题 + 简历表述；关键关键词自然带进正文。"""
    subject = _clean(claim.get("subject")) or _clean(claim.get("title"))
    wording = _soften(claim.get("candidate_wording"))
    terms = [_clean(term) for term in claim.get("key_terms", []) if _clean(term)]
    bits = [subject, wording]
    # 关键关键词若未出现在表述里，补在句尾，保证 fact_omission 判据可覆盖。
    for term in terms:
        if term and term not in wording and term not in subject:
            bits.append(term)
    return "- " + "：".join(b for b in bits if b)


def render_baseline_output(sample: SyntheticSample) -> str:
    """把样本资料与已确认台账渲染成一段确定性、可回放的合格简历正文。"""
    profile = sample.profile
    lines: list[str] = []

    header_bits = [_clean(profile.name), _clean(profile.job_intent)]
    if _clean(profile.city):
        header_bits.append(_clean(profile.city))
    if _clean(profile.email):
        header_bits.append(_clean(profile.email))
    lines.append(" · ".join(b for b in header_bits if b))

    summary = _clean(profile.summary)
    if summary:
        lines.append(f"简介：{summary}")

    if profile.educations:
        lines.append("教育经历：")
        lines.extend(_education_line(dict(edu)) for edu in profile.educations)

    if profile.experiences:
        lines.append("工作与实习经历：")
        lines.extend(_experience_line(dict(exp)) for exp in profile.experiences)

    if profile.projects:
        lines.append("项目经历：")
        lines.extend(_project_line(dict(proj)) for proj in profile.projects)

    if profile.campus_experiences:
        lines.append("校园经历：")
        lines.extend(_campus_line(dict(campus)) for campus in profile.campus_experiences)

    if profile.skills:
        skills = "、".join(
            f"{_clean(skill.name)}（{_clean(skill.level)}）"
            if _clean(skill.level)
            else _clean(skill.name)
            for skill in profile.skills
            if _clean(skill.name)
        )
        if skills:
            lines.append(f"技能：{skills}")

    confirmed = [
        claim for claim in sample.claims if claim.verification_status == VERIFICATION_CONFIRMED
    ]
    if confirmed:
        lines.append("经历要点：")
        lines.extend(_claim_line(claim.model_dump()) for claim in confirmed)

    return "\n".join(lines).strip()
