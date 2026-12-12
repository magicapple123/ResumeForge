"""守卫：仓库根目录只放产品级文件，过程文档一律不得落在根上。

## 为什么单独立这一条

2026-12-12 的实况：仓库根目录躺着 5 份实施期材料——`交接任务书-2026-12-12.md`、
`简历通问题清单.md`、`给执行agent的提示词.md`、`建立简历通问题清单.miora` 及其
`-1` 重复产物。它们全部**未被 git 跟踪**，其中 4 份还**未被忽略**，于是长期挂在
`git status` 的输出里。危险在于：任何一次 `git add -A`（本仓历史上多次出现）
就会把内部讨论、个人信息、任务书一起提交进公开仓库，随后 clone、zip、Release、
PR diff 全都带上；事后清理要改写 Git 历史。

根因不是"忘了写 .gitignore"，而是 `.gitignore` 当时用的是**逐个文件名**的清单
（`/简历通问题清单.md`、`/邮件中心Agent提示词.md` …）——换个名字、加个 `-1`
后缀、或是一份 `.miora`，规则就漏了。所以这里同时守两件事：

1. **结果**：根层不允许存在"未跟踪且未被忽略"的文件或目录（`test_root_has_no_untracked_entries`）。
   这一条与文件名、扩展名无关，新起什么名字都会被拦住。
2. **制度**：`.gitignore` 必须保持**根目录白名单**形态（`.md` / `.html` / 思维导图默认
   忽略，只放行产品文档）。否则有人为了"让 `git status` 干净"把规则删掉，
   第 1 条也会跟着变成永远绿的空转。

## 反证（docs/verification-playbook.md §3.2）

新增守卫必须能证明自己没有"正则失效 → 恒绿"。`test_gitignore_really_ignores_process_doc_names`
用真实踩过坑的文件名（含中文、含 `-1` 后缀、含 `.miora`）去问 Git"这个会被忽略吗"，
答案是"不会"就红。`test_whitelisted_root_docs_exist_and_are_tracked` 反向钉住另一头：
白名单里放行的名字必须真的存在且真的在版本库里，防止白名单退化成一份无人核对的
空头支票。
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
GITIGNORE = REPO_ROOT / ".gitignore"

# 根目录允许出现的产品文档（与 .gitignore 的 `!/...` 放行清单互为镜像）。
# 出现"未跟踪且未忽略"的根层条目时，测试会把实际名字打出来，不用猜。
ROOT_DOC_WHITELIST = (
    "AGENTS.md",
    "CHANGELOG.md",
    "CLAUDE.md",
    "CODE_OF_CONDUCT.md",
    "CODE_OF_CONDUCT.zh-CN.md",
    "CONTRIBUTING.md",
    "CONTRIBUTING.zh-CN.md",
    "README.md",
    "README.zh-CN.md",
    "SECURITY.md",
    "SECURITY.zh-CN.md",
    "THIRD_PARTY_NOTICES.md",
)


def _git(*args: str, stdin: bytes | None = None) -> str:
    return subprocess.run(
        ["git", *args],
        cwd=REPO_ROOT,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
        input=stdin.decode("utf-8") if stdin is not None else None,
    ).stdout


def _is_ignored(name: str) -> bool:
    """问 Git：这个路径会被忽略吗？

    ``--no-index`` 让它只按规则判定，不看该路径是否已被跟踪；这样即使某个探针名
    恰好有同名跟踪文件，测的仍然是"规则本身"。
    路径经 stdin 以 UTF-8 传入，避免 Windows 下命令行参数的中文编码问题。
    """
    proc = subprocess.run(
        ["git", "check-ignore", "--no-index", "--stdin"],
        cwd=REPO_ROOT,
        input=name.encode("utf-8"),
        capture_output=True,
        check=False,
    )
    return proc.returncode == 0


def _root_level_untracked() -> list[str]:
    """根层（不含子目录内）未被跟踪、也未被忽略的条目。"""
    out = _git("ls-files", "--others", "--exclude-standard", "--directory")
    names = []
    for line in out.splitlines():
        name = line.strip()
        if not name:
            continue
        # `--directory` 把整棵未跟踪目录折叠成 `xxx/`，去掉尾斜杠后再判断层级
        stripped = name.rstrip("/")
        if not stripped or "/" in stripped:
            continue
        names.append(stripped)
    return sorted(set(names))


def _require_git() -> None:
    if not (REPO_ROOT / ".git").exists():
        pytest.skip("不在 Git 工作区内（源码包 / 归档拷贝），无法判定跟踪状态")


def test_root_has_no_untracked_entries() -> None:
    """根目录不许有"未跟踪且未忽略"的东西——这才是会被 `git add -A` 带走的。"""
    _require_git()
    dirty = _root_level_untracked()
    assert dirty == [], (
        "仓库根目录出现了未跟踪且未被忽略的条目，它们会一直挂在 `git status` 里，"
        "下一次 `git add -A` 就会进公开仓库：\n  - "
        + "\n  - ".join(dirty)
        + "\n\n处置：过程文档（任务书 / 问题清单 / Agent 提示词 / 思维导图）移到 "
        "`runtime/archive-root-docs/<日期>/`（runtime/ 已被忽略）；"
        "确实属于产品级的根文档，再去 `.gitignore` 的根目录白名单里显式加一行 `!/...`。"
    )


def test_gitignore_keeps_the_root_whitelist_shape() -> None:
    """制度守卫：白名单规则本身不许被删掉。

    只守结果（上一条）不够：有人嫌 `git status` 吵，把 `/*.md` 删了，下一条会立刻
    变回"永远绿"。这里钉住"规则必须存在"，也钉住放行清单必须覆盖 ROOT_DOC_WHITELIST。
    """
    assert GITIGNORE.is_file(), "仓库根的 .gitignore 不见了"
    text = GITIGNORE.read_text(encoding="utf-8")

    for rule in ("/*.md", "/*.html", "/*.miora"):
        assert rule in text, (
            f".gitignore 缺少根目录白名单规则 `{rule}`。"
            "根目录只允许产品文档，其余一律默认忽略——这条规则是防止"
            "实施期材料被 `git add -A` 带进公开仓库的第一道闸，不要删除。"
        )

    missing = [name for name in ROOT_DOC_WHITELIST if f"!/{name}" not in text]
    assert missing == [], (
        "以下产品文档没有被 .gitignore 白名单放行，会被 `/*.md` 一并忽略：\n  - "
        + "\n  - ".join(missing)
    )


@pytest.mark.parametrize(
    "probe",
    [
        # 真实踩过坑的名字
        "给执行agent的提示词.md",
        "简历通问题清单.md",
        "交接任务书-2026-12-12.md",
        "建立简历通问题清单.miora",
        "建立简历通问题清单-1.miora",
        # 换个名字 / 换个日期 / 换个导图工具，同样不能漏
        "简历通问题清单-2.md",
        "交接任务书-2027-01-01.md",
        "实施报告-最终版.md",
        "界面原型.html",
        "需求脑图.xmind",
    ],
)
def test_gitignore_really_ignores_process_doc_names(probe: str) -> None:
    """反证：这些名字必须被判为"忽略"，否则白名单是纸糊的。"""
    assert REPO_ROOT.joinpath(probe).suffix, "探针必须带扩展名"
    assert _is_ignored(probe), (
        f"`{probe}` 没有被忽略——根目录白名单（`/*.md` / `/*.html` / `/*.miora` 等）"
        "已经失效，过程文档会重新变成可提交状态。"
    )


def test_whitelisted_root_docs_exist_and_are_tracked() -> None:
    """白名单里放行的名字必须真的在版本库里，否则就是没人核对的空头支票。"""
    _require_git()
    tracked = set(_git("ls-files").splitlines())
    unreachable = [name for name in ROOT_DOC_WHITELIST if name not in tracked]
    assert unreachable == [], (
        "白名单放行了这些根目录文档，但它们并不在版本库里（拼错 / 已删除未清理）：\n  - "
        + "\n  - ".join(unreachable)
    )
