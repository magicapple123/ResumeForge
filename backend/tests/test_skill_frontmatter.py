# SPDX-License-Identifier: Apache-2.0
"""frontmatter 解析（手写 YAML 子集）的单元测试。

标准包来自外部，写法比本地手写更野：块标量、嵌套 metadata、行内列表、缺结束标记。
这一层是"标准包能不能吃进来"的第一道关口，所以逐种形态各钉一条。
"""

from app.services.skill_frontmatter import parse_frontmatter


def test_a_document_without_frontmatter_is_returned_untouched():
    meta, body = parse_frontmatter("# 标题\n\n正文内容。")

    assert meta.scalars == {}
    assert meta.warnings == []
    assert body == "# 标题\n\n正文内容。"


def test_simple_scalars_and_body_are_split():
    meta, body = parse_frontmatter("---\nname: demo\ndescription: 说明\n---\n\n正文。\n")

    assert meta.text("name") == "demo"
    assert meta.text("description") == "说明"
    assert body == "正文。\n"


def test_quotes_are_removed_but_inner_hash_is_kept():
    meta, _ = parse_frontmatter('---\nname: demo\nlicense: "Apache-2.0 # not a comment"\n---\n')

    assert meta.text("license") == "Apache-2.0 # not a comment"


def test_a_trailing_comment_is_stripped_from_an_unquoted_value():
    meta, _ = parse_frontmatter("---\nname: demo  # 这是注释\n---\n")

    assert meta.text("name") == "demo"


def test_a_literal_block_keeps_its_line_breaks():
    meta, _ = parse_frontmatter("---\nname: demo\ndescription: |\n  第一行\n  第二行\n---\n")

    assert meta.text("description").splitlines() == ["第一行", "第二行"]


def test_a_folded_block_joins_lines_with_spaces():
    meta, _ = parse_frontmatter("---\nname: demo\ndescription: >\n  第一行\n  第二行\n---\n")

    assert meta.text("description") == "第一行 第二行"


def test_nested_metadata_stays_out_of_the_top_level_scalars():
    meta, _ = parse_frontmatter("---\nname: 真名\nmetadata:\n  name: 嵌套名\n  author: 某人\n---\n")

    assert meta.text("name") == "真名"
    assert meta.nested["metadata"]["name"] == "嵌套名"
    assert meta.nested["metadata"]["author"] == "某人"


def test_dash_lists_are_collected():
    meta, _ = parse_frontmatter("---\nname: demo\nallowed-tools:\n  - Read\n  - Bash\n---\n")

    assert meta.items("allowed-tools") == ["Read", "Bash"]


def test_inline_flow_lists_are_accepted():
    """标准包常写 `allowed-tools: [Read, Bash]`；行内列表不能变成两个带方括号的字符串。"""
    meta, _ = parse_frontmatter("---\nname: demo\nallowed-tools: [Read, Bash]\n---\n")

    assert meta.items("allowed-tools") == ["Read", "Bash"]


def test_an_unterminated_block_is_a_warning_not_a_data_loss():
    """开头 `---` 却缺结束标记：只警告，正文一个字都不能丢。"""
    text = "---\nname: demo\n\n正文没有被吃掉。\n"

    meta, body = parse_frontmatter(text)

    assert meta.scalars == {}
    assert meta.warnings and "结束标记" in meta.warnings[0]
    assert body == text


def test_unknown_and_broken_lines_are_ignored_with_warnings():
    meta, body = parse_frontmatter("---\nname: demo\n  孤儿行\n这不是键值对\n---\n\n正文。\n")

    assert meta.text("name") == "demo"
    assert len(meta.warnings) == 2
    assert body.strip() == "正文。"
