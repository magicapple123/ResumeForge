# SPDX-License-Identifier: Apache-2.0
"""W07 角色 / 对象覆盖的**唯一属性表与域校验**（Wave2 契约第 1 册 §2.2）。

本模块只回答三件事，不碰渲染：

1. **有哪些属性、各自是什么类型 / 区间 / 枚举、能用在哪个角色**（``STYLE_PROPS``）——
   前端 ``utils/resumeStyleParams.ts`` 的区间表由测试与这里逐键相等，两边不许各写一份
   却只改一边。
2. **域的合法形状**：``validate_roles_domain`` / ``validate_objects_domain``，严格白名单、
   越界丢弃（不夹紧，与 ``validated_format_config`` 既有口径一致）、空域返回 None
   （契约 R3：空域不落库）。
3. **模板角色的默认基准**：``template_role_defaults(template)`` 从 ``TEMPLATE_LAYOUT_DEFAULTS``
   既有比例字段**投影**而成（``name_ratio → name.font_scale`` 等），不新增第二份数字。

依赖方向：``resume_config_domains``（叶子）← 本模块；本模块不 import 渲染器、exporter。
"""

from __future__ import annotations

import re
from typing import Any

from .field_style_target import is_field_path
from .resume_config_domains import HEX_COLOR_RE, is_object_id
from .resume_template_scalars import template_float

# 五个固定角色。顺序就是契约 §2.2 的顺序，也是 catalog role_fields 的下发顺序。
# 「重点文字」（emphasis）在 Q15 删除：planner 从不产出该角色、模板也没有对应
# data-role，PDF/Word 从不查询它——留着只会让用户在面板里调一个永不生效的项。
ROLES: tuple[str, ...] = (
    "name",
    "section_title",
    "entry_title",
    "body",
    "meta",
    "field_label",
)

# 属性表：key → 类型 + 区间/枚举 + 可用角色。前端同名表必须逐键相等（测试钉住）。
STYLE_PROPS: tuple[dict[str, Any], ...] = (
    {"key": "font_scale", "type": "number", "min": 0.50, "max": 3.00, "step": 0.02, "roles": ROLES},
    {"key": "color", "type": "color", "roles": ROLES},
    {"key": "bold", "type": "bool", "roles": ROLES},
    # #5d：italic 已整体移除（PDF 无斜体字形、Word/HTML 行为不一，详见 CHANGELOG）；
    # 旧数据里的 italic 键留在库中不清洗，但下一次保存版式时会被这里过滤掉。
    {
        "key": "space_before",
        "type": "number",
        "min": 0.0,
        "max": 6.0,
        "step": 0.05,
        "roles": ("section_title", "entry_title", "body"),
    },
    {
        "key": "space_after",
        "type": "number",
        "min": 0.0,
        "max": 6.0,
        "step": 0.05,
        "roles": ("section_title", "entry_title", "body"),
    },
    {
        "key": "line_height",
        "type": "number",
        "min": 0.90,
        "max": 3.00,
        "step": 0.01,
        "roles": ("body", "entry_title"),
    },
    {"key": "indent", "type": "number", "min": 0.0, "max": 8.0, "step": 0.05, "roles": ("body",)},
    {
        "key": "bullet",
        "type": "enum",
        "options": ("dot", "dash", "none"),
        "roles": ("body",),
    },
    {
        "key": "align",
        "type": "enum",
        "options": ("left", "center", "right", "justify"),
        "roles": ("body", "entry_title", "section_title"),
    },
    {
        "key": "meta_align",
        "type": "enum",
        "options": ("right", "inline"),
        "roles": ("meta",),
    },
    {
        "key": "letter_spacing",
        "type": "number",
        "min": -0.20,
        "max": 0.60,
        "step": 0.01,
        # Q11：字距放开到正文 / 条目头——四出口都能表达（HTML letter-spacing / Word
        # w:spacing / PDF set_char_spacing）；此前只允许姓名与板块标题，用户调不到。
        "roles": ("name", "section_title", "body", "entry_title", "field_label"),
    },
)

PROP_KEYS: tuple[str, ...] = tuple(prop["key"] for prop in STYLE_PROPS)
_PROP_BY_KEY: dict[str, dict[str, Any]] = {prop["key"]: prop for prop in STYLE_PROPS}

# 每个角色可用的属性（顺序同 STYLE_PROPS）；对象级覆盖允许全部属性。
ROLE_PROPS: dict[str, tuple[str, ...]] = {
    role: tuple(prop["key"] for prop in STYLE_PROPS if role in prop["roles"]) for role in ROLES
}
OBJECT_PROPS: tuple[str, ...] = PROP_KEYS

#: 字段作用域（``object_roles["<字段路径>:<role>"]``）里**没有落点**的属性（DF-8）。
#:
#: 只列 ``meta_align``：它写的是 ``.entry-head`` 的 ``justify-content``，字段层没有这个
#: flex 容器；PDF / Word 也从不按字段路径读它（``pdf_exporter`` 只在条目头查对象层）。
#: 面板因此少给一个"拖了没反应"的滑杆，校验侧同步丢弃——否则用户能存进一个三出口都不读的值。
FIELD_EXCLUDED_PROPS: tuple[str, ...] = ("meta_align",)

#: 字段作用域真正有落点的属性 = 角色白名单去掉 ``FIELD_EXCLUDED_PROPS``。
#: 前端 ``styleCatalog.FIELD_STYLE_PROPS`` 与这里逐项相等（``styleParity.test.ts`` 钉住）。
FIELD_ROLE_PROPS: dict[str, tuple[str, ...]] = {
    role: tuple(key for key in props if key not in FIELD_EXCLUDED_PROPS)
    for role, props in ROLE_PROPS.items()
}

# 区间与步长单独暴露一份：前端区间表校验、输入控件的步进都读它（不重复抄数字）。
PROP_BOUNDS: dict[str, tuple[float, float]] = {
    prop["key"]: (float(prop["min"]), float(prop["max"]))
    for prop in STYLE_PROPS
    if prop["type"] == "number"
}
PROP_STEPS: dict[str, float] = {
    prop["key"]: float(prop["step"]) for prop in STYLE_PROPS if prop["type"] == "number"
}

# 单角色/单对象最多 12 个属性（契约 §1.3）；STYLE_PROPS 一共 11 个，上限仍有余量。
MAX_ROLE_PROPS = 12
MAX_OBJECTS = 400
# ``object_roles`` 域的条目上限（键是"对象 id:角色"，比 objects 更细，仍按同一数量级
# 封顶，避免畸形 payload 把 format_config 撑爆 32 KiB）。
MAX_OBJECT_ROLES = 400


def _as_float(value: object) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _valid_value(prop: dict[str, Any], value: object) -> object | None:
    """按属性类型校验；**类型不合法**返回 None（调用方丢弃该属性）。

    数值越界**夹到边界并保留**（I-32）：旧行为是越界返回 None、调用方静默丢键，
    用户把字号拖到 2.4 松手后"跳回去"，看起来像控件坏了。读取侧同样夹紧，所以
    旧文档里存着的越界值在界面上显示的就是渲染实际用的值。
    """
    kind = prop["type"]
    if kind == "bool":
        return value if isinstance(value, bool) else None
    if kind == "color":
        if isinstance(value, str) and HEX_COLOR_RE.fullmatch(value.strip()):
            return value.strip().lower()
        return None
    if kind == "enum":
        return value if isinstance(value, str) and value in prop["options"] else None
    number = _as_float(value)
    if number is None:
        return None
    low, high = float(prop["min"]), float(prop["max"])
    return round(min(max(number, low), high), 3)


def _validate_style_payload(
    raw: object, *, allowed: tuple[str, ...], props_pool: tuple[str, ...] = PROP_KEYS
) -> dict[str, object] | None:
    """校验单个角色 / 单个对象覆盖里的属性集合；全不合法返回 None。"""
    if not isinstance(raw, dict):
        return None
    result: dict[str, object] = {}
    for key, value in raw.items():
        name = str(key)
        if name not in props_pool or name not in allowed:
            continue
        prop = _PROP_BY_KEY.get(name)
        if prop is None:
            continue
        validated = _valid_value(prop, value)
        if validated is not None:
            result[name] = validated
        if len(result) >= MAX_ROLE_PROPS:
            break
    return result or None


def validate_roles_domain(raw: object) -> dict | None:
    """§1.2 的 ``roles`` 域校验：严格白名单；空域返回 None（R3：不落库）。"""
    if not isinstance(raw, dict):
        return None
    result: dict[str, object] = {}
    for role, payload in raw.items():
        name = str(role)
        if name == "version" or name not in ROLES:
            continue
        cleaned = _validate_style_payload(payload, allowed=ROLE_PROPS[name])
        if cleaned:
            result[name] = cleaned
    if not result:
        return None
    return {"version": 1, **result}


def validate_objects_domain(raw: object) -> dict | None:
    """§1.2 的 ``objects`` 域校验：键必须是稳定对象 id；≤400 条；空域返回 None。"""
    if not isinstance(raw, dict):
        return None
    result: dict[str, object] = {}
    for object_id, payload in raw.items():
        if str(object_id) == "version":
            continue
        if not is_object_id(object_id):
            continue
        cleaned = _validate_style_payload(payload, allowed=OBJECT_PROPS)
        if cleaned:
            result[str(object_id)] = cleaned
        if len(result) >= MAX_OBJECTS:
            break
    if not result:
        return None
    return {"version": 1, **result}


def validate_object_roles_domain(raw: object) -> dict | None:
    """§1.2 的 ``object_roles`` 域校验（W3：文字级别按选中字段/角色生效）。

    键形如 ``"<object_id>:<role>"``：对象 id 必须过 ``is_object_id``（字段路径过
    ``is_field_path``）、角色必须是 ``ROLES`` 之一，属性按该角色的 ``ROLE_PROPS[role]``
    收窄（meta 不允许段距等）；字段路径再按 ``FIELD_ROLE_PROPS[role]`` 收窄（DF-8：
    自定义字段没有条目头容器，``meta_align`` 存进去也没有出口读它）。
    ≤400 条；空域返回 ``None``（R3：不落库）。畸形键**整条丢弃**，不猜语义。
    """
    if not isinstance(raw, dict):
        return None
    result: dict[str, object] = {}
    for key, payload in raw.items():
        name = str(key)
        if name == "version":
            continue
        object_id, sep, role = name.rpartition(":")
        is_field = is_field_path(object_id)
        if not sep or not (is_object_id(object_id) or is_field) or role not in ROLES:
            continue
        allowed = FIELD_ROLE_PROPS[role] if is_field else ROLE_PROPS[role]
        cleaned = _validate_style_payload(payload, allowed=allowed)
        if cleaned:
            result[f"{object_id}:{role}"] = cleaned
        if len(result) >= MAX_OBJECT_ROLES:
            break
    if not result:
        return None
    return {"version": 1, **result}


def _list_indent_ratio(template_file: str) -> float | None:
    """从模板 CSS 读 `ul { padding-left: calc(var(--fs) * X) }` 里的 X（审计 R-34A）。

    为什么不把它抄成一张常量表：模板一改缩进，常量表就悄悄漂移，而面板上的"模板基准"
    会指着一个纸面上已经不存在的值。解析源文件是唯一不会漂移的来源（先例：
    `pdf_exporter/layout.py` 读 `entry_gap`、`test_resume_layout.py` 用同一手法核对注册表）。

    读不到就返回 None（调用方不写这个键）：宁可让面板显示中性值，也不要编一个数。
    """
    from .resume_template_catalog import TEMPLATES_DIR, template_spec

    path = TEMPLATES_DIR / template_spec(template_file)["file"]
    try:
        css = path.read_text(encoding="utf-8")
    except OSError:
        return None
    match = _LIST_INDENT_RE.search(css)
    if not match:
        return None
    try:
        return float(match.group(1))
    except ValueError:
        return None


_LIST_INDENT_RE = re.compile(
    r"ul\s*\{\s*padding-left:\s*calc\(\s*var\(--fs\)\s*\*\s*([0-9.]+)\s*\)"
)


def template_role_defaults(template: str) -> dict[str, dict[str, float | bool]]:
    """模板的角色基准值（从 ``TEMPLATE_LAYOUT_DEFAULTS`` 既有比例字段投影，不新增数字）。

    投影关系（契约 §2.8）：``name_ratio → name.font_scale``、``section_title_ratio →
    section_title.font_scale``、``entry_title_ratio → entry_title.font_scale``、
    ``entry_meta_ratio → meta.font_scale``、``line_height → body.line_height``；
    body 的基准字号是 1.0（正文就是基准）。

    ISSUE-005：模板 CSS 里默认粗体的三个角色（``.header .name`` / ``.section-title`` /
    ``.entry-head .title`` 均为 ``font-weight: 600/700``）下发 ``"bold": True``，否则
    前端「调整排版」在未覆盖时落到兜底 ``false``，出现"纸面是粗体、开关却显示关闭"。
    其余角色（body/meta/field_label）模板默认不粗，**不写** bold（缺键 = 不粗）。
    值由 ``tests/test_template_role_defaults.py`` 逐模板读 CSS 守卫，模板改了没跟上会红。

    R-34A 追加两项**间距基准**（只有这两项在模板 CSS 里有独立来源，其余不编）：
    · ``body.indent`` ← 模板 ``ul`` 的 ``padding-left`` 系数（解析 .j2 的 CSS）；
    · ``section_title.space_after`` ← 注册表里的 ``section_title_gap``（块标题与正文的留白）。
      `space_before` 没有对应来源：模板用 `.section` 的**下**外边距表达板块之间的间隔，
      没有"段前"这个概念，所以不写这个键（缺键 = 面板显示中性值，不是假的 0）。
    """
    from .resume_template_layout import template_layout_defaults
    from .resume_templates import template_spec

    spec = template_spec(template)
    defaults = template_layout_defaults(spec["name"])
    # 五个角色的 font_scale 一律写成**一行字面量**：`styleParity.test.ts` 用源码文本
    # 断言"每个角色都投影出了 font_scale"（它拿不到 Python 运行时），多行展开会让那条
    # 判据失效。新增的间距/字重基准在下面单独补键，不挤进这一行。
    result: dict[str, dict[str, float | bool]] = {
        "name": {"font_scale": template_float(defaults["name_ratio"])},
        "section_title": {"font_scale": template_float(defaults["section_title_ratio"])},
        "entry_title": {"font_scale": template_float(defaults["entry_title_ratio"])},
        "body": {"font_scale": 1.0, "line_height": template_float(defaults["line_height"])},
        "meta": {"font_scale": template_float(defaults["entry_meta_ratio"])},
        "field_label": {"font_scale": template_float(defaults["entry_meta_ratio"])},
    }
    # ISSUE-005：模板 CSS 的事实——这三个角色默认粗体（守卫测试逐模板读 CSS 核对）。
    for bold_role in ("name", "section_title", "entry_title"):
        result[bold_role]["bold"] = True
    # R-34A：两项有模板来源的间距基准（其余不编，见函数 docstring）。
    result["section_title"]["space_after"] = template_float(defaults["section_title_gap"])
    indent = _list_indent_ratio(spec["name"])
    if indent is not None:
        result["body"]["indent"] = indent
    return result


def role_fields_catalog() -> list[dict]:
    """``GET /api/resumes/templates`` 的 ``role_fields``：角色 → 可用属性（label_key 不下发中文）。"""
    return [
        {"role": role, "label_key": f"resume.role.{role}", "props": list(ROLE_PROPS[role])}
        for role in ROLES
    ]


__all__ = [
    "FIELD_EXCLUDED_PROPS",
    "FIELD_ROLE_PROPS",
    "MAX_OBJECTS",
    "MAX_OBJECT_ROLES",
    "MAX_ROLE_PROPS",
    "OBJECT_PROPS",
    "PROP_BOUNDS",
    "PROP_KEYS",
    "PROP_STEPS",
    "ROLES",
    "ROLE_PROPS",
    "STYLE_PROPS",
    "role_fields_catalog",
    "template_role_defaults",
    "validate_object_roles_domain",
    "validate_objects_domain",
    "validate_roles_domain",
]
