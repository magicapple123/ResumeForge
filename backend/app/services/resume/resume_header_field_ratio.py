# SPDX-License-Identifier: Apache-2.0
"""ISSUE-003：页眉字段路径 → 区域基准字号比例（HTML 草稿 CSS 的唯一映射）。

## 为什么单独成文件

`resume_style.py` 贴着 500 行预算；这里又是一层“planner 路径形态 ↔ 模板注册表”的
投影，独立出来便于直接单测，也让 `entry_style_css` 不必知道页眉有哪些区域。

## PDF 基准口径（唯一真源）

`pdf_exporter/header.py::draw_header` 对页眉四个区域各用模板注册表里自己的一条基准：

* `header.name`（姓名）            → `layout.name_ratio`
* `header.name_meta`（性别等）      → `layout.name_extra_ratio`
* `header.subtitle`（求职意向）     → `layout.intent_ratio`
* `header.contact_lines`（联系方式）→ `layout.contact_ratio`（标签 / 值段同区域）

HTML 的 `entry_style_css` 过去对 `header.<id>:meta` 一律取角色 `meta` 的
`entry_meta_ratio`（经典 0.93），于是姓名 3× 在草稿只有 PDF 的一半、1.14× 反而比
默认还小（ISSUE-003）。本模块从 `document_plan.header` 收集各区域段的 `path`，
比例值一律从 `template_layout_defaults(template)` 读取——**这里不写任何数字**。
"""

from __future__ import annotations

from collections.abc import Mapping

from .resume_absolute_sizes import resolve_name_size_em
from .resume_template_layout import template_layout_defaults

#: 页眉区域 → 模板默认值字典里的比例键（与 PDF `draw_header` 逐项对应）。
_AREA_RATIO_KEYS: Mapping[str, str] = {
    "name": "name_ratio",
    "name_meta": "name_extra_ratio",
    "subtitle": "intent_ratio",
    "contact": "contact_ratio",
}


def header_field_ratios(
    header, template: str, *, format_config: Mapping[str, object] | None = None
) -> dict[str, float]:
    """``document_plan.header`` 各区域段的 path → 该区域的模板基准字号比例。

    ``format_config`` 只用于与 PDF ``resolve_layout`` 同一口径：姓名基准是
    ``name_ratio × resolve_scale(format_config, "name_scale")``（模板 CSS 里的
    ``var(--name-scale, 1)``；PDF 的 ``layout.name_ratio`` 也是这个乘积）。不传或未设
    ``name_scale`` 时就是模板默认比例。

    未命中映射的路径由调用方回退到原 ``ratios.get(role)``（普通正文字段、旧调用方
    或空页眉时输出零变化）。
    """
    if header is None:
        return {}
    defaults = template_layout_defaults(template)
    config = dict(format_config) if format_config is not None else None
    # #7：姓名基准就是绝对 `name_size_em`（新键；否则旧 `name_scale` × 模板基准；否则模板默认），
    # 与 PDF `resolve_layout().name_ratio` / 模板 `--name-em` 同源。
    name_size_em = resolve_name_size_em(config, template)
    ratios: dict[str, float] = {}

    def collect(segments, area: str, *, ratio_override: float | None = None) -> None:
        value = defaults.get(_AREA_RATIO_KEYS[area])
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            return
        ratio = float(ratio_override) if ratio_override is not None else float(value)
        for segment in segments or []:
            path = getattr(segment, "path", "")
            if path:
                ratios[path] = ratio

    collect(getattr(header, "name", None), "name", ratio_override=name_size_em)
    collect(getattr(header, "name_meta", None), "name_meta")
    collect(getattr(header, "subtitle", None), "subtitle")
    for line in getattr(header, "contact_lines", None) or []:
        collect(line, "contact")
    return ratios


__all__ = ["header_field_ratios"]
