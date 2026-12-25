# SPDX-License-Identifier: Apache-2.0
"""「智能排版」排满计划的纯函数与两个端点。

钉住的规则：收紧顺序/地板沿用旧阶梯、极限档只在显式要求时返回且字号仍有 5px 底线、
放大档有上限且不越界、候选 config 是四旋钮完整覆盖（分边页边距被拉平）、
非版式键原样保留、AI 挑选只收数值摘要且非法 key 被拒。
"""

from __future__ import annotations

import pytest
from app.services.resume.resume_fill import (
    KNOBS,
    build_fill_plan,
    build_pick_prompt,
    expand_font_adjust_cap,
    extreme_font_adjust_floor,
    resolve_pick_choice,
)
from app.services.resume.resume_layout import FILL_DENSE, FILL_SPARSE, LAST_PAGE_MIN_FILL


def _make_resume(client, **overrides) -> int:
    payload = {
        "title": "智能排版测试",
        "content": {"name": "张三", "summary": "软件工程本科生。"},
        "job_id": None,
        **overrides,
    }
    response = client.post("/api/resumes/manual", json=payload)
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _knob_values(candidate) -> dict:
    return {key: candidate.config[key] for key in KNOBS}


def _baseline_of(first) -> dict:
    """第一档候选对应的“点击前这一版”四旋钮值（由它的 changes.before 还原）。"""
    values = {key: first.config[key] for key in KNOBS}
    for change in first.changes:
        values[change["key"]] = change["before"]
    return values


def _step_groups(candidates) -> list[str]:
    """把连续候选里“相对上一档真正变了的那一个旋钮”按出现顺序分组。"""
    prev = _baseline_of(candidates[0])
    groups: list[str] = []
    for item in candidates:
        diff = [key for key in KNOBS if abs(item.config[key] - prev[key]) > 1e-9]
        assert len(diff) == 1, f"{item.key} 一档只应动一个旋钮，实际动了 {diff}"
        if not groups or groups[-1] != diff[0]:
            groups.append(diff[0])
        prev = _knob_values(item)
    return groups


# ===== 收紧常规档 =====


def test_regular_ladder_moves_gap_then_line_then_font_with_existing_floors():
    plan = build_fill_plan("minimal", "standard", {})
    regular = [c for c in plan.candidates if c.direction == "tighten" and c.tier == "regular"]
    groups = _step_groups(regular)
    # 默认页边距大于 12mm：顺序固定为 页边距 → 区块间距 → 行高 → 字号
    assert groups == ["page_padding", "section_gap", "line_height", "font_scale_adjust"]
    last = regular[-1]
    assert last.config["section_gap"] == 0.8
    assert last.config["line_height"] == 1.4
    assert last.config["font_scale_adjust"] == 0.88
    assert last.config["page_padding"] >= 12.0
    # 字号档必须带字号探针，否则量到的是旧字号。
    assert ":root { --fs: " in last.css
    # 常规档标签沿用旧阶梯文案。
    assert regular[-1].label == "字号收到 0.88 倍"
    assert "字号" in regular[-1].label


def test_regular_padding_rungs_step_down_to_twelve_mm():
    plan = build_fill_plan("minimal", "standard", {"page_padding": 18})
    regular = [c for c in plan.candidates if c.direction == "tighten" and c.tier == "regular"]
    prev = _baseline_of(regular[0])
    paddings = []
    for item in regular:
        if abs(item.config["page_padding"] - prev["page_padding"]) > 1e-9:
            paddings.append(item.config["page_padding"])
        prev = _knob_values(item)
    assert paddings == [16.0, 14.0, 12.0]
    assert all("padding: " in c.css for c in regular[:3])


def test_small_font_scale_gets_no_font_rungs_beyond_its_own_floor():
    plan = build_fill_plan("minimal", "small", {})
    tighten = [c for c in plan.candidates if c.direction == "tighten"]
    assert all(
        "font_scale_adjust" not in _knob_values(c) or c.config["font_scale_adjust"] == 1.0
        for c in tighten
    )
    assert not any(c["key"] == "font_scale_adjust" for c in tighten[-1].changes)


def test_candidates_keep_non_layout_keys_and_flatten_side_margins():
    config = {
        "accent": "#1a73e8",
        "photo_scale": 0.9,
        "page_padding_top": 8,
        "page_padding_right": 12,
        "page_padding_left": 12,
        "page_padding_bottom": 12,
        "font": "Noto Sans SC",
    }
    plan = build_fill_plan("minimal", "standard", config, extreme=True)
    assert plan.candidates
    for item in plan.candidates:
        assert item.config["accent"] == "#1a73e8"
        assert item.config["photo_scale"] == 0.9
        assert item.config["font"] == "Noto Sans SC"
        assert not any(key.startswith("page_padding_") for key in item.config)
        assert set(KNOBS) <= set(item.config), "候选 config 必须是四旋钮完整覆盖"
        assert item.css


def test_changes_are_relative_to_the_clicked_layout_not_previous_rung():
    plan = build_fill_plan("minimal", "standard", {"line_height": 1.6})
    last_regular = [c for c in plan.candidates if c.direction == "tighten"][-1]
    before = {c["key"]: c["before"] for c in last_regular.changes}
    assert before["line_height"] == 1.6
    assert before["font_scale_adjust"] == 1.0


# ===== 极限收紧档 =====


def test_extreme_tier_is_hidden_unless_requested_but_effect_is_reported():
    plan = build_fill_plan("minimal", "standard", {}, extreme=False)
    assert not [c for c in plan.candidates if c.tier == "extreme"]
    assert plan.extreme_available is True
    assert plan.extreme_effect == {
        "font_px": 5.0,
        "line_height": 0.9,
        "page_padding": 0.0,
        "section_gap": 0.3,
    }


def test_extreme_tier_sits_after_regular_tighten_and_before_expand():
    plan = build_fill_plan("minimal", "standard", {}, extreme=True)
    kinds = [(c.direction, c.tier) for c in plan.candidates]
    assert ("tighten", "extreme") in kinds
    last_regular = max(i for i, k in enumerate(kinds) if k == ("tighten", "regular"))
    first_extreme = kinds.index(("tighten", "extreme"))
    first_expand = kinds.index(("expand", "regular"))
    last_extreme = max(i for i, k in enumerate(kinds) if k == ("tighten", "extreme"))
    assert last_regular < first_extreme
    assert last_extreme < first_expand


def test_extreme_floors_and_css_probe():
    plan = build_fill_plan("minimal", "standard", {}, extreme=True)
    extreme = [c for c in plan.candidates if c.tier == "extreme"]
    last = extreme[-1]
    assert last.config["page_padding"] == 0.0
    assert last.config["section_gap"] == 0.3
    assert last.config["line_height"] == 0.9
    assert last.config["font_scale_adjust"] == extreme_font_adjust_floor("standard")
    assert ":root { --fs: 5.0px; }" in last.css
    assert "padding: 0mm !important" in last.css
    assert ".section { margin-bottom: calc(var(--fs) * 0.3) !important; }" in last.css
    assert "line-height: 0.9 !important" in last.css
    assert all(c.label.startswith("极限：") for c in extreme)


def test_extreme_font_floor_keeps_five_pixel_minimum_across_scales():
    assert extreme_font_adjust_floor("small") == 0.455
    assert extreme_font_adjust_floor("standard") == 0.357
    assert extreme_font_adjust_floor("large") == 0.35
    base_px = {"small": 11.0, "standard": 14.0, "large": 18.0}
    for scale, base in base_px.items():
        assert base * extreme_font_adjust_floor(scale) >= 5.0 - 0.01


def test_extreme_effect_matches_last_extreme_candidate():
    plan = build_fill_plan("minimal", "large", {}, extreme=True)
    last = [c for c in plan.candidates if c.tier == "extreme"][-1]
    effect = plan.extreme_effect
    assert effect["font_px"] == round(18.0 * last.config["font_scale_adjust"], 2)
    assert effect["line_height"] == last.config["line_height"]
    assert effect["page_padding"] == last.config["page_padding"]
    assert effect["section_gap"] == last.config["section_gap"]


# ===== 放大档 =====


def test_expand_ladder_order_and_caps():
    plan = build_fill_plan("minimal", "standard", {})
    expand = [c for c in plan.candidates if c.direction == "expand"]
    assert expand, "内容少时必须有放大候选"
    assert _step_groups(expand) == [
        "section_gap",
        "line_height",
        "font_scale_adjust",
        "page_padding",
    ]
    last = expand[-1]
    assert last.config["section_gap"] == 2.0
    assert last.config["line_height"] == 2.0
    assert last.config["font_scale_adjust"] == expand_font_adjust_cap("standard")
    assert last.config["page_padding"] == 20.0
    assert last.tier == "regular"
    assert ":root { --fs: 18" in last.css
    # 放大档每一步的值都不减小；changes 全部是增量（after > before）。
    previous = {"font_scale_adjust": 1.0}
    for item in expand:
        assert all(c["after"] > c["before"] for c in item.changes)
        assert item.config["font_scale_adjust"] >= previous["font_scale_adjust"]
        previous = item.config


def test_expand_font_cap_never_exceeds_eighteen_pixels():
    caps = {"small": 18.0 / 11.0, "standard": 18.0 / 14.0, "large": 1.0}
    bases = {"small": 11.0, "standard": 14.0, "large": 18.0}
    for scale, expected in caps.items():
        cap = expand_font_adjust_cap(scale)
        assert cap == min(2.40, round(expected, 3))
        assert bases[scale] * cap <= 18.0 + 0.01
        plan = build_fill_plan("minimal", scale, {})
        expand = [c for c in plan.candidates if c.direction == "expand"]
        assert all(c.config["font_scale_adjust"] <= cap for c in expand)
    # 大字号档本来就是 18px：放大档不应再动字号。
    plan = build_fill_plan("minimal", "large", {})
    expand = [c for c in plan.candidates if c.direction == "expand"]
    assert not any(c["key"] == "font_scale_adjust" for item in expand for c in item.changes)


def test_expand_skips_knobs_already_above_the_cap():
    config = {"line_height": 2.2, "font_scale_adjust": 1.5}
    plan = build_fill_plan("minimal", "standard", config)
    expand = [c for c in plan.candidates if c.direction == "expand"]
    assert expand
    for item in expand:
        assert item.config["line_height"] == 2.2
        assert item.config["font_scale_adjust"] == 1.5
    assert not any(
        c["key"] in ("line_height", "font_scale_adjust") for item in expand for c in item.changes
    )


# ===== 计划元数据 =====


def test_thresholds_come_from_layout_constants():
    plan = build_fill_plan("minimal", "standard", {})
    assert plan.thresholds == {
        "sparse": FILL_SPARSE,
        "dense": FILL_DENSE,
        "min_acceptable": LAST_PAGE_MIN_FILL,
    }
    assert (FILL_SPARSE, FILL_DENSE, LAST_PAGE_MIN_FILL) == (0.82, 0.96, 0.70)


def test_exhausted_when_tighten_is_already_at_regular_floor():
    config = {"page_padding": 12, "section_gap": 0.8, "line_height": 1.4, "font_scale_adjust": 0.88}
    plan = build_fill_plan("minimal", "standard", config, extreme=False)
    assert not [c for c in plan.candidates if c.direction == "tighten"]
    assert plan.exhausted is True
    assert any(c.direction == "expand" for c in plan.candidates)
    # 显式要极限档时仍有候选可试，就不算耗尽。
    deep = build_fill_plan("minimal", "standard", config, extreme=True)
    assert deep.exhausted is False
    assert [c for c in deep.candidates if c.tier == "extreme"]


def test_candidate_keys_are_unique_in_the_whole_plan():
    plan = build_fill_plan("minimal", "standard", {}, extreme=True)
    keys = [c.key for c in plan.candidates]
    assert len(keys) == len(set(keys))


# ===== AI 挑选：提示词与校验 =====


def test_pick_prompt_carries_only_numeric_summary_fields():
    payload = {
        "candidates": [
            {
                "key": "regular-3-section_gap",
                "label": "区块间距收到 0.8",
                "direction": "tighten",
                "tier": "regular",
                "changes": [{"key": "section_gap", "before": 1.2, "after": 0.8}],
                "pages_needed": 1,
                "last_fill": 0.91,
                "readability": "末页最饱满",
                "content": "机密正文不该出现",
                "css": "body { color: red }",
            }
        ],
        "summary": {"template": "minimal", "page_limit": 1, "pages_needed": 1},
    }
    prompt = build_pick_prompt(payload)
    assert "regular-3-section_gap" in prompt
    assert "机密正文不该出现" not in prompt
    assert "color: red" not in prompt
    assert '"choice"' in prompt


def test_resolve_pick_choice_accepts_only_known_keys_and_trims_reason():
    choice, reason = resolve_pick_choice({"choice": " a ", "reason": " 末页最饱满 "}, ["a", "b"])
    assert (choice, reason) == ("a", "末页最饱满")
    with pytest.raises(ValueError):
        resolve_pick_choice({"choice": "made-up", "reason": "x"}, ["a", "b"])
    with pytest.raises(ValueError):
        resolve_pick_choice({}, ["a"])


# ===== 端点：/layout/fill-plan =====


def test_fill_plan_endpoint_returns_candidates_and_flags(client):
    resume_id = _make_resume(client)
    response = client.post(
        f"/api/resumes/{resume_id}/layout/fill-plan",
        json={"template": "minimal", "page_limit": 1},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["candidates"]
    assert body["thresholds"] == {"sparse": 0.82, "dense": 0.96, "min_acceptable": 0.70}
    assert body["extreme_available"] is True
    assert body["extreme_effect"]["font_px"] == 5.0
    assert all(c["css"] for c in body["candidates"])
    assert not [c for c in body["candidates"] if c["tier"] == "extreme"]


def test_fill_plan_endpoint_extreme_flag_adds_extreme_tier(client):
    resume_id = _make_resume(client)
    body = client.post(
        f"/api/resumes/{resume_id}/layout/fill-plan",
        json={"template": "minimal", "page_limit": 1, "extreme": True},
    ).json()
    extreme = [c for c in body["candidates"] if c["tier"] == "extreme"]
    assert extreme
    assert extreme[-1]["config"]["font_scale_adjust"] == 0.357
    assert ":root { --fs: 5.0px; }" in extreme[-1]["css"]


def test_fill_plan_endpoint_flattens_side_margins_and_keeps_other_keys(client):
    resume_id = _make_resume(client)
    body = client.post(
        f"/api/resumes/{resume_id}/layout/fill-plan",
        json={
            "template": "minimal",
            "page_limit": 1,
            "format_config": {
                "accent": "#112233",
                "photo_scale": 0.8,
                "page_padding_top": 8,
                "page_padding_left": 8,
            },
        },
    ).json()
    for item in body["candidates"]:
        assert item["config"]["accent"] == "#112233"
        assert item["config"]["photo_scale"] == 0.8
        assert not any(key.startswith("page_padding_") for key in item["config"])


def test_fill_plan_endpoint_returns_404_for_missing_resume(client):
    response = client.post("/api/resumes/999999/layout/fill-plan", json={"page_limit": 1})
    assert response.status_code == 404


def test_fill_plan_endpoint_returns_404_for_trashed_resume(client):
    resume_id = _make_resume(client)
    assert client.delete(f"/api/resumes/{resume_id}").status_code in (200, 204)
    response = client.post(f"/api/resumes/{resume_id}/layout/fill-plan", json={"page_limit": 1})
    assert response.status_code == 404


def test_fill_plan_endpoint_rejects_unlimited_and_unknown_fields(client):
    resume_id = _make_resume(client)
    url = f"/api/resumes/{resume_id}/layout/fill-plan"
    assert client.post(url, json={"page_limit": 0}).status_code == 422
    assert client.post(url, json={"page_limit": 11}).status_code == 422
    assert client.post(url, json={"page_limit": 1, "sneaky": True}).status_code == 422


def test_fill_plan_endpoint_is_read_only(client):
    resume_id = _make_resume(client)
    before = client.get(f"/api/resumes/{resume_id}").json()
    client.post(
        f"/api/resumes/{resume_id}/layout/fill-plan",
        json={"template": "minimal", "page_limit": 1, "format_config": {"section_gap": 2.0}},
    )
    after = client.get(f"/api/resumes/{resume_id}").json()
    assert after == before
