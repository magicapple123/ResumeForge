# SPDX-License-Identifier: Apache-2.0
"""与模板无关的绝对尺寸键（#7）：照片宽高 / 姓名 / 小节标题 / 条目间距。

背景：``photo_scale`` / ``name_scale`` / ``section_title_scale`` / ``entry_gap`` 是"乘在
模板基准上的系数"，同一个 ``photo_scale=1.6`` 在 classic 基准 6.3×8.0em 与 scholar 基准
5.0×5.0em 下算出的实际尺寸差近一半。切模板后读数不变、纸面却变了；本模块把"最终生效
的 em 绝对值"定成唯一口径：

| 新键（写入/生效） | 旧键（兼容读取） | 语义 | 夹紧区间 |
| --- | --- | --- | --- |
| ``photo_width_em`` / ``photo_height_em`` | ``photo_scale`` | 照片框 em 绝对宽/高 | 2.52–15.12 / 3.20–19.20 |
| ``name_size_em`` | ``name_scale`` | 姓名 em 绝对值 | 1.2–2.8 |
| ``section_title_size_em`` | ``section_title_scale`` | 小节标题 em 绝对值 | 0.8–1.5 |
| ``entry_gap_em`` | ``entry_gap`` | 条目间距 em 绝对值 | 0.25–1.7 |

兼容规则（``normalize_format_for_template``）：
- 新键缺失而旧键存在 → 旧值 × **当时模板**基准，夹紧后补出新键；
- 新键已存在 → 忽略旧键（新键优先）；
- 任何新键都按自己的夹紧区间收口；不改入参（返回副本）。

调用点在 ``format_css`` / ``resolve_layout`` / 页眉字段比例之前：它们都拿到模板名，
所以只在出口归一化一次，模板 CSS 只写 ``var(--photo-w-em, 模板默认)`` 这类绝对变量。
"""

from __future__ import annotations

from typing import Any

PHOTO_WIDTH_EM_KEY = "photo_width_em"
PHOTO_HEIGHT_EM_KEY = "photo_height_em"
NAME_SIZE_EM_KEY = "name_size_em"
SECTION_TITLE_SIZE_EM_KEY = "section_title_size_em"
ENTRY_GAP_EM_KEY = "entry_gap_em"

ABSOLUTE_SIZE_KEYS: tuple[str, ...] = (
    PHOTO_WIDTH_EM_KEY,
    PHOTO_HEIGHT_EM_KEY,
    NAME_SIZE_EM_KEY,
    SECTION_TITLE_SIZE_EM_KEY,
    ENTRY_GAP_EM_KEY,
)

#: 新键 → (下限, 上限)。与 ``test_layout_overrides.py`` 的边界断言同源。
ABSOLUTE_BOUNDS: dict[str, tuple[float, float]] = {
    PHOTO_WIDTH_EM_KEY: (2.52, 15.12),
    PHOTO_HEIGHT_EM_KEY: (3.2, 19.2),
    NAME_SIZE_EM_KEY: (1.2, 2.8),
    SECTION_TITLE_SIZE_EM_KEY: (0.8, 1.5),
    ENTRY_GAP_EM_KEY: (0.25, 1.7),
}

#: 经典模板基准（「经典基准百分比」读数 100% = 6.3×8.0em；姓名/小节/条目同理）。
CLASSIC_PHOTO_WIDTH_EM = 6.3
CLASSIC_PHOTO_HEIGHT_EM = 8.0
CLASSIC_NAME_EM = 1.86
CLASSIC_SECTION_TITLE_EM = 1.14
CLASSIC_ENTRY_GAP_EM = 0.86

#: 新键 → CSS 变量名（`:root` 声明，模板侧回退值即模板默认）。
ABSOLUTE_CSS_VARS: dict[str, str] = {
    PHOTO_WIDTH_EM_KEY: "--photo-w-em",
    PHOTO_HEIGHT_EM_KEY: "--photo-h-em",
    NAME_SIZE_EM_KEY: "--name-em",
    SECTION_TITLE_SIZE_EM_KEY: "--section-title-em",
    ENTRY_GAP_EM_KEY: "--entry-gap-em",
}

#: CSS 产出顺序（固定，参与字节对比）。
ABSOLUTE_CSS_ORDER: tuple[str, ...] = ABSOLUTE_SIZE_KEYS

#: 旧键 → (模板默认值键, 受影响的全部新键)。照片系数同时换算宽高两个新键。
_LEGACY_MAP: dict[str, tuple[str, tuple[str, ...]]] = {
    "photo_scale": (
        "photo_width_ratio",
        (PHOTO_WIDTH_EM_KEY, PHOTO_HEIGHT_EM_KEY),
    ),
    "name_scale": ("name_ratio", (NAME_SIZE_EM_KEY,)),
    "section_title_scale": ("section_title_ratio", (SECTION_TITLE_SIZE_EM_KEY,)),
    "entry_gap": ("entry_gap", (ENTRY_GAP_EM_KEY,)),
}
_LEGACY_PHOTO_HEIGHT_BASE = "photo_height_ratio"

_TOLERANCE = 1e-9


def _as_float(value: object) -> float | None:
    """读成有限浮点数；空值 / 非数字返回 ``None``（畸形值视为"没设过"）。"""
    if value is None or value == "" or isinstance(value, bool):
        return None
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


def clamp_absolute_size(key: str, value: float) -> float:
    """把某个新键的 em 值夹进自己的区间并保留 3 位小数（与旧键 round(...,3) 同精度）。"""
    low, high = ABSOLUTE_BOUNDS[key]
    return round(min(high, max(low, float(value))), 3)


def template_bases(template: str) -> dict[str, float]:
    """某模板的基准值（``photo_width_ratio`` / ``photo_height_ratio`` / ``name_ratio`` ...）。

    取 ``TEMPLATE_LAYOUT_DEFAULTS`` 的唯一入口 ``template_layout_defaults``（未知模板回退
    classic）。延迟 import：本模块被 `format_css` 与 PDF 版式共同引用，避免循环依赖。
    """
    from .resume_template_layout import template_layout_defaults

    defaults = template_layout_defaults(template or "classic")
    values: dict[str, float] = {}
    for base_key in (
        "photo_width_ratio",
        "photo_height_ratio",
        "name_ratio",
        "section_title_ratio",
        "entry_gap",
    ):
        number = _as_float(defaults.get(base_key))
        values[base_key] = number if number is not None else 1.0
    return values


def normalize_format_for_template(config: dict | None, template: str) -> dict:
    """把旧系数键换算成绝对尺寸新键（返回副本，不原地改入参）。

    - 新键缺失 + 旧键存在 → ``旧值 × 对应模板基准``，夹紧到新键区间；
    - 新键已存在 → 保留新键（并按新键区间夹紧），忽略旧键；
    - 旧键保留在返回的字典里（外层白名单仍认它，但渲染只读新键，不再产出旧的 ``--*-scale``）；
    - 非 dict 入参返回空 dict。
    """
    if not isinstance(config, dict):
        return {}
    result: dict[str, Any] = dict(config)
    bases = template_bases(template)
    for old_key, (base_key, new_keys) in _LEGACY_MAP.items():
        old_value = _as_float(config.get(old_key))
        if old_value is None:
            continue
        for new_key in new_keys:
            if _as_float(result.get(new_key)) is not None:
                continue
            if len(new_keys) == 2 and new_key == PHOTO_HEIGHT_EM_KEY:
                base = bases.get(_LEGACY_PHOTO_HEIGHT_BASE, bases[base_key])
            else:
                base = bases[base_key]
            result[new_key] = clamp_absolute_size(new_key, old_value * base)
    # 已提供的新键同样夹紧（调用方可能跳过 validated_format_config）。
    for key in ABSOLUTE_SIZE_KEYS:
        value = _as_float(result.get(key))
        if value is not None:
            result[key] = clamp_absolute_size(key, value)
    return result


def resolve_photo_size(config: dict | None, template: str) -> tuple[float, float]:
    """解析照片框宽高（em）：新键优先 → 旧 ``photo_scale`` × 模板基准 → 模板默认。"""
    bases = template_bases(template)
    normalized = normalize_format_for_template(config, template)
    width = _as_float(normalized.get(PHOTO_WIDTH_EM_KEY))
    height = _as_float(normalized.get(PHOTO_HEIGHT_EM_KEY))
    if width is None:
        width = bases["photo_width_ratio"]
    if height is None:
        height = bases["photo_height_ratio"]
    return (
        clamp_absolute_size(PHOTO_WIDTH_EM_KEY, width),
        clamp_absolute_size(PHOTO_HEIGHT_EM_KEY, height),
    )


def _resolve_em(
    config: dict | None,
    template: str,
    *,
    new_key: str,
    old_key: str,
    base_key: str,
) -> float:
    bases = template_bases(template)
    normalized = normalize_format_for_template(config, template)
    value = _as_float(normalized.get(new_key))
    if value is None:
        value = bases[base_key]
    return clamp_absolute_size(new_key, value)


def resolve_name_size_em(config: dict | None, template: str) -> float:
    return _resolve_em(
        config, template, new_key=NAME_SIZE_EM_KEY, old_key="name_scale", base_key="name_ratio"
    )


def resolve_section_title_size_em(config: dict | None, template: str) -> float:
    return _resolve_em(
        config,
        template,
        new_key=SECTION_TITLE_SIZE_EM_KEY,
        old_key="section_title_scale",
        base_key="section_title_ratio",
    )


def resolve_entry_gap_em(config: dict | None, template: str) -> float:
    return _resolve_em(
        config,
        template,
        new_key=ENTRY_GAP_EM_KEY,
        old_key="entry_gap",
        base_key="entry_gap",
    )


def absolute_size_css_parts(config: dict | None) -> list[tuple[str, str]]:
    """按固定顺序产出 ``(CSS 变量名, 值)``，只读**新键**。

    未设任何新键 → 空列表（``format_css({})`` 仍为空串）；旧键必须先经
    ``normalize_format_for_template`` 换算后才传进来。
    """
    if not isinstance(config, dict):
        return []
    parts: list[tuple[str, str]] = []
    for key in ABSOLUTE_CSS_ORDER:
        value = _as_float(config.get(key))
        if value is None:
            continue
        parts.append((ABSOLUTE_CSS_VARS[key], f"{clamp_absolute_size(key, value):g}"))
    return parts


__all__ = [
    "ABSOLUTE_BOUNDS",
    "ABSOLUTE_CSS_ORDER",
    "ABSOLUTE_CSS_VARS",
    "ABSOLUTE_SIZE_KEYS",
    "CLASSIC_ENTRY_GAP_EM",
    "CLASSIC_NAME_EM",
    "CLASSIC_PHOTO_HEIGHT_EM",
    "CLASSIC_PHOTO_WIDTH_EM",
    "CLASSIC_SECTION_TITLE_EM",
    "ENTRY_GAP_EM_KEY",
    "NAME_SIZE_EM_KEY",
    "PHOTO_HEIGHT_EM_KEY",
    "PHOTO_WIDTH_EM_KEY",
    "SECTION_TITLE_SIZE_EM_KEY",
    "absolute_size_css_parts",
    "clamp_absolute_size",
    "normalize_format_for_template",
    "resolve_entry_gap_em",
    "resolve_name_size_em",
    "resolve_photo_size",
    "resolve_section_title_size_em",
    "template_bases",
]
