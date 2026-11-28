# SPDX-License-Identifier: Apache-2.0
"""MCP 的 SSRF 守卫（台账 #28 §2「地址策略」与「守卫与反证」）。

钉四件事：

1. **回环放行**：``http://127.0.0.1:<port>`` / ``localhost`` / ``[::1]`` 是本地 MCP 服务器
   的正常形态，必须能存下来；
2. **私网拒绝**：``169.254.169.254``（云元数据）、``10/8``、``172.16/12``、``192.168/16``、
   CGNAT ``100.64/10`` 一律拒绝，且 ``reason`` 是 ``net_policy`` 的稳定英文键；
3. **重定向逐跳校验**：302 到私网拒绝；需要拼成绝对地址，相对跳转不会被当成"公网"放过；
4. **反证**：把判定打桩成"放行一切"后，同一条私网地址**不再被拒**——证明拦住它的确实是
   这道守卫，而不是别的什么；复原后必须重新变红（并核对文件 SHA256 未被改动）。
"""

from __future__ import annotations

import hashlib
from pathlib import Path

import pytest
from app.services.mcp import ssrf
from app.services.mcp._types import McpBlockedUrlError

LOOPBACK_OK = (
    "http://127.0.0.1:8123/mcp",
    "http://127.0.0.1/mcp",
    "http://localhost:8123/mcp",
    "http://LocalHost/mcp",
    "http://[::1]:8123/mcp",
    "https://mcp.example.com/v1/mcp",
)

PRIVATE_BLOCKED = (
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.5/mcp",
    "http://172.16.4.4/mcp",
    "http://192.168.1.10/mcp",
    "http://100.64.0.9/mcp",
    "http://0.0.0.0/mcp",
)


@pytest.mark.parametrize("url", LOOPBACK_OK)
def test_loopback_and_public_urls_are_accepted(url):
    assert ssrf.check_server_url(url) == url


@pytest.mark.parametrize("url", PRIVATE_BLOCKED)
def test_private_and_metadata_addresses_are_rejected(url):
    with pytest.raises(McpBlockedUrlError) as excinfo:
        ssrf.check_server_url(url)
    assert excinfo.value.reason in {
        "private",
        "link-local",
        "shared-address-space",
        "reserved",
    }
    assert "不允许连接" in excinfo.value.message


def test_loopback_can_be_refused_explicitly():
    """默认放行回环，但入口保留开关：需要更严的口径时不必改实现。"""
    with pytest.raises(McpBlockedUrlError) as excinfo:
        ssrf.check_server_url("http://127.0.0.1:8123/mcp", allow_loopback=False)
    assert excinfo.value.reason == "loopback"


@pytest.mark.parametrize(
    "url",
    (
        "",
        "   ",
        "ftp://example.com/mcp",
        "file:///etc/passwd",
        "http:///mcp",
        "http://user:pass@example.com/mcp",
        "http://example.com:99999/mcp",
        "http://" + "a" * 3000,
    ),
)
def test_malformed_urls_are_rejected(url):
    with pytest.raises(McpBlockedUrlError) as excinfo:
        ssrf.check_server_url(url)
    assert excinfo.value.reason == "invalid"


def test_redirect_to_private_network_is_rejected():
    with pytest.raises(McpBlockedUrlError) as excinfo:
        ssrf.check_redirect("http://169.254.169.254/latest/meta-data/")
    assert excinfo.value.reason == "link-local"


def test_redirect_relative_location_is_not_treated_as_public():
    """相对跳转没有主机名：拼合前的裸串必须被拒（fail-closed，而不是"当公网放过"）。"""
    with pytest.raises(McpBlockedUrlError):
        ssrf.check_redirect("/mcp")


def test_redirect_to_loopback_is_allowed():
    assert ssrf.check_redirect("http://127.0.0.1:9000/mcp") == "http://127.0.0.1:9000/mcp"


def test_rejection_message_is_user_readable():
    with pytest.raises(McpBlockedUrlError) as excinfo:
        ssrf.check_server_url("http://192.168.0.2/mcp")
    assert ssrf.describe_rejection(excinfo.value) == "MCP 地址被拒绝：内网地址不允许连接"


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_guard_is_what_blocks_private_addresses(monkeypatch):
    """**反证**：把地址判定换成"永远是公网"，同一条私网地址就不再被拦截。

    只打桩 :func:`net_policy.endpoint_class`（而不是整个 ``check_server_url``）：要在被测
    路径上换掉**证据来源**，才能说明"拒绝来自这道守卫"；把守卫本身打桩等于换成恒真式。
    """
    source = Path(ssrf.__file__)
    digest_before = _sha256(source)
    target = "http://169.254.169.254/latest/meta-data/"

    monkeypatch.setattr(ssrf, "endpoint_class", lambda host: None)
    # 打桩后"通过"——说明拦住它的是这道守卫，不是别处的偶然。
    assert ssrf.check_server_url(target) == target

    monkeypatch.undo()
    with pytest.raises(McpBlockedUrlError):
        ssrf.check_server_url(target)
    # 反证过程不得改动实现文件（逐字节复原的证据）。
    assert _sha256(source) == digest_before
