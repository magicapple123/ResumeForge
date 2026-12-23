# SPDX-License-Identifier: Apache-2.0
"""网申登录态的**逐站点**口径（F07）：清单派生、逐站点检测、判定与缓存。

为什么要从 `login_status` 拆出来：站点这件事有自己的一组常量（上限、URL 特征、英文登录词）
与一条独立的探测链（`open_url` → 等页面就绪 → 读三样证据），与"三个来源"的 KV 结构不是同一层。
拆开后两边都在 500 行预算内，`login_status` 仍是面板的唯一入口。

**零迁移**：清单来自既有的 `web_form_fill_record` 与 `web_form_url_history`，状态存
`AppSetting` 的 `login_status.webform_site.<host>`。新增站点不需要登记任何东西。

三条与 `login_status` 同源的硬约束：

1. **只读缓存**：清单接口绝不触发检测（浏览器类会弹窗）。
2. **`unknown` 不写成 `expired`**：英文 ATS 可能长期"无法判断"，这是不误报的代价。
3. **host 必须命中服务端派生的清单**：不接受前端传任意 URL。
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any
from urllib.parse import urlsplit

from sqlalchemy.orm import Session

from .login_status import (
    LoginStatusValue,
    _host_of,
    _now,
    _parse_status_record,
    _read_setting,
    _take_cooldown,
    _write_setting,
    judge_probe_state,
    read_account_note,
)
from .login_status_probe import page_failure, read_probe_state
from .sites.login_markers import has_site_rule, marker_ok_for, marker_script_for

#: 一个 host 一行状态；值里带 `probe_url`（仅展示 / 重登用）与规则版本。
_SITE_STATUS_KEY = "login_status.webform_site.{host}"

#: 站点判定规则版本：登记规则 / 受限页路径变化时 bumped，旧缓存据此作废。
SITE_RULE_VERSION = "1"

#: 未登记站点的 ``unknown`` 原因：fail-closed，能识别未登录，但不能凭公开页判已登录。
UNREGISTERED_SITE_DETAIL = (
    "该站点暂未配置登录后才可见的探测页，无法确认是否已登录（能识别未登录）"
)

#: host → **登录后才可见**的受限页相对路径。
#:
#: 只收"①无痕访问必跳登录 ②已登录能出内容"两条都成立的站点（证据见
#: `deliverables/execution/evidence/I-29/sites.md`）。**不要猜 URL**：猜错会把
#: "页面不存在"误判成"已失效"，比不检测更糟。留空 = 走回退，回退最多 `unknown`。
GATED_PROBE: dict[str, str] = {
    "jobs.bytedance.com": "/campus/position/application",
}

# A working application page has a record heading or an explicit empty record state.
_APPLICATION_MARKERS = (
    "投递记录",
    "应聘记录",
    "申请记录",
    "我的投递",
    "application history",
    "my applications",
)


def _site_label(title: str, host: str) -> str:
    return (str(title or "").strip() or host)[:80]


def webform_sites(db: Session) -> list[dict[str, Any]]:
    """按 host 去重出网申站点清单（ISSUE-008 D：全部展示，不再按 12 个截断）。

    两张表合并：`WebFormFillRecord`（真的填过，带页面标题）与 `WebFormUrlHistory`
    （打开过）。显示名优先 `page_title`，探测 URL 优先最新填充记录；按最近使用排序。
    """
    from .webform import history as webform_history
    from .webform import url_history

    candidates: dict[str, dict[str, Any]] = {}

    def entry(host: str) -> dict[str, Any]:
        return candidates.setdefault(
            host, {"host": host, "label": "", "probe_url": "", "latest": None, "title": ""}
        )

    # 填充记录按时间倒序：第一条即该 host 最近一次填充（探测 URL 取它）。
    for record in webform_history.list_records(db, limit=webform_history.MAX_LIST_LIMIT):
        host = _host_of(record.url)
        if not host:
            continue
        item = entry(host)
        if not item["probe_url"]:
            item["probe_url"] = record.url
            item["title"] = record.page_title
            item["latest"] = record.created_at
    for row in url_history.list_urls(db):
        host = _host_of(row.url)
        if not host:
            continue
        item = entry(host)
        if not item["probe_url"]:
            item["probe_url"] = row.url
            item["title"] = row.title
        if item["latest"] is None or row.last_used_at > item["latest"]:
            item["latest"] = row.last_used_at

    ordered = sorted(candidates.values(), key=lambda item: item["latest"] or datetime.min)
    ordered.reverse()
    sites: list[dict[str, Any]] = []
    for item in ordered:
        host = item["host"]
        sites.append(
            {
                "host": host,
                "label": _site_label(item["title"], host),
                "probe_url": item["probe_url"],
                # 账号备注（原条目 8 A1）：按 host 存的用户手写文本，空串 = 未填写。
                "account": read_account_note(db, host),
                **_read_site_status(db, host, item["probe_url"]),
            }
        )
    return sites


def aggregate_sites(sites: list[dict[str, Any]]) -> dict[str, Any]:
    """父行状态由站点聚合：`logged-out` > `expired` > 全 `ok` > `unknown`。

    未登录必须压过"已失效"；detail 必须同时报出未检测数（ISSUE-008 C），
    否则父行只剩"正常/未登录"，容易被读成"其余全挂了"。
    """
    statuses = [site["status"] for site in sites]
    if "logged-out" in statuses:
        status: LoginStatusValue = "logged-out"
    elif "expired" in statuses:
        status = "expired"
    elif statuses and all(value == "ok" for value in statuses):
        status = "ok"
    else:
        status = "unknown"
    ok_count = sum(1 for value in statuses if value == "ok")
    out_count = sum(1 for value in statuses if value == "logged-out")
    unchecked_count = sum(1 for value in statuses if value in ("unknown", "unchecked"))
    detail = f"{len(sites)} 个站点 · {ok_count} 正常"
    if out_count:
        detail += f" · {out_count} 未登录"
    if unchecked_count:
        detail += f" · {unchecked_count} 未检测"
    checked = [str(site["checked_at"]) for site in sites if site["checked_at"]]
    return {
        "status": status,
        "checked_at": max(checked) if checked else "",
        "detail": detail,
    }


def webform_sites_payload(db: Session) -> dict[str, Any]:
    """清单 + 截断信息（ISSUE-008 D：全量展示，`truncated` 恒 0，字段保留兼容）。"""
    sites = webform_sites(db)
    total = len(_all_webform_hosts(db))
    return {"items": sites, "total": total, "truncated": 0}


def _all_webform_hosts(db: Session) -> set[str]:
    from .webform import history as webform_history
    from .webform import url_history

    hosts = {
        _host_of(row.url)
        for row in webform_history.list_records(db, limit=webform_history.MAX_LIST_LIMIT)
    }
    hosts.update(_host_of(row.url) for row in url_history.list_urls(db))
    return {host for host in hosts if host}


def site_probe_url(db: Session) -> str:
    """父行的探测地址（"重新登录"用）：清单里最新那个站点的地址。"""
    sites = webform_sites(db)
    return sites[0]["probe_url"] if sites else ""


def _site_status_key(host: str) -> str:
    return _SITE_STATUS_KEY.format(host=host)


def _read_site_status(db: Session, host: str, probe: str) -> dict[str, Any]:
    """按 host 读缓存：同一 host 换岗位链接不清空（ISSUE-008 B）。

    只在规则版本变化时作废；旧记录无 `probe_url` 也不再误清。`probe_url` 仅作展示 /
    重新登录用，不参与状态比对。
    """
    raw = _read_setting(db, _site_status_key(host))
    try:
        parsed = json.loads(raw) if raw else None
    except ValueError:
        parsed = None
    if isinstance(parsed, dict) and parsed.get("rule") and str(parsed["rule"]) != SITE_RULE_VERSION:
        return {"status": "unchecked", "checked_at": "", "detail": "探测规则已更新，请重新检测"}
    return _parse_status_record(
        raw,
        current_probe_url=probe,
        reset_legacy=False,
        invalidate_on_url_change=False,
    )


def _save_site_status(
    db: Session, host: str, status: LoginStatusValue, detail: str, probe: str
) -> dict[str, Any]:
    payload = {
        "status": status,
        "checked_at": _now(),
        "detail": detail,
        "probe_url": probe,
        "rule": SITE_RULE_VERSION,
    }
    _write_setting(db, _site_status_key(host), json.dumps(payload, ensure_ascii=False))
    db.commit()
    return payload


def _judge_site(state: dict[str, Any], host: str = "") -> tuple[LoginStatusValue, str]:
    """站点判定＝通用 ``_judge`` 叠加站点专属可见标记（ISSUE-008 A）。

    公开页即使正文完整也不会再给 `ok`：`ok` 只能来自账号标记、站点专属可见标记或
    受限页可访问（见 :func:`_judge_gated_state`）。未登记站点的 ``unknown`` 给一句
    明确原因，不沿用通用的「页面没有账号标记」。
    """
    status, detail = judge_probe_state(state)
    if status == "logged-out":
        return status, detail
    if marker_ok_for(host, state):
        return "ok", "检测到可见账号标记"
    if status == "unknown" and host and not (host in GATED_PROBE or has_site_rule(host)):
        return "unknown", UNREGISTERED_SITE_DETAIL
    return status, detail


def _read_state(db: Session, url: str) -> dict[str, Any] | str:
    """打开 URL 并**等页面真的就绪**再读。

    不能沿用 `_probe_browser` 的"navigate 完立刻 evaluate"：那会读到上一页，静默报 ok。
    这里复用 `open_url` 拿到的 target_id，只读**这个**标签页；等待用 `wait_for_page_state`。
    失败时返回一句人话（str），调用方一律落 `unknown`。
    """
    if not url:
        return "没有可用的探测地址"
    try:
        from .webform import browser as webform_browser

        opened = webform_browser.open_url(db, url)
        target_id = str(opened.get("target_id") or "")
        client = (
            webform_browser.client_for_target(db, target_id)
            if target_id
            else webform_browser.get_browser_manager(db).client()
        )
        host = _host_of(url)
        try:
            restricted = urlsplit(url).path == GATED_PROBE.get(host)
            return read_probe_state(
                client,
                url,
                has_evidence=lambda state: (
                    _judge_gated_state(state, url) if restricted else _judge_site(state, host)
                )[0]
                != "unknown",
                extra_script=marker_script_for(host),
            )
        finally:
            client.close()
    except Exception as error:  # noqa: BLE001 - 起不来就是"无法判断"，不是"已失效"
        return f"浏览器没能打开探测页（{type(error).__name__}）"


def _probe_webform_site(db: Session, url: str) -> tuple[LoginStatusValue, str]:
    """回退路径（未配置受限页）：打开站点入口/岗位页。**最多 `unknown`**。"""
    state = _read_state(db, url)
    if isinstance(state, str):
        return "unknown", state
    return _judge_site(state, _host_of(url))


def _gated_url(probe_url: str, host: str, path: str) -> str:
    """受限页地址：scheme 沿用站点探测地址，**host 必须是站点 host**（不接受任意 URL）。"""
    try:
        parts = urlsplit(str(probe_url or ""))
    except ValueError:
        return ""
    scheme = parts.scheme if parts.scheme in ("http", "https") else "https"
    url = f"{scheme}://{host}{path}"
    return url if _host_of(url) == host else ""


def site_relogin_url(site: dict[str, Any]) -> str:
    path = GATED_PROBE.get(site["host"])
    return _gated_url(site["probe_url"], site["host"], path) if path else site["probe_url"]


def _judge_gated_state(state: dict[str, Any], url: str) -> tuple[LoginStatusValue, str]:
    if failure := page_failure(state):
        return "unknown", failure
    status, detail = _judge_site(state, _host_of(url))
    if status == "logged-out":
        return status, detail
    href = str(state.get("href") or "")
    if _host_of(href) != _host_of(url) or (
        urlsplit(href).path.rstrip("/") != urlsplit(url).path.rstrip("/")
    ):
        return "unknown", "未进入受限投递记录页，请检查跳转后再检测"
    lines = str(state.get("text") or "").casefold().splitlines()
    if any(marker in line for line in lines for marker in _APPLICATION_MARKERS):
        return "ok", "受限页可访问"
    return "unknown", "受限页未显示投递记录，请等页面打开后再检测"


def _probe_gated_site(db: Session, site: dict[str, Any]) -> tuple[LoginStatusValue, str]:
    url = site_relogin_url(site)
    if not url:
        return "unknown", "受限页地址无效"
    state = _read_state(db, url)
    if isinstance(state, str):
        return "unknown", state
    return _judge_gated_state(state, url)


def find_webform_site(db: Session, host: str) -> dict[str, Any] | None:
    wanted = str(host or "").strip().lower()
    return next((site for site in webform_sites(db) if site["host"] == wanted), None)


def check_webform_site(db: Session, host: str) -> dict[str, Any]:
    """检测一个网申站点并写回；host 必须命中服务端派生的清单（不接受任意 URL）。

    配置了受限页的站点优先探测受限页；其余退回岗位页（回退路径最多 `unknown`）。
    """
    site = find_webform_site(db, host)
    if site is None:
        raise KeyError(host)
    _take_cooldown(f"webform_site:{site['host']}")
    if site["host"] in GATED_PROBE:
        status, detail = _probe_gated_site(db, site)
    else:
        status, detail = _probe_webform_site(db, site["probe_url"])
    _save_site_status(db, site["host"], status, detail, site["probe_url"])
    return {**site, **_read_site_status(db, site["host"], site["probe_url"])}


__all__ = [
    "GATED_PROBE",
    "SITE_RULE_VERSION",
    "UNREGISTERED_SITE_DETAIL",
    "aggregate_sites",
    "check_webform_site",
    "find_webform_site",
    "site_probe_url",
    "webform_sites",
    "webform_sites_payload",
]
