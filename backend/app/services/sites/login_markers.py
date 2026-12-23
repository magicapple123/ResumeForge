# SPDX-License-Identifier: Apache-2.0
"""站点专属可见登录标记的集中注册表（ISSUE-007 / ISSUE-008 共用）。

通用探针只看 ``body.innerText``：现代 ATS / BOSS 的账号信息在头像/用户名头部，
「退出登录」藏在隐藏下拉里，innerText 读不到。这里按 host 登记站点自己的
可见 DOM 探针与谓词；投递浏览器检测、网申站点检测、BOSS 保活三处共用一份脚本，
不各写一份。

fail-closed：选择器失效 / 节点隐藏 / 文本为空 → 标记不命中，退回 ``unknown``，
绝不凭"没看到登录按钮"判已登录。
"""

from __future__ import annotations

from typing import Any

#: BOSS 账号标记脚本：可见的头部用户名链接。
#: 证据（已登录页）：``<li class="nav-figure">
#:   <a href="https://www.zhipin.com/web/geek/recommend" ka="header-username">
#:   <span class="label-text">用户名</span><img 头像></a>``。
#: 判可见性（``getClientRects``）+ 文本非空 + href 指向 ``/web/geek/``；隐藏下拉不算。
_BOSS_MARKER_SCRIPT = """
(() => {
  const nodes = Array.from(document.querySelectorAll('a[ka="header-username"]'));
  const visible = nodes.some((node) => {
    if (!node || !node.getClientRects().length) return false;
    const label = node.querySelector('.label-text') || node;
    const text = ((label && (label.innerText || '')) || '').trim();
    const href = node.getAttribute('href') || '';
    return text.length > 0 && /\\/web\\/geek\\//.test(href);
  });
  return { bossMarker: visible };
})()
"""

#: host → 额外标记探针脚本（空串 = 未登记，只跑通用探针）。
_MARKER_SCRIPTS: dict[str, str] = {
    "www.zhipin.com": _BOSS_MARKER_SCRIPT,
    "zhipin.com": _BOSS_MARKER_SCRIPT,
}


def is_boss_host(host: str) -> bool:
    """是否为 BOSS 系 host（``zhipin.com`` 及其子域）。"""
    return bool(host) and (host == "zhipin.com" or host.endswith(".zhipin.com"))


def marker_script_for(host: str) -> str:
    """该 host 的站点专属标记探针；未登记返回空串（通用探针继续跑）。"""
    if is_boss_host(host):
        return _BOSS_MARKER_SCRIPT
    return _MARKER_SCRIPTS.get(str(host or ""), "")


def marker_ok_for(host: str, state: dict[str, Any]) -> bool:
    """状态里的站点专属标记是否命中。

    fail-closed：字段缺失 / 非真都按未命中处理，不猜已登录。
    """
    if is_boss_host(host):
        return state.get("bossMarker") is True
    return False


def has_site_rule(host: str) -> bool:
    """该 host 是否登记了站点专属标记（受限页路径由调用方另算）。"""
    return bool(host) and (is_boss_host(host) or host in _MARKER_SCRIPTS)


__all__ = [
    "has_site_rule",
    "is_boss_host",
    "marker_ok_for",
    "marker_script_for",
]
