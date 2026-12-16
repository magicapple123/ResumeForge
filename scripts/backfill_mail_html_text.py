# SPDX-License-Identifier: Apache-2.0
"""回填历史邮件的纯文本摘要（#3）：用已入库的安全 HTML 重新压成纯文本。

**为什么需要它**：早期版本的 `html_to_text` 没有跳过 doctype、条件注释、处理指令
（PI）与 CDATA，标记内部文字混进了 `body_text` 和 `snippet`，列表页摘要显示成
`<!DOCTYPE html> <!--[if gte mso 9]--> …`。新逻辑已经在解析侧过滤；本脚本把存量
邮件的这两列按同一套规则重算一遍，避免等下次同步才自愈。

**默认 dry-run**：不加 ``--apply`` 只打印将要更新的行与前后计数，不动数据库。
``--apply`` 会先把数据库整体复制一份到 ``<数据库目录>/backups/``，再逐行更新。
最后一行输出机器可读的 JSON 摘要 ``{"scanned":N,"updated":M,"skipped":K}``。
脚本幂等：已经干净的行不会被再次改动；只处理 ``origin='remote'`` 的邮件。

用法（在仓库根目录执行，``--db`` 必填，指向要修复的数据库文件）::

    backend/.venv/Scripts/python.exe scripts/backfill_mail_html_text.py --db <db路径>
    backend/.venv/Scripts/python.exe scripts/backfill_mail_html_text.py --db <db路径> --apply
"""

from __future__ import annotations

import argparse
import json
import shutil
import sqlite3
import sys
from datetime import UTC, datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
BACKEND_ROOT = REPO_ROOT / "backend"
sys.path.insert(0, str(BACKEND_ROOT))

from app.services.mail.common import snippet_from  # noqa: E402
from app.services.mail.html_sanitize import html_to_text  # noqa: E402
from app.services.mail.mime import MAX_BODY_CHARS  # noqa: E402

#: 判定"残留标记"的特征子串。摘要乱码的典型形态是 `<!doctype` / `<!--` / `<?` / `<![CDATA[`。
_MARKER = "<!"


def _recompute(body_html: str) -> tuple[str, str]:
    """由安全 HTML 重算纯文本与摘要（纯函数，便于 dry-run 与测试复用）。"""
    body_text = html_to_text(body_html)[:MAX_BODY_CHARS]
    return body_text, snippet_from(body_text, 200)


def _counts(connection: sqlite3.Connection) -> tuple[int, int, int]:
    """返回 (含标记的 snippet 行数, 含标记的 body_text 行数, 总行数)。"""
    snippet_lt = connection.execute(
        "SELECT COUNT(*) FROM mail_message WHERE snippet LIKE ?", (f"%{_MARKER}%",)
    ).fetchone()[0]
    body_text_lt = connection.execute(
        "SELECT COUNT(*) FROM mail_message WHERE body_text LIKE ?", (f"%{_MARKER}%",)
    ).fetchone()[0]
    total = connection.execute("SELECT COUNT(*) FROM mail_message").fetchone()[0]
    return snippet_lt, body_text_lt, total


def main() -> int:
    parser = argparse.ArgumentParser(
        description="回填历史邮件纯文本摘要（去除 doctype/注释/PI/CDATA 残留）"
    )
    parser.add_argument("--db", required=True, help="数据库文件路径（必填；只操作传入的库）")
    parser.add_argument(
        "--apply",
        action="store_true",
        help="真正写库（默认只预览）。写库前会自动备份数据库文件。",
    )
    args = parser.parse_args()

    db_path = Path(args.db)
    if not db_path.exists():
        print(f"数据库不存在：{db_path}")
        return 1

    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row

    before_snippet, before_body_text, total = _counts(connection)
    rows = connection.execute(
        "SELECT id, snippet, body_text, body_html FROM mail_message "
        "WHERE origin = 'remote' AND (snippet LIKE ? OR body_text LIKE ?) ORDER BY id",
        (f"%{_MARKER}%", f"%{_MARKER}%"),
    ).fetchall()

    plans: list[tuple[int, str, str]] = []
    skipped_no_html: list[int] = []
    for row in rows:
        body_html = row["body_html"] or ""
        if not body_html.strip():
            skipped_no_html.append(row["id"])
            continue
        body_text, snippet = _recompute(body_html)
        # snippet_from 为空时保留旧摘要（与入库语义一致：非空才更新）。
        if not snippet:
            snippet = row["snippet"] or ""
        if (row["body_text"] or "") != body_text or (row["snippet"] or "") != snippet:
            plans.append((row["id"], body_text, snippet))

    scanned = len(rows)
    print(
        f"邮件共 {total} 条；回填前 snippet 含标记 {before_snippet} 条，"
        f"body_text 含标记 {before_body_text} 条。"
    )
    print(f"需要更新 {len(plans)} 条；缺 body_html 无法回填 {len(skipped_no_html)} 条。")
    for message_id, _body_text, snippet in plans:
        # 摘要只打印截断后的片段，不回显完整正文/联系方式。
        print(f"  id={message_id} 新摘要：{snippet[:60]}")
    if skipped_no_html:
        print(f"  跳过（无 HTML 正文）id={skipped_no_html}")

    if not plans:
        connection.close()
        print("没有需要回填的行（脚本是幂等的）。")
        print(
            json.dumps(
                {"scanned": scanned, "updated": 0, "skipped": len(skipped_no_html)},
                ensure_ascii=False,
            )
        )
        return 0

    if not args.apply:
        connection.close()
        print("\n以上只是预览；确认无误后加 --apply 真正写库。")
        print(
            json.dumps(
                {"scanned": scanned, "updated": 0, "skipped": len(skipped_no_html)},
                ensure_ascii=False,
            )
        )
        return 0

    backup_dir = db_path.parent / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    backup_path = backup_dir / f"{db_path.stem}-before-mail-text-backfill-{stamp}{db_path.suffix}"
    shutil.copy2(db_path, backup_path)
    print(f"\n已备份数据库 -> {backup_path}")

    for message_id, body_text, snippet in plans:
        connection.execute(
            "UPDATE mail_message SET body_text = ?, snippet = ? WHERE id = ?",
            (body_text, snippet, message_id),
        )
    connection.commit()

    after_snippet, after_body_text, _ = _counts(connection)
    connection.close()
    print(
        f"已回填 {len(plans)} 条；回填后 snippet 含标记 {after_snippet} 条，"
        f"body_text 含标记 {after_body_text} 条。"
    )
    print(
        json.dumps(
            {"scanned": scanned, "updated": len(plans), "skipped": len(skipped_no_html)},
            ensure_ascii=False,
        )
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
