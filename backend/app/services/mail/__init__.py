# SPDX-License-Identifier: Apache-2.0
"""求职邮件中心服务层。

分层：

- `provider/`：IMAP/SMTP 协议适配与 OAuth（标准库 imaplib/smtplib，不新增依赖）；
- `mime.py` / `html_sanitize.py`：RFC822 解析与安全 HTML；
- `sync.py` / `sync_store.py` / `thread_merge.py`：增量同步、删除对账、会话归并；
- `recognition.py`：求职识别（只写识别/视图字段，绝不写进度/提醒）；
- `attachments.py` / `cache.py` / `delivery.py` / `send.py`：附件解析、发送与投递账本；
- `accounts.py` / `secrets.py` / `settings.py` / `scheduler.py`：账户、安全存储、设置与调度。

本包不 import `services/mail_ai`：AI 分类由 API 层以 callable 注入，避免循环依赖。
"""

__all__ = []
