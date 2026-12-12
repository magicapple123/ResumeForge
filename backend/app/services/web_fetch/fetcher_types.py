# SPDX-License-Identifier: Apache-2.0
"""抓取任务的数据形状与预算常量。

从 `fetcher` 拆出，避免编排文件顶到 500 行预算；`fetcher` 继续转出这些名字，旧导入路径不变。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .http_engine import MAX_RESPONSE_BYTES

#: 单任务最多抓多少个页面（列表 1 页 + 详情 N 页都算进来）。
MAX_PAGES_PER_TASK = 10
#: 同域请求最小间隔（秒）。
SAME_HOST_INTERVAL_SECONDS = 2.0


@dataclass(frozen=True)
class FetchConfig:
    """一次抓取任务的预算与引擎选择。"""

    engine: str = "auto"
    timeout: float = 5.0
    max_bytes: int = MAX_RESPONSE_BYTES
    max_pages: int = MAX_PAGES_PER_TASK
    min_interval: float = SAME_HOST_INTERVAL_SECONDS


@dataclass(frozen=True)
class FetchedPage:
    """统一后的页面快照（两个引擎的产出都收敛成这个形状）。"""

    url: str
    status_code: int
    content_type: str
    #: 人可读正文：HTML 是可见文本，JSON 是原文（由抽取层再解析）。
    text: str
    engine: str
    #: 抓取日（YYYY-MM-DD）：相对日期（3天前/昨天）换算的基准，也是预览里的标注依据。
    fetched_on: str
    html: str = ""
    json_payloads: list[Any] = field(default_factory=list)
    #: 是否经代理抓取（T03）。**三态**：True/False 只由 http 档给出；browser 与
    #: deepseek 档恒为 None——它们在别的进程/服务端出网，这里没有资格替它们断言。
    via_proxy: bool | None = None
    #: 这一页是否读到了**可核对的岗位证据**（见 ``job_evidence``）。None = 未知（旧调用方）。
    #: 自动模式据此决定是否继续尝试下一档；抽取层据此拒绝生成可导入的假行。
    job_evidence: bool | None = None


@dataclass(frozen=True)
class FetchedPages:
    """一次列表抓取的翻页结果（#16 分页）。

    `stop_reason` 四值：`no_next`（页面没有下一页）/ `limit`（达到请求页数或任务
    10 页上限，`truncated=True`）/ `http_error`（某一页抓取失败，保留之前的页）/
    `rejected`（下一页未通过 SSRF 校验，不泄露内网细节）。
    """

    pages: tuple[FetchedPage, ...]
    pages_fetched: int
    truncated: bool
    stop_reason: str
    errors: tuple[str, ...] = ()

    @property
    def first(self) -> FetchedPage | None:
        return self.pages[0] if self.pages else None
