# backend/tests/mail_support — 本地真实 IMAP/SMTP 测试服务

子 Agent D 维护。零新增依赖（只用 Python 标准库），Windows/macOS/Linux 通用，
随机空闲端口，不需要特权。

## 给 A（Provider/同步集成测试）的最短接法

```python
from tests.mail_support import (
    LocalImapServer, LocalSmtpServer, DEFAULT_ACCOUNTS, JOBSEEKER, CAREER,
    SMTP_ACCOUNTS, register_imap_accounts, register_smtp_accounts,
    seed_standard, seed_second_account, seed_bulk, Attachment, build_email,
)

with LocalImapServer() as imap, LocalSmtpServer(accounts=SMTP_ACCOUNTS) as smtp:
    register_imap_accounts(imap)          # JOBSEEKER + CAREER
    seeded = seed_standard(imap, JOBSEEKER)   # 90 天内/外、多人 To/Cc、HTML/XSS、附件、坏 MIME、已发送回复、草稿、归档
    # 账户连接参数：
    #   imap_host=imap.host, imap_port=imap.port, ssl=False（本服务是明文 TCP）
    #   smtp_host=smtp.host, smtp_port=smtp.port, ssl=False / starttls=False
    #   授权码：DEFAULT_ACCOUNTS[0].imap_credentials / .smtp_credentials
    #   OAuth2：DEFAULT_ACCOUNTS[0].oauth_token（AUTHENTICATE XOAUTH2）
    #   账户地址：JOBSEEKER.address / CAREER.address（@example.test，永不外发）
```

**明文警告**：测试服务不提供 TLS。Provider 的 SSL/STARTTLS 开关必须能关
（本地测试传 ssl=False），否则连不上；这是测试服务的能力边界，不是缺陷。

## IMAP 能力矩阵（已实现并自测）

| 类别 | 命令 |
| --- | --- |
| 连接/认证 | CAPABILITY（含 AUTH=PLAIN、AUTH=XOAUTH2、UIDPLUS、UNSELECT）、LOGIN、AUTHENTICATE XOAUTH2/PLAIN、LOGOUT、NOOP、CHECK |
| 目录 | LIST（\\HasNoChildren + \\Sent/\Drafts/\Trash/\Archive）、STATUS（MESSAGES/UNSEEN/UIDNEXT/UIDVALIDITY/RECENT） |
| 选夹 | SELECT、EXAMINE（只读）、CLOSE、UNSELECT；返回 FLAGS/PERMANENTFLAGS/EXISTS/RECENT/UIDVALIDITY/UIDNEXT/UNSEEN |
| 抓取 | UID FETCH / FETCH：UID、FLAGS、INTERNALDATE、RFC822.SIZE、RFC822、RFC822.HEADER、RFC822.TEXT、BODY.PEEK[]/BODY[]、BODY.PEEK[HEADER]/BODY[HEADER]、BODY[TEXT]、BODY[1]、BODY[1.MIME]、BODY[1.TEXT]、HEADER.FIELDS、BODYSTRUCTURE（最小结构） |
| 标志 | UID STORE / STORE：+FLAGS、-FLAGS、FLAGS 及 .SILENT |
| 写入 | APPEND（flags + INTERNALDATE，返回 APPENDUID） |
| 删除 | EXPUNGE、UID EXPUNGE；\Deleted 语义 |
| 搜索 | UID SEARCH / SEARCH：ALL、SEEN/UNSEEN、FLAGGED、DELETED、ANSWERED、DRAFT、SINCE/BEFORE/ON、UID set、FROM/TO/CC/SUBJECT、NOT |

BODY.PEEK 不会置 \Seen；BODY[] 会（自测覆盖）。默认文件夹：INBOX/Sent/Drafts/Archive/Trash。

## 测试端直接改远端状态（模拟外部客户端 / 故障注入）

```python
imap.append(JOBSEEKER.address, "INBOX", raw_bytes, flags=("\\Seen",), internal_date=dt)
imap.delete_message(JOBSEEKER.address, "INBOX", uid)          # 外部删除
imap.set_flags(JOBSEEKER.address, "INBOX", uid, add=("\\Seen",), remove=("\\Flagged",))
imap.bump_uidvalidity(JOBSEEKER.address, "INBOX")             # UIDVALIDITY 变化（默认清空该夹）
imap.messages(JOBSEEKER.address, "INBOX")                     # 断言远端状态
imap.raw_message(JOBSEEKER.address, "INBOX", uid)
imap.inject_disconnect("FETCH")    # 处理完该命令后主动断连（不完整批次/断网）
imap.reject_connections = True     # 之后的新连接直接被拒
imap.disconnect_all()              # 断掉当前所有连接
imap.command_log                   # 断言"读取未改已读"等协议行为
```

## SMTP 能力

EHLO/HELO、AUTH PLAIN/LOGIN（校验账户；错误凭据 535）、MAIL FROM、RCPT TO、
DATA（点转义还原、完整原文捕获）、RSET/NOOP/VRFY/QUIT。不提供 STARTTLS。

```python
smtp.wait_for_message()                  # CapturedMessage
captured.envelope_from / rcpt_tos / auth_user / raw
captured.subject / message_id / in_reply_to / references
captured.attachments()                   # [(filename, content_type, decoded_bytes)]
captured.body_text() / body_html()
smtp.reject_recipients.add("blocked@acme.example.test")   # 指定 rcpt 失败
smtp.reject_next_data()                  # 下一次 DATA 返回 451（发送失败保留草稿）
```

## 夹具场景（fixtures.py）

- 两个虚构账户：JOBSEEKER = jobseeker@qq.example.test，CAREER = career@gmail.example.test
  （密码/令牌均为假值；域名 example.test）。
- seed_standard(imap, JOBSEEKER)：INBOX 9 封（external_reply / multi_recipient /
  single_recipient / html_xss（script+远程图片+javascript: 链接）/ attachment_pdf /
  starred_read（\Seen+\Flagged）/ broken_mime / boundary_89 / older_than_90（120 天前）），
  Sent 2 封（sent_reply 带 In-Reply-To 线程、sent_initial 130 天前带附件），
  Drafts 1 封，Archive 1 封。返回 SeedResult：
  `seeded.uid(label[, folder])`、`seeded.within_90()`、`seeded.older_than_90()`、
  `seeded.count(folder)`、`seeded.message_ids`。
- seed_second_account(imap, CAREER)：3 封收件 + 1 封已发送，用于多账户统一视图。
- seed_bulk(imap, address, 25)：分页/增量同步用批量邮件。
- build_email(...) / build_broken_mime(...)：自己造用例邮件。

## 自身验证

```powershell
cd backend
$env:PYTHONUTF8 = "1"
.venv\Scripts\python.exe -m pytest tests/test_mail_support_server.py -q
.venv\Scripts\python.exe -m ruff check tests/mail_support tests/test_mail_support_server.py
```
