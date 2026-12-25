# SPDX-License-Identifier: Apache-2.0
"""ISSUE-012 回归：会话列表 ``.user-list-content > UL > LI`` 结构的真 JS 执行契约。

旧实现把容器直接子节点当条目，真实 DOM 里整张 ``<ul>``（40 条会话）被当成一条：
候选文本是全表拼接、rect 是整表 7800px 高，点击中心落在视口外、输入框等待超时。

这里用 node + jsdom 跑**同一份**生产脚本（``_user_list_script`` / ``_chat_shell_script``），
在还原真站结构的夹具 DOM 上断言：

1. 条目按 ``li`` 收集，``item_count`` = li 数，不是容器直接子节点数；
2. 公司命中只落到目标 ``li``，候选 rect 是单条尺寸（78px），不是整表高度；
3. 顶部筛选行 ``UL.label-list`` 的 li 被排除；
4. 目标不在已加载列表时 ``match_count = 0``，不点任何条目；
5. 聊天页探针的「会话条目数」同样按 li 计。

缺 node / 前端 jsdom 时 skip（后端 CI 不装前端依赖），与 ``test_webform_scope_jsdom.py``
同一先例。
"""

from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest
from app.services.sites.boss_chat_image import _chat_shell_script
from app.services.sites.boss_conversation_match import _user_list_script

FRONTEND_NODE_MODULES = Path(__file__).resolve().parents[2] / "frontend" / "node_modules"
_JSDOM_MODULE = FRONTEND_NODE_MODULES / "jsdom"

# 真站实测结构（2026-12-24 23:22）：.user-list-content 直接子节点 = 空 UL + 会话 UL +
# 「滚动加载更多」DIV + 空 DIV；会话条目是 li（条目高 78px，列表 clientHeight 967、
# scrollHeight 7842）。夹具另放一个 UL.label-list 顶部筛选行，验证它被排除。
_BASE_PAGE = """
<!doctype html><html><body>
<div class="chat-content">
  <div class="user-list">
    <div class="user-list-content">
      <ul class="label-list"><li>全部</li><li>未读</li></ul>
      <ul></ul>
      <ul id="conv-list"></ul>
      <div class="load-more">滚动加载更多</div>
      <div></div>
    </div>
  </div>
</div>
</body></html>
"""

# 装在页面上的桩：jsdom 不做布局，scrollIntoView / 矩形 / 滚动指标 / innerText 都按夹具给定值返回。
_INSTALL = """
Object.defineProperty(Element.prototype, 'innerText', {
  get() { return this.textContent || ''; },
});
Element.prototype.scrollIntoView = function () {};
Element.prototype.getBoundingClientRect = function () {
  if (this.tagName === 'LI') {
    const conv = document.getElementById('conv-list');
    const all = conv ? [...conv.querySelectorAll('li')] : [...document.querySelectorAll('li')];
    const i = all.indexOf(this);
    return { x: 0, y: i * 78, top: i * 78, left: 0, width: 364, height: 78,
             right: 364, bottom: i * 78 + 78, toJSON: () => ({}) };
  }
  return { x: 0, y: 0, top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0,
           toJSON: () => ({}) };
};
Object.defineProperty(Element.prototype, 'scrollHeight', {
  get() { return this.classList.contains('user-list-content') ? 7842 : 0; },
});
Object.defineProperty(Element.prototype, 'clientHeight', {
  get() { return this.classList.contains('user-list-content') ? 967 : 0; },
});
"""

_RUNNER = """
const { JSDOM } = require(__JSDOM__);
const dom = new JSDOM(__PAGE__, { url: 'https://www.zhipin.com/web/geek/chat',
  runScripts: 'dangerously' });
const w = dom.window;
w.eval(__INSTALL__);
// scenario 只负责构造夹具 DOM；探针脚本在 runner 顶层执行，避免嵌套 eval 的完成值怪癖。
w.eval(__SCENARIO__);
const raw = w.eval(__SCRIPT__);
const out = JSON.parse(raw);
console.log(JSON.stringify(out));
dom.window.close();
"""

# 多轮探针：第 1 轮后执行 __APPEND__ 模拟异步懒加载追加，再跑第 2 轮探针。
_RUNNER_SEQUENCE = """
const { JSDOM } = require(__JSDOM__);
const dom = new JSDOM(__PAGE__, { url: 'https://www.zhipin.com/web/geek/chat',
  runScripts: 'dangerously' });
const w = dom.window;
w.eval(__INSTALL__);
w.eval(__SCENARIO__);
const out = [];
for (let k = 0; k < __PROBES__; k++) {
  if (k === 1 && __APPEND__) { w.eval(__APPEND__); }
  out.push(JSON.parse(w.eval(__SCRIPT__)));
}
console.log(JSON.stringify(out));
dom.window.close();
"""

TOTAL_LI = 40
TARGET_INDEX = 7
TARGET_TEXT = "23:06 示例周主管IM30 HR Director 总监"  # 虚构联系人（夹具匿名化）
OTHER_TEXT = "19:09 刘泽曦 别家科技 HR 在吗"
COMPANY = "IM30"


def _jsdom_available() -> bool:
    return shutil.which("node") is not None and _JSDOM_MODULE.is_dir()


def _run(script: str, scenario: str) -> dict:
    """在新页面上装桩、构造夹具 DOM，再执行探针脚本并取回返回值（脚本返回 JSON 字符串）。"""
    if not _jsdom_available():  # pragma: no cover - 无 node / 缺前端依赖的环境跳过
        pytest.skip("node 或 frontend/node_modules/jsdom 不可用")
    runner = (
        _RUNNER.replace("__JSDOM__", json.dumps(str(_JSDOM_MODULE).replace("\\", "/")))
        .replace("__PAGE__", json.dumps(_BASE_PAGE))
        .replace("__INSTALL__", json.dumps(_INSTALL))
        .replace("__SCENARIO__", json.dumps(scenario))
        .replace("__SCRIPT__", json.dumps(script))
    )
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as fh:
        fh.write(runner)
        path = fh.name
    try:
        proc = subprocess.run(
            ["node", path], capture_output=True, text=True, timeout=60, encoding="utf-8"
        )
    finally:
        Path(path).unlink(missing_ok=True)
    assert proc.returncode == 0, f"jsdom 执行失败：{proc.stderr[:800]}"
    return json.loads(proc.stdout.strip())


def _run_sequence(
    script: str, scenario: str, *, append: str | None = None, probes: int = 2
) -> list[dict]:
    """多轮探针：返回每一轮的状态 dict 列表；``append`` 在第 2 轮前执行（模拟异步追加）。"""
    if not _jsdom_available():  # pragma: no cover - 无 node / 缺前端依赖的环境跳过
        pytest.skip("node 或 frontend/node_modules/jsdom 不可用")
    runner = (
        _RUNNER_SEQUENCE.replace("__JSDOM__", json.dumps(str(_JSDOM_MODULE).replace("\\", "/")))
        .replace("__PAGE__", json.dumps(_BASE_PAGE))
        .replace("__INSTALL__", json.dumps(_INSTALL))
        .replace("__SCENARIO__", json.dumps(scenario))
        .replace("__APPEND__", json.dumps(append or ""))
        .replace("__PROBES__", str(probes))
        .replace("__SCRIPT__", json.dumps(script))
    )
    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as fh:
        fh.write(runner)
        path = fh.name
    try:
        proc = subprocess.run(
            ["node", path], capture_output=True, text=True, timeout=60, encoding="utf-8"
        )
    finally:
        Path(path).unlink(missing_ok=True)
    assert proc.returncode == 0, f"jsdom 执行失败：{proc.stderr[:800]}"
    return json.loads(proc.stdout.strip())


def _build_list_scenario(*, target_present: bool) -> str:
    """构造 40 条 li（第 ``TARGET_INDEX`` 条放目标公司），再跑选会话探针。

    只构造夹具 DOM；探针脚本由 runner 顶层执行。
    """
    lines = []
    for i in range(TOTAL_LI):
        text = TARGET_TEXT if target_present and i == TARGET_INDEX else OTHER_TEXT
        lines.append(
            f"const li{i} = document.createElement('li');"
            f"li{i}.textContent = {json.dumps(text)};"
            f"list.appendChild(li{i});"
        )
    body = "\n".join(lines)
    return f"(() => {{\n  const list = document.getElementById('conv-list');\n  {body}\n}})()"


def test_list_collects_li_not_the_whole_ul_and_matches_single_entry() -> None:
    """目标 li 命中：item_count = 40，候选只有一条，rect 是单条 78px 高。"""
    state = _run(_user_list_script(COMPANY), _build_list_scenario(target_present=True))

    assert state["item_count"] == TOTAL_LI, state
    assert state["match_count"] == 1, state
    (candidate,) = state["candidates"]
    assert candidate["rect"] is not None
    # 旧实现整表 rect 高 7800；这里必须是单条 78px、中心落在该条中部。
    assert candidate["rect"]["height"] == 78
    assert candidate["rect"]["width"] == 364
    assert candidate["rect"]["y"] == TARGET_INDEX * 78 + 39
    assert candidate["rect"]["x"] == 182
    assert "IM30" in candidate["text"]
    # 滚动指标带出（懒加载诊断用），不是整表 7842 被当成条目高度。
    assert state["scroll_height"] == 7842
    assert state["client_height"] == 967
    # 顶部筛选行的 li 不进样本。
    assert "全部" not in state["samples"]
    assert "未读" not in state["samples"]


def test_missing_target_reports_zero_candidates_without_clicking_anything() -> None:
    """目标不在已加载的 40 条里：零候选，脚本不产生可点坐标（点击由 Python 侧兜底判失败）。"""
    state = _run(_user_list_script(COMPANY), _build_list_scenario(target_present=False))

    assert state["item_count"] == TOTAL_LI
    assert state["match_count"] == 0
    assert state["candidates"] == []


def test_chat_shell_probe_counts_li_not_direct_children() -> None:
    """``_probe_chat_shell`` 的会话条目数按 li 计：整表 UL/加载更多 DIV 不算条目。"""
    state = _run(_chat_shell_script(), _build_list_scenario(target_present=False))

    assert state["list_items"] == TOTAL_LI


def _build_list_with_empty_items_scenario() -> str:
    """40 条有文本的会话 li + 3 条空文本 li（真站重渲染瞬间的占位/分隔行）。"""
    scenario = _build_list_scenario(target_present=True)
    empties = "\n".join(
        f"const e{i} = document.createElement('li');list.appendChild(e{i});" for i in range(3)
    )
    return scenario.replace(
        "  const list = document.getElementById('conv-list');",
        f"  const list = document.getElementById('conv-list');\n  {empties}",
    )


def test_empty_text_li_is_ignored_by_both_probes() -> None:
    """存在空文本 li 时：选会话探针的 ``item_count`` 与聊天页探针的 ``list_items`` 同口径。

    反证：旧 ``_chat_shell_script`` 不排除空文本 li，会多数 3 条（43 ≠ 40），
    导致诊断里的「会话条目数」和选择器口径对不上。
    """
    scenario = _build_list_with_empty_items_scenario()
    list_state = _run(_user_list_script(COMPANY), scenario)
    shell_state = _run(_chat_shell_script(), scenario)

    assert list_state["item_count"] == TOTAL_LI
    assert shell_state["list_items"] == TOTAL_LI
    assert shell_state["list_items"] == list_state["item_count"]


# 第二批追加的目标条目在全局列表里的下标（40 条初始 + 第二批第 5 条）。
APPEND_TARGET_INDEX = TOTAL_LI + 5


def _build_append_scenario() -> str:
    """模拟异步懒加载：向列表再追加 40 条，第 5 条是目标公司会话。"""
    lines = []
    for i in range(40):
        text = TARGET_TEXT if i == 5 else OTHER_TEXT
        lines.append(
            f"const li{i} = document.createElement('li');"
            f"li{i}.textContent = {json.dumps(text)};"
            f"list.appendChild(li{i});"
        )
    body = "\n".join(lines)
    return f"(() => {{\n  const list = document.getElementById('conv-list');\n  {body}\n}})()"


def test_target_appended_after_first_probe_matches_on_second_probe() -> None:
    """首轮只看到初始 40 条且未到底；异步追加后次轮探针命中正确 li，rect 仍是单条尺寸。"""
    states = _run_sequence(
        _user_list_script(COMPANY),
        _build_list_scenario(target_present=False),
        append=_build_append_scenario(),
    )

    assert len(states) == 2
    first, second = states
    assert first["item_count"] == TOTAL_LI
    assert first["match_count"] == 0
    assert first["at_bottom"] is False
    assert second["item_count"] == TOTAL_LI + 40
    assert second["match_count"] == 1
    (candidate,) = second["candidates"]
    assert candidate["rect"] is not None
    assert candidate["rect"]["height"] == 78
    assert candidate["rect"]["y"] == APPEND_TARGET_INDEX * 78 + 39
