# SPDX-License-Identifier: Apache-2.0
"""求职邮件同步调度的启动/停止门面（application.py 的 lifespan 调用）。

单独成文件的两个原因：

1. application.py 已贴近 500 行生产代码预算，把 10 余行 try/except 抬进来会越线；
2. 调度实现属于 services/mail（可替换），启动失败**绝不能阻断应用启动**——这里
   统一吞掉并记日志，lifespan 只留一行调用。

start 会在后台线程里先补一次启动同步，再按用户配置的间隔（0/1/5/15 分钟）调度；
stop 幂等，必须在进程退出前调用以释放数据库会话与网络连接。
"""

from __future__ import annotations

import logging

logger = logging.getLogger(__name__)


def start_mail_sync_scheduler() -> None:
    try:
        from .mail import scheduler as mail_sync_scheduler

        mail_sync_scheduler.start_scheduler()
    except Exception:  # noqa: BLE001 - 同步调度失败不阻断启动
        logger.warning("邮件同步调度启动失败", exc_info=True)


def stop_mail_sync_scheduler() -> None:
    try:
        from .mail import scheduler as mail_sync_scheduler

        mail_sync_scheduler.stop_scheduler()
    except Exception:  # noqa: BLE001 - 退出路径必须继续清理其它资源
        logger.warning("停止邮件同步调度失败", exc_info=True)
