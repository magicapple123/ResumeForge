# SPDX-License-Identifier: Apache-2.0
"""技能包解包与解析的测试。

这一层是导入链路上风险最高的地方：内容完全来自用户提供的压缩包，必须把
zip bomb、路径穿越、非法类型都挡在外面。
"""
import zipfile
from pathlib import Path

import pytest
from app.services.skill_archive import (
    MAX_SKILL_FILES,
    SkillImportError,
    parse_markdown_skill,
    parse_zip_skill,
)

FRONTMATTER = """---
name: 面试模拟官
description: 用户想练面试时使用
---

你是面试官，逐题提问并追问。
"""


def _zip(path: Path, members: dict[str, str | bytes]) -> Path:
    with zipfile.ZipFile(path, "w") as archive:
        for name, content in members.items():
            archive.writestr(name, content)
    return path


def test_single_markdown_imports_as_a_prompt_only_skill(tmp_path):
    target = tmp_path / "面试模拟官.md"
    target.write_text(FRONTMATTER, encoding="utf-8")

    skill = parse_markdown_skill(target)

    assert skill.name == "面试模拟官"
    assert skill.description == "用户想练面试时使用"
    assert "你是面试官" in skill.prompt
    assert skill.files == []


def test_markdown_without_frontmatter_falls_back_to_the_filename(tmp_path):
    target = tmp_path / "简历诊断.md"
    target.write_text("请逐条指出简历里的问题。", encoding="utf-8")

    skill = parse_markdown_skill(target)

    assert skill.name == "简历诊断"
    assert skill.warnings and "文件名" in skill.warnings[0]


def test_markdown_with_an_empty_prompt_is_rejected(tmp_path):
    target = tmp_path / "空的.md"
    target.write_text("---\nname: 空技能\n---\n\n", encoding="utf-8")

    with pytest.raises(SkillImportError, match="提示词是空的"):
        parse_markdown_skill(target)


def test_markdown_that_is_not_utf8_is_rejected(tmp_path):
    target = tmp_path / "乱码.md"
    target.write_bytes(b"\xff\xfe\x00\x00bad")

    with pytest.raises(SkillImportError, match="不是 UTF-8"):
        parse_markdown_skill(target)


def test_zip_imports_prompt_plus_knowledge_files(tmp_path):
    archive = _zip(
        tmp_path / "面试包.zip",
        {
            "SKILL.md": FRONTMATTER,
            "互联网面试常见题型.md": "常见题型包括自我介绍、项目追问。",
            "行为面 STAR 模板.txt": "Situation / Task / Action / Result。",
        },
    )

    skill = parse_zip_skill(archive)

    assert skill.name == "面试模拟官"
    assert "你是面试官" in skill.prompt
    assert [path for path, _ in skill.files] == ["互联网面试常见题型.md", "行为面 STAR 模板.txt"]


def test_zip_needs_an_unambiguous_prompt(tmp_path):
    archive = _zip(
        tmp_path / "两份.md.zip",
        {"一.md": "甲", "二.md": "乙"},
    )

    with pytest.raises(SkillImportError, match="需要有且只有一份提示词"):
        parse_zip_skill(archive)


def test_zip_without_any_prompt_is_rejected(tmp_path):
    archive = _zip(tmp_path / "没有提示词.zip", {"知识.txt": "一些资料"})

    with pytest.raises(SkillImportError, match="需要有且只有一份提示词"):
        parse_zip_skill(archive)


@pytest.mark.parametrize("name", ["../evil.md", "/etc/passwd.md", "sub/../../up.md", "C:evil.md"])
def test_zip_rejects_path_traversal_members(tmp_path, name):
    archive = tmp_path / "穿越.zip"
    with zipfile.ZipFile(archive, "w") as handle:
        handle.writestr("SKILL.md", FRONTMATTER)
        handle.writestr(zipfile.ZipInfo(name), "内容")

    with pytest.raises(SkillImportError, match="越级路径|绝对路径"):
        parse_zip_skill(archive)


def test_non_text_members_are_skipped_instead_of_failing_the_import(tmp_path):
    """#24：图片/可执行文件等二进制**跳过并提示**，不再让整包导入失败（DB 只存文本）。"""
    archive = _zip(
        tmp_path / "带二进制.zip",
        {"SKILL.md": FRONTMATTER, "assets/logo.png": b"\x89PNG\r\n\x1a\n", "run.exe": b"MZ"},
    )

    skill = parse_zip_skill(archive)

    assert skill.name == "面试模拟官"
    assert [path for path, _ in skill.files] == []
    assert any("跳过" in warning and "logo.png" in warning for warning in skill.warnings)


def test_zip_rejects_too_many_members(tmp_path):
    members = {"SKILL.md": FRONTMATTER}
    members.update({f"知识{i}.md": "内容" for i in range(MAX_SKILL_FILES + 5)})

    with pytest.raises(SkillImportError, match="最多包含"):
        parse_zip_skill(_zip(tmp_path / "太多.zip", members))


def test_zip_rejects_a_zip_bomb(tmp_path):
    """一个解压后极大的成员必须被挡下，而不是读进内存。"""
    archive = tmp_path / "bomb.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as handle:
        handle.writestr("SKILL.md", FRONTMATTER)
        handle.writestr("巨大.md", "0" * 2_000_000)

    with pytest.raises(SkillImportError, match="过大"):
        parse_zip_skill(archive)


def test_zip_rejects_an_encrypted_member(tmp_path):
    """加密成员读不出内容，应当明确拒绝而不是解出乱码。"""
    archive = _zip(tmp_path / "加密.zip", {"SKILL.md": FRONTMATTER, "秘密.md": "内容"})
    raw = bytearray(archive.read_bytes())

    # 置上通用位标记的加密位（本地文件头偏移 6、中央目录偏移 8）。
    local = raw.find(b"PK\x03\x04")
    central = raw.find(b"PK\x01\x02")
    assert local >= 0 and central >= 0
    raw[local + 6] |= 0x1
    raw[central + 8] |= 0x1
    archive.write_bytes(bytes(raw))

    with pytest.raises(SkillImportError, match="加密文件"):
        parse_zip_skill(archive)


def test_broken_archive_is_rejected(tmp_path):
    broken = tmp_path / "坏.zip"
    broken.write_bytes(b"not a zip at all")

    with pytest.raises(SkillImportError, match="不是有效的压缩文件"):
        parse_zip_skill(broken)


def test_overlong_name_is_rejected(tmp_path):
    target = tmp_path / "长名.md"
    target.write_text(f"---\nname: {'长' * 100}\n---\n\n内容", encoding="utf-8")

    with pytest.raises(SkillImportError, match="名称不能超过"):
        parse_markdown_skill(target)


# ---------------------------------------------------------------------------
# #24 Agent Skills 标准包：目录结构、scripts 只存不执行、二进制跳过
# ---------------------------------------------------------------------------

STANDARD_PACK = {
    "pdf-extract/SKILL.md": (
        "---\n"
        "name: pdf-extract\n"
        "description: 从 PDF 里抽取文本\n"
        "license: Apache-2.0\n"
        "allowed-tools: [Read, Bash]\n"
        "---\n\n"
        "按以下步骤抽取文本。\n"
    ),
    "pdf-extract/references/notes.md": "注意事项：先确认加密状态。",
    "pdf-extract/assets/template.yaml": "title: 模板\n",
    "pdf-extract/scripts/extract.py": "print('只存不执行')\n",
}


def test_a_standard_pack_keeps_its_directories_and_flags_scripts(tmp_path):
    """#24 核心：标准包要能进来，目录结构保留（两层），脚本收下但不执行。"""
    skill = parse_zip_skill(_zip(tmp_path / "pdf-extract.zip", STANDARD_PACK))

    paths = [path for path, _ in skill.files]
    assert paths == ["references/notes.md", "assets/template.yaml", "scripts/extract.py"]
    assert skill.name == "pdf-extract"
    assert skill.license == "Apache-2.0"
    assert skill.script_paths == ["scripts/extract.py"]
    assert any("不会执行" in warning for warning in skill.warnings)
    # 顶层目录被剥掉，且不留二进制占位行
    assert not any(path.startswith("pdf-extract/") for path in paths)


def test_the_same_basename_in_two_directories_stays_two_records(tmp_path):
    """旧实现只留 basename，`references/a.md` 与 `assets/a.md` 会撞成两条同名记录。"""
    skill = parse_zip_skill(
        _zip(
            tmp_path / "撞名.zip",
            {
                "SKILL.md": FRONTMATTER,
                "references/a.md": "参考",
                "assets/a.md": "素材",
            },
        )
    )

    assert [path for path, _ in skill.files] == ["references/a.md", "assets/a.md"]
    assert dict(skill.files)["references/a.md"] == "参考"


def test_a_description_block_scalar_is_parsed(tmp_path):
    """`description: |` 是标准包最常见的写法；旧实现会解析成垃圾（只认 key: value）。"""
    skill = parse_zip_skill(
        _zip(
            tmp_path / "块标量.zip",
            {
                "SKILL.md": (
                    "---\n"
                    "name: 块标量技能\n"
                    "description: |\n"
                    "  第一行说明\n"
                    "  第二行说明\n"
                    "---\n\n正文。\n"
                ),
            },
        )
    )

    assert "第一行说明" in skill.description
    assert "第二行说明" in skill.description


def test_nested_metadata_does_not_override_the_real_name(tmp_path):
    """`metadata:` 是嵌套映射，不能污染顶层 name/description。"""
    skill = parse_zip_skill(
        _zip(
            tmp_path / "嵌套.zip",
            {
                "SKILL.md": (
                    "---\n"
                    "name: 真正的名称\n"
                    "description: 真正的说明\n"
                    "metadata:\n"
                    "  name: 嵌套里的名称\n"
                    "  author: 某人\n"
                    "---\n\n正文。\n"
                ),
            },
        )
    )

    assert skill.name == "真正的名称"
    assert skill.description == "真正的说明"


def test_a_pack_deeper_than_four_levels_is_rejected(tmp_path):
    archive = _zip(
        tmp_path / "太深.zip",
        {"SKILL.md": FRONTMATTER, "references/a/b/c/x.md": "内容"},
    )

    with pytest.raises(SkillImportError, match="层级太深"):
        parse_zip_skill(archive)


def test_a_pack_within_four_levels_is_accepted(tmp_path):
    archive = _zip(
        tmp_path / "四层.zip",
        {"SKILL.md": FRONTMATTER, "references/deep/x.md": "内容"},
    )

    skill = parse_zip_skill(archive)
    assert skill.files == [("references/deep/x.md", "内容")]


def test_a_name_that_disagrees_with_the_directory_is_reported(tmp_path):
    """名称与目录不同名时只提示、不改名：回退成目录名会丢掉作者写的名字。"""
    skill = parse_zip_skill(
        _zip(
            tmp_path / "不同名.zip",
            {"pdf-extract/SKILL.md": FRONTMATTER},
        )
    )

    assert skill.name == "面试模拟官"
    assert any("不一致" in warning for warning in skill.warnings)
