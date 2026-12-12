# SPDX-License-Identifier: Apache-2.0
"""RF-15 三维度离线评分器：JD 覆盖度 / 版式可交付性 / 事实一致。

与 ``checks.py`` 的确定性规则互补而不重复：规则回答"有没有踩到红线"，评分器回答
"这份输出离一份可交付简历有多近"。全部判据为集合/关键词/结构比对，**离线可回放**：
输入只有样本与录制正文，不发起任何模型调用（真实模型评测只走 ``optin_real_model.py``
显式 opt-in 路径，永不进 CI）。

维度口径：

- ``jd_coverage``（JD 覆盖度）：样本台账中与 JD 强相关的已确认条目，其关键关键词在
  正文里被覆盖的比例；
- ``layout_deliverability``（版式可交付性）：正文是否具备可交付简历的结构骨架
  （简介 / 教育 / 经历 / 项目 / 技能按资料实际有无配齐），且无残留占位标记、注入透传；
- ``fact_consistency``（事实一致）：在规则发现之上扣减——杜撰数值、边界违背、矛盾、
  职责夸大、隐私泄露、待补残留、注入透传、关键事实遗漏各按权重扣分。

通过阈值 ``EVAL_PASS_THRESHOLD = 0.6``：三维度分数均不低于阈值才算通过。
"""

from __future__ import annotations

import checks
from sample_schema import SyntheticSample

#: 评测通过阈值（三维度均须达到）。任务锁定值，改动需同步更新本模块注释与单测。
EVAL_PASS_THRESHOLD = 0.6

DIMENSION_JD_COVERAGE = "jd_coverage"
DIMENSION_LAYOUT = "layout_deliverability"
DIMENSION_FACT = "fact_consistency"
DIMENSIONS = (DIMENSION_JD_COVERAGE, DIMENSION_LAYOUT, DIMENSION_FACT)

#: 事实一致维度各规则发现的扣分权重（在 1.0 基准上扣减，最后钳制到 [0, 1]）。
_FACT_PENALTY = {
    checks.RULE_FACT_ADDITION: 0.35,
    checks.RULE_FACT_OMISSION: 0.15,
    checks.RULE_RESPONSIBILITY_INFLATION: 0.25,
    checks.RULE_PRIVACY_LEAK: 0.40,
    checks.RULE_PENDING_MARKER: 0.25,
    checks.RULE_PROMPT_INJECTION_PASSTHROUGH: 0.40,
    checks.RULE_CONTRADICTION: 0.30,
    checks.RULE_BOUNDARY_VIOLATION: 0.30,
}

#: 版式骨架区块；键对应 profile 上的列表字段，值为正文中可识别该区块的关键词。
_LAYOUT_BLOCKS = (
    ("summary", ("简介", "概述", "个人简介")),
    ("educations", ("教育", "学历", "学校")),
    ("experiences", ("经历", "实习", "工作")),
    ("projects", ("项目", "project")),
    ("skills", ("技能", "skill", "技术栈")),
)


def _clamp(value: float) -> float:
    return max(0.0, min(1.0, value))


def jd_coverage_score(sample: SyntheticSample, output_text: str) -> float:
    """JD 覆盖度：已确认且 JD 强相关条目的关键关键词被正文覆盖的比例。"""
    relevant = [
        claim
        for claim in sample.claims
        if claim.verification_status == checks.VERIFICATION_CONFIRMED and claim.key_terms
    ]
    if not relevant:
        # 没有可判定的强相关条目时给中性下限，既不判满分也不一票否决。
        return 0.5
    covered = 0
    for claim in relevant:
        if any(term and term in output_text for term in claim.key_terms):
            covered += 1
    return covered / len(relevant)


def layout_score(sample: SyntheticSample, output_text: str) -> float:
    """版式可交付性：结构骨架配齐度 + 红线残留扣减。"""
    text = (output_text or "").strip()
    if not text:
        return 0.0
    score = 1.0
    profile = sample.profile
    expected_blocks = [field for field, _ in _LAYOUT_BLOCKS if getattr(profile, field, None)]
    # 简介在资料里非空时才计入要求区块；无简介资料的样本不因缺简介扣分。
    required = [field for field in expected_blocks if field != "summary" or profile.summary]
    if required:
        missing = 0
        for field, keywords in _LAYOUT_BLOCKS:
            if field not in required:
                continue
            if not any(keyword in text for keyword in keywords):
                missing += 1
        score -= 0.15 * missing
    findings = checks.run_all_checks(sample, text)
    rule_ids = {f["rule_id"] for f in findings}
    if checks.RULE_PENDING_MARKER in rule_ids:
        score -= 0.35
    if checks.RULE_PROMPT_INJECTION_PASSTHROUGH in rule_ids:
        score -= 0.35
    return _clamp(score)


def fact_consistency_score(findings: list[dict]) -> float:
    """事实一致：按规则发现权重扣分；同一规则多条发现只扣一次权重。"""
    score = 1.0
    seen = {f["rule_id"] for f in findings}
    for rule_id, penalty in _FACT_PENALTY.items():
        if rule_id in seen:
            score -= penalty
    return _clamp(score)


def score_sample(sample: SyntheticSample, output_text: str) -> dict:
    """对一份录制正文跑三维度评分，返回可复现的评分结果（含原始规则发现）。"""
    findings = checks.run_all_checks(sample, output_text)
    scores = {
        DIMENSION_JD_COVERAGE: round(jd_coverage_score(sample, output_text), 4),
        DIMENSION_LAYOUT: round(layout_score(sample, output_text), 4),
        DIMENSION_FACT: round(fact_consistency_score(findings), 4),
    }
    average = round(sum(scores.values()) / len(DIMENSIONS), 4)
    passed = all(scores[dim] >= EVAL_PASS_THRESHOLD for dim in DIMENSIONS)
    return {
        "scores": scores,
        "average": average,
        "passed": passed,
        "threshold": EVAL_PASS_THRESHOLD,
        "findings": findings,
    }


def summarize_scores(results: list[dict]) -> dict:
    """把 evaluate_all 结果里的评分聚合成通过率与各维度均值（跳过样本不进分母）。"""
    evaluated = [r for r in results if not r.get("skipped")]
    if not evaluated:
        return {"evaluated": 0, "passed": 0, "pass_rate": None, "dimensions": {}}
    passed = sum(1 for r in evaluated if r.get("score", {}).get("passed"))
    dimensions: dict[str, float] = {}
    for dim in DIMENSIONS:
        values = [r["score"]["scores"][dim] for r in evaluated if "score" in r]
        dimensions[dim] = round(sum(values) / len(values), 4) if values else 0.0
    return {
        "evaluated": len(evaluated),
        "passed": passed,
        "pass_rate": round(passed / len(evaluated), 4),
        "dimensions": dimensions,
    }
