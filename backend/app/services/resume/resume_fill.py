# SPDX-License-Identifier: Apache-2.0
"""「智能排版」的排满计划：按所选篇幅上限，双向生成逐档候选版式。

与 ``resume_fit.build_fit_ladder``（旧「自动一页」的收紧阶梯）的关系：

* **收紧常规档**沿用它的顺序（页边距 → 区块间距 → 行高 → 字号）与地板
  （12mm / 0.8 / 1.4 / ``font_adjust_floor``），只是额外带上 ``direction`` /
  ``tier`` / ``changes`` 并保证 ``config`` 是四个旋钮的**完整覆盖**；
* **收紧极限档**只在常规档全部试完仍放不下、且调用方显式传 ``extreme=True`` 时
  返回：地板放宽到字段自身的下限附近，但字号仍以 5px 为硬底线（不再更低）；
* **放大档**反向操作：先加呼吸空间、再放大字高与字号、最后动页边距，有明确上限
  （gap ≤ 2.0、line ≤ 2.0、字号 ≤ min(2.40, 18px/base)、padding ≤ 20mm），不做极限放大。

不变式（与 ``resume_fit`` 同一套约定）：

* 只摘/写 ``_LADDER_STRIPPED_KEYS``（四个旋钮 + 四条分边支路），``photo_scale``、
  配色、字体、模板等非版式键原样保留；
* 探针 CSS 由后端 ``format_css`` + 字号探针生成（与导出同一份），前端不自己拼样式；
* 本模块**不判断页数**：候选是否够放由客户端在真实预览里用 ``measureWithProbe`` 量。
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Literal, TypedDict

from .resume_absolute_sizes import normalize_format_for_template
from .resume_fit import (
    _LADDER_STRIPPED_KEYS,
    _effective_layout,
    _font_scale_probe_css,
    build_fit_ladder,
)
from .resume_layout import (
    FILL_DENSE,
    FILL_SPARSE,
    LAST_PAGE_MIN_FILL,
    _round,
)
from .resume_templates import font_scale_spec, format_css

# 四个可动的版式旋钮（顺序即收紧时“越靠前越不影响可读性”的顺序）。
KnobKey = Literal["page_padding", "section_gap", "line_height", "font_scale_adjust"]
FillDirection = Literal["tighten", "expand"]
FillTier = Literal["regular", "extreme"]

KNOBS: tuple[KnobKey, ...] = ("page_padding", "section_gap", "line_height", "font_scale_adjust")


class FillChange(TypedDict):
    """一档相对点击前基线的旋钮增量：``key`` 是旋钮名，不是数值。"""

    key: KnobKey
    before: float
    after: float


# 极限档地板：字段自身的下限附近；字号另按 5px 硬底线换算（见
# ``extreme_font_adjust_floor``）。
EXTREME_MIN_ADJUST = 0.35
EXTREME_MIN_FONT_PX = 5.0
EXTREME_PADDING_FLOOR = 0.0
EXTREME_SECTION_GAP_FLOOR = 0.3
EXTREME_LINE_HEIGHT_FLOOR = 0.90
# 极限档用粗档步长：档数少、耗时可控（每档提交一次探针测量）。
_EXTREME_PADDING_STEP_MM = 3.0
_EXTREME_SECTION_GAP_STEP = 0.5
_EXTREME_LINE_HEIGHT_STEP = 0.2
_EXTREME_FONT_STEP = 0.06

# 放大档上限：不做极限放大——到上限仍铺不满就如实说“内容较少”。
EXPAND_MAX_SECTION_GAP = 2.0
EXPAND_MAX_LINE_HEIGHT = 2.0
EXPAND_MAX_FONT_PX = 18.0
EXPAND_MAX_PADDING_MM = 20.0
_EXPAND_SECTION_GAP_STEP = 0.2
_EXPAND_LINE_HEIGHT_STEP = 0.2
_EXPAND_FONT_STEP = 0.06
_EXPAND_PADDING_STEP_MM = 2.0

DIRECTION_TIGHTEN: FillDirection = "tighten"
DIRECTION_EXPAND: FillDirection = "expand"
TIER_REGULAR: FillTier = "regular"
TIER_EXTREME: FillTier = "extreme"


@dataclass
class FillCandidate:
    """一档候选：客户端把 ``css`` 注入预览量一次，选中就把它 ``config`` 合并回草稿。"""

    key: str
    label: str
    direction: FillDirection
    tier: FillTier
    config: dict[str, Any]
    css: str
    changes: list[FillChange] = field(default_factory=list)


@dataclass
class FillPlan:
    candidates: list[FillCandidate]
    thresholds: dict[str, float]
    extreme_available: bool
    extreme_effect: dict[str, float] | None
    exhausted: bool


def extreme_font_adjust_floor(font_scale: str) -> float:
    """极限档字号下限：不低于 5px，也不低于字段下限 0.35；小/标准/大档换算各不相同。"""
    base_px = float(font_scale_spec(font_scale)["base_px"])
    by_pixels = EXTREME_MIN_FONT_PX / base_px if base_px > 0 else 1.0
    return _round(max(EXTREME_MIN_ADJUST, min(1.0, by_pixels)), 3)


def expand_font_adjust_cap(font_scale: str) -> float:
    """放大档字号上限：约 ≤18px，且不超过字段上限 2.40。"""
    base_px = float(font_scale_spec(font_scale)["base_px"])
    by_pixels = EXPAND_MAX_FONT_PX / base_px if base_px > 0 else 1.0
    return _round(min(2.40, max(1.0, by_pixels)), 3)


def _walk(current: float, floor: float, step: float) -> list[float]:
    """往紧收：返回逐档目标（最后一档恰好落在 floor 或 floor 之上不足一步）。"""
    targets: list[float] = []
    value = float(current)
    while value > floor + 1e-9:
        value = _round(max(floor, value - step), 3)
        targets.append(value)
    return targets


def _walk_up(current: float, cap: float, step: float) -> list[float]:
    """往松放：超过上限就返回空（绝不越界）。"""
    targets: list[float] = []
    value = float(current)
    while value < cap - 1e-9:
        value = _round(min(cap, value + step), 3)
        targets.append(value)
    return targets


def _changes(baseline: dict[str, float], values: dict[str, float]) -> list[FillChange]:
    """相对“点击前这一版”的增量摘要（给界面与 AI 挑选用，不含正文）。"""
    changes: list[FillChange] = []
    for key in KNOBS:
        if abs(baseline[key] - values[key]) > 1e-9:
            change: FillChange = {
                "key": key,
                "before": _round(baseline[key], 3),
                "after": _round(values[key], 3),
            }
            changes.append(change)
    return changes


def _candidate(
    *,
    key: str,
    label: str,
    direction: FillDirection,
    tier: FillTier,
    base: dict[str, Any],
    values: dict[str, float],
    baseline: dict[str, float],
    template: str,
    font_scale: str,
) -> FillCandidate:
    """用“当前完整四旋钮值”拼出候选：config 完整、css 由后端同源生成。"""
    config = {**base, **{k: _round(values[k], 3) for k in KNOBS}}
    css = format_css(normalize_format_for_template(config, template))
    if abs(values["font_scale_adjust"] - baseline["font_scale_adjust"]) > 1e-9:
        probe = _font_scale_probe_css(font_scale, values["font_scale_adjust"])
        css = f"{css}\n{probe}" if css else probe
    return FillCandidate(
        key=key,
        label=label,
        direction=direction,
        tier=tier,
        config=config,
        css=css,
        changes=_changes(baseline, values),
    )


def _base_config(format_config: dict | None) -> dict[str, Any]:
    return {
        key: value
        for key, value in (format_config or {}).items()
        if key not in _LADDER_STRIPPED_KEYS
    }


def _extreme_candidates(
    *,
    base: dict[str, Any],
    start: dict[str, float],
    baseline: dict[str, float],
    template: str,
    font_scale: str,
) -> list[FillCandidate]:
    """从常规档最后一档（或当前值）继续收到极限地板，粗档步长。"""
    values = dict(start)
    floors = {
        "page_padding": EXTREME_PADDING_FLOOR,
        "section_gap": EXTREME_SECTION_GAP_FLOOR,
        "line_height": EXTREME_LINE_HEIGHT_FLOOR,
        "font_scale_adjust": extreme_font_adjust_floor(font_scale),
    }
    steps = {
        "page_padding": _EXTREME_PADDING_STEP_MM,
        "section_gap": _EXTREME_SECTION_GAP_STEP,
        "line_height": _EXTREME_LINE_HEIGHT_STEP,
        "font_scale_adjust": _EXTREME_FONT_STEP,
    }
    labels = {
        "page_padding": "极限：页边距收到 {v:g}mm",
        "section_gap": "极限：区块间距收到 {v:g}",
        "line_height": "极限：行高收到 {v:g}",
        "font_scale_adjust": "极限：字号收到 {v:g} 倍",
    }
    out: list[FillCandidate] = []
    for knob in KNOBS:
        for target in _walk(values[knob], floors[knob], steps[knob]):
            values = {**values, knob: target}
            out.append(
                _candidate(
                    key=f"extreme-{knob}-{target:g}",
                    label=labels[knob].format(v=target),
                    direction=DIRECTION_TIGHTEN,
                    tier=TIER_EXTREME,
                    base=base,
                    values=values,
                    baseline=baseline,
                    template=template,
                    font_scale=font_scale,
                )
            )
    return out


def _expand_candidates(
    *,
    base: dict[str, Any],
    current: dict[str, float],
    template: str,
    font_scale: str,
) -> list[FillCandidate]:
    """内容少时的放大阶梯：先呼吸空间、再字高/字号、最后页边距；有上限、不越界。"""
    values = dict(current)
    caps = {
        "section_gap": EXPAND_MAX_SECTION_GAP,
        "line_height": EXPAND_MAX_LINE_HEIGHT,
        "font_scale_adjust": expand_font_adjust_cap(font_scale),
        "page_padding": EXPAND_MAX_PADDING_MM,
    }
    steps = {
        "section_gap": _EXPAND_SECTION_GAP_STEP,
        "line_height": _EXPAND_LINE_HEIGHT_STEP,
        "font_scale_adjust": _EXPAND_FONT_STEP,
        "page_padding": _EXPAND_PADDING_STEP_MM,
    }
    labels = {
        "section_gap": "区块间距放大到 {v:g}",
        "line_height": "行高放大到 {v:g}",
        "font_scale_adjust": "字号放大到 {v:g} 倍",
        "page_padding": "页边距放宽到 {v:g}mm",
    }
    out: list[FillCandidate] = []
    for knob in ("section_gap", "line_height", "font_scale_adjust", "page_padding"):
        for target in _walk_up(values[knob], caps[knob], steps[knob]):
            values = {**values, knob: target}
            out.append(
                _candidate(
                    key=f"expand-{knob}-{target:g}",
                    label=labels[knob].format(v=target),
                    direction=DIRECTION_EXPAND,
                    tier=TIER_REGULAR,
                    base=base,
                    values=values,
                    baseline=current,
                    template=template,
                    font_scale=font_scale,
                )
            )
    return out


def build_fill_plan(
    template: str,
    font_scale: str,
    format_config: dict | None,
    *,
    extreme: bool = False,
) -> FillPlan:
    """生成「智能排版」的候选清单（纯计算：不读库、不调模型、不判断页数）。

    ``extreme=False`` 时返回常规收紧档 + 放大档，并在 ``extreme_effect`` 里给出
    如果继续极限收紧的数值摘要（供界面在事前确认里写明后果）；``extreme=True``
    时把极限收紧档也放进 ``candidates``（位于常规收紧档之后、放大档之前）。
    """
    current = _effective_layout(template, format_config)
    base = _base_config(format_config)
    baseline = {k: _round(current[k], 3) for k in KNOBS}

    # —— 常规收紧：沿用 build_fit_ladder 的顺序、地板与标签，补上完整覆盖 + 增量摘要 ——
    regular: list[FillCandidate] = []
    values = dict(baseline)
    for index, rung in enumerate(build_fit_ladder(template, font_scale, format_config), start=1):
        for knob in KNOBS:
            if knob in rung.config:
                values[knob] = _round(float(rung.config[knob]), 3)
        regular.append(
            _candidate(
                key=f"regular-{index}-{rung.key}",
                label=rung.label,
                direction=DIRECTION_TIGHTEN,
                tier=TIER_REGULAR,
                base=base,
                values=values,
                baseline=baseline,
                template=template,
                font_scale=font_scale,
            )
        )

    # —— 极限收紧：从常规最后一档的数值继续往下，地板按极限档规则 ——
    extreme_list = _extreme_candidates(
        base=base,
        start=values,
        baseline=baseline,
        template=template,
        font_scale=font_scale,
    )
    effect_values = dict(values)
    if extreme_list:
        effect_values = {k: extreme_list[-1].config[k] for k in KNOBS}
    base_px = float(font_scale_spec(font_scale)["base_px"])
    extreme_effect = {
        "font_px": round(base_px * float(effect_values["font_scale_adjust"]), 2),
        "line_height": _round(effect_values["line_height"], 3),
        "page_padding": _round(effect_values["page_padding"], 3),
        "section_gap": _round(effect_values["section_gap"], 3),
    }

    expand = _expand_candidates(
        base=base,
        current=baseline,
        template=template,
        font_scale=font_scale,
    )

    candidates = list(regular)
    if extreme:
        candidates.extend(extreme_list)
    candidates.extend(expand)

    return FillPlan(
        candidates=candidates,
        thresholds={
            "sparse": FILL_SPARSE,
            "dense": FILL_DENSE,
            "min_acceptable": LAST_PAGE_MIN_FILL,
        },
        extreme_available=bool(extreme_list),
        extreme_effect=extreme_effect if extreme_list else None,
        # 收紧方向已无档可试：常规档为空（已在常规地板），且要么没要极限档、要么极限档也空。
        exhausted=(not regular) and (not extreme or not extreme_list),
    )


# ===== 可选 AI 挑选（只选 key，不改版式）=====

# 只喂数值摘要与说明，不喂简历正文、个人信息或 CSS。
PICK_ALLOWED_FIELDS = (
    "key",
    "label",
    "direction",
    "tier",
    "changes",
    "pages_needed",
    "last_fill",
    "readability",
)


def build_pick_prompt(payload: dict[str, Any]) -> str:
    """把候选数值摘要拼成挑选提示词；输入只来自前端上报的实测摘要。"""
    raw_candidates = payload.get("candidates") or []
    items = [
        {field: item.get(field) for field in PICK_ALLOWED_FIELDS if field in item}
        for item in raw_candidates
        if isinstance(item, dict)
    ]
    summary = payload.get("summary") or {}
    blob = json.dumps({"candidates": items, "summary": summary}, ensure_ascii=False)
    return (
        "下面的 JSON 是「智能排版」逐档实测后的候选摘要（只有数值，不含简历正文）。\n"
        "candidates 里每一档都给出了它调整了哪些版式旋钮（changes）、实际排出来需要几页"
        "（pages_needed）、末页填充率（last_fill，越接近 1 越饱满）以及可读性备注（readability）。\n"
        "请从 candidates 中选出你觉得最耐看、读起来最舒服的一档：优先末页不过空也不过挤、"
        "少动字号与行高、整体呼吸感自然的那一档。\n"
        f"{blob}\n"
        '只返回一个 JSON 对象，格式：{"choice": "<候选里的 key 之一>", "reason": "不超过20字的理由"}。'
        "choice 必须逐字等于某个候选的 key，不要编造。"
    )


def resolve_pick_choice(data: dict[str, Any], allowed_keys: list[str]) -> tuple[str, str]:
    """校验模型挑出来的 key 确实在候选集合里；非法就抛 ``ValueError`` 让路由明确拒绝。"""
    choice = str(data.get("choice") or "").strip()
    if choice not in allowed_keys:
        raise ValueError("AI 挑选结果不合法")
    reason = str(data.get("reason") or "").strip()[:40]
    return choice, reason
