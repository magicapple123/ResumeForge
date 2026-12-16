# SPDX-License-Identifier: Apache-2.0
"""`skill_layout` 纯函数边界：长条目判定、生效列数、分组顺序与跨长条目计数。

与 §10.6 对齐：20 个全角字（=40 半角）仍算短，超过 40 才判长；含换行判长；
分组保持顺序，长条目独占行且不占 N 配额，跨长条目后重新计数。
"""

from __future__ import annotations

from app.services.resume.skill_layout import (
    LONG_SKILL_DISPLAY_WIDTH,
    SkillRowGroup,
    display_width,
    effective_skill_columns,
    group_skill_rows,
    is_long_skill_entry,
)

_FULL = "全"  # east_asian_width = W，显示宽度 2


def _full(count: int) -> str:
    return _FULL * count


def test_display_width_counts_full_width_as_two():
    assert display_width("Python") == 6
    assert display_width(_FULL) == 2
    assert display_width(f"Python{_FULL}") == 8


def test_is_long_entry_threshold_boundary():
    # 20 个全角字 = 40 半角：不算长（> 40 才判长）。
    assert not is_long_skill_entry(_full(20))
    # 21 个全角字 = 42 半角：判长。
    assert is_long_skill_entry(_full(21))
    # 空串 / 空白不算长。
    assert not is_long_skill_entry("")
    assert not is_long_skill_entry("   ")
    # 阈值常量就是 40 半角单位。
    assert LONG_SKILL_DISPLAY_WIDTH == 40


def test_is_long_entry_any_newline_is_long():
    assert is_long_skill_entry("Python\nReact")
    assert is_long_skill_entry("Python\rReact")
    # 带换行的短文本也判长。
    assert is_long_skill_entry("a\nb")


def test_effective_columns_user_value_wins():
    for value in (1, 2, 3, 4):
        assert effective_skill_columns(value, template="classic") == value
        assert effective_skill_columns(value, template="scholar") == value


def test_effective_columns_defaults_by_template():
    # 未设 / 非法：scholar 默认 3，其余模板流式（None）。
    assert effective_skill_columns(None, template="scholar") == 3
    assert effective_skill_columns(0, template="scholar") == 3
    assert effective_skill_columns(5, template="scholar") == 3
    assert effective_skill_columns(None, template="classic") is None
    assert effective_skill_columns(0, template="modern") is None
    assert effective_skill_columns(None, template="") is None


def _text(entry: str) -> str:
    return entry


def test_group_rows_short_tags_packed_per_row():
    entries = ["A", "B", "C", "D", "E"]
    assert [g.entries for g in group_skill_rows(entries, columns=2, text_of=_text)] == [
        ("A", "B"),
        ("C", "D"),
        ("E",),
    ]
    assert [g.entries for g in group_skill_rows(entries, columns=1, text_of=_text)] == [
        ("A",),
        ("B",),
        ("C",),
        ("D",),
        ("E",),
    ]
    assert [g.entries for g in group_skill_rows(entries, columns=4, text_of=_text)] == [
        ("A", "B", "C", "D"),
        ("E",),
    ]


def test_group_rows_none_columns_keeps_one_tag_group():
    entries = ["A", "B", "C"]
    groups = group_skill_rows(entries, columns=None, text_of=_text)
    assert len(groups) == 1
    assert groups[0].kind == "tags"
    assert groups[0].entries == ("A", "B", "C")


def test_group_rows_long_entry_takes_its_own_row_and_recounts():
    long_text = _full(21)
    entries = ["A", "B", long_text, "C", "D", "E"]
    groups = group_skill_rows(entries, columns=2, text_of=_text)
    assert [(g.kind, g.entries) for g in groups] == [
        ("tags", ("A", "B")),
        ("long", (long_text,)),
        ("tags", ("C", "D")),
        ("tags", ("E",)),
    ]


def test_group_rows_long_at_start_and_end():
    long_text = _full(21)
    entries = [long_text, "A", "B", long_text]
    groups = group_skill_rows(entries, columns=2, text_of=_text)
    assert [(g.kind, g.entries) for g in groups] == [
        ("long", (long_text,)),
        ("tags", ("A", "B")),
        ("long", (long_text,)),
    ]


def test_group_rows_skips_blank_entries():
    entries = ["A", "   ", "", "B"]
    groups = group_skill_rows(entries, columns=2, text_of=_text)
    assert groups == [SkillRowGroup(kind="tags", entries=("A", "B"))]


def test_group_rows_keeps_newline_long_even_at_the_edges():
    """分组判定先看原始文本（含首尾换行）：`a\n` 仍判长，不被 strip 成短标签。"""
    groups = group_skill_rows(["A", "带换行\n", "B"], columns=2, text_of=_text)
    assert [g.kind for g in groups] == ["tags", "long", "tags"]
    assert groups[0].entries == ("A",)
    assert groups[1].entries == ("带换行\n",)


def test_group_rows_preserves_order_with_mixed_width():
    entries = ["短", "中等标签", _full(21), "React"]
    groups = group_skill_rows(entries, columns=2, text_of=_text)
    kinds = [g.kind for g in groups]
    assert kinds == ["tags", "long", "tags"]
    flat = [e for g in groups for e in g.entries]
    assert flat == entries
