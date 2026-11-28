# SPDX-License-Identifier: Apache-2.0
"""MCP 的地址策略（SSRF 守卫，台账 #28 §2 地址策略）。

## 与 ``page_reader`` / 更新下载的口径**故意不同**

本仓库默认的出网判定（``net_policy.endpoint_class``）把回环地址也当作"非公网"拒绝，
因为"用户粘一个 URL，我们就去抓"的场景里回环地址意味着"打自己的管理接口"。MCP 不是
那个场景：**本地 MCP 服务器就是跑在 ``127.0.0.1:<随机端口>`` 上的**，拒掉回环等于把
本地 stdio 之外的本地 HTTP 服务器全部禁用。

所以这里提供独立入口 :func:`check_server_url`，参数 ``allow_loopback=True``：回环放行、
**私网段仍然拒绝**（``10/8``、``172.16/12``、``192.168/16``、``169.254/16`` 尤其
``169.254.169.254`` 这类云元数据地址、CGNAT ``100.64/10``）。**重定向按跳校验**：
``302`` 到私网必须拒绝，否则一个公网 endpoint 就能把请求引到内网（:func:`check_redirect`）。

## 已知边界（与 ``net_policy`` 模块注释同一份口径）

本模块只看**字面地址与主机名**，不做 DNS 解析，因此不负责 "DNS 解析结果与真实建连地址
是否同一个"（TOCTOU / DNS rebinding）。域名的解析与绑定是 httpx 建连时的行为；要堵这一
层需要自定义 transport 在 connect 时校验对端 IP，属于另一件事，不在这里假装做到了。
"""

from __future__ import annotations

from urllib.parse import urlsplit

from ..net_policy import (
    ADDRESS_INVALID,
    ADDRESS_LINK_LOCAL,
    ADDRESS_LOOPBACK,
    ADDRESS_MULTICAST,
    ADDRESS_PRIVATE,
    ADDRESS_RESERVED,
    ADDRESS_SHARED,
    endpoint_class,
)
from ._types import McpBlockedUrlError

#: 允许的 scheme（MCP 的 HTTP 传输；本地服务也常见 http，公网必须 https 由使用者负责）。
ALLOWED_SCHEMES: tuple[str, ...] = ("http", "https")
#: 单跳 URL 的最大长度（超过这个长度的 URL 只可能是构造出来的畸形输入）。
MAX_URL_LENGTH = 2048
#: 重定向最多跟几跳（与 httpx 的默认值一致；自己跟是为了逐跳校验）。
MAX_REDIRECTS = 3


def _split(url: str) -> tuple[str, str, int | None]:
    """把 URL 拆成 ``(scheme, host, port)``，非法形态抛 :class:`McpBlockedUrlError`。"""
    text = str(url or "").strip()
    if not text:
        raise McpBlockedUrlError("MCP 地址不能为空", reason=ADDRESS_INVALID)
    if len(text) > MAX_URL_LENGTH:
        raise McpBlockedUrlError("MCP 地址过长", reason=ADDRESS_INVALID)
    parts = urlsplit(text)
    scheme = parts.scheme.casefold()
    if scheme not in ALLOWED_SCHEMES:
        raise McpBlockedUrlError("MCP 地址只支持 http/https", reason=ADDRESS_INVALID)
    # 带口令的 URL 会被原样写进日志和数据库；拒绝，让用户改用 header 或不让它出现。
    if parts.username or parts.password:
        raise McpBlockedUrlError("MCP 地址不能包含用户名或口令", reason=ADDRESS_INVALID)
    host = (parts.hostname or "").strip()
    if not host:
        raise McpBlockedUrlError("MCP 地址缺少主机名", reason=ADDRESS_INVALID)
    try:
        port = parts.port
    except ValueError as exc:  # 端口不是数字 / 越界
        raise McpBlockedUrlError("MCP 地址端口非法", reason=ADDRESS_INVALID) from exc
    return scheme, host, port


def is_loopback_host(host: str) -> bool:
    """``host`` 是否属于回环（``localhost`` / ``*.localhost`` / 回环 IP）。"""
    return endpoint_class(host) == ADDRESS_LOOPBACK


def check_server_url(url: str, *, allow_loopback: bool = True) -> str:
    """校验一条 MCP HTTP endpoint，返回去掉首尾空白的地址。

    Raises:
        McpBlockedUrlError: scheme 不对、缺主机、带口令，或主机属于被拒的地址类别。
            ``reason`` 取 ``net_policy`` 的稳定英文键（``private`` / ``link_local`` /
            ``shared`` / ``reserved`` / ``multicast`` / ``invalid``），拒绝回环时是
            ``loopback``。
    """
    text = str(url or "").strip()
    _, host, _ = _split(text)
    reason = endpoint_class(host)
    if reason is None:
        # 普通域名：本层不解析（见模块 docstring 的已知边界）。
        return text
    if reason == ADDRESS_LOOPBACK and allow_loopback:
        return text
    detail = MCP_REASON_MESSAGES.get(reason, MCP_REASON_MESSAGES[ADDRESS_INVALID])
    raise McpBlockedUrlError(f"MCP 地址被拒绝：{detail}", reason=reason)


def check_redirect(target: str, *, allow_loopback: bool = True) -> str:
    """校验重定向目标（与 :func:`check_server_url` 同一条判定，名字分开是为了让调用点
    的意图可读：**跳转也是外部输入**，不能只在第一次请求时校验）。

    相对跳转（``Location: /mcp``）没有主机名，必须由调用方先与原始地址拼成绝对地址再
    调用本函数；未拼合的相对地址会因为缺主机名被拒——这是刻意的 fail-closed。
    """
    return check_server_url(target, allow_loopback=allow_loopback)


#: 拒绝原因 → 面向用户的一句话（键与 ``net_policy`` 一致）。
MCP_REASON_MESSAGES: dict[str, str] = {
    ADDRESS_LOOPBACK: "回环地址未获允许",
    ADDRESS_PRIVATE: "内网地址不允许连接",
    ADDRESS_LINK_LOCAL: "链路本地地址不允许连接（含云元数据地址）",
    ADDRESS_SHARED: "运营商级 NAT 地址段不允许连接",
    ADDRESS_RESERVED: "保留地址不允许连接",
    ADDRESS_MULTICAST: "组播地址不允许连接",
    ADDRESS_INVALID: "地址格式不正确",
}


def describe_rejection(exc: Exception) -> str:
    """把异常翻成一句可展示的原因（``last_error`` 与 API 的 detail 共用同一措辞）。"""
    return getattr(exc, "message", "") or str(exc)


__all__ = [
    "ALLOWED_SCHEMES",
    "MAX_REDIRECTS",
    "MAX_URL_LENGTH",
    "MCP_REASON_MESSAGES",
    "check_redirect",
    "check_server_url",
    "describe_rejection",
    "is_loopback_host",
]
