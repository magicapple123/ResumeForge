// SPDX-License-Identifier: Apache-2.0
/** One mail row: avatar/unread dot, sender, subject, snippet, chips and a context menu. */
import { LoadingOutlined, PaperClipOutlined, StarFilled, StarOutlined } from "@ant-design/icons";
import { Dropdown, Tooltip, Checkbox } from "antd";
import type { MenuProps } from "antd";
import { useState } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_CATEGORY_KEYS, formatMailListTime } from "./mailLabels";
import type { MailCategory, MailMessageDetail, MailMessageListItem, MailView } from "./types";

const CHIP_CLASS: Record<MailCategory, string> = {
  interview: "rf-mail-chip rf-mail-chip-interview",
  assessment: "rf-mail-chip rf-mail-chip-assessment",
  offer: "rf-mail-chip rf-mail-chip-offer",
  rejection: "rf-mail-chip rf-mail-chip-rejection",
  application_receipt: "rf-mail-chip rf-mail-chip-neutral",
  hr_reply: "rf-mail-chip rf-mail-chip-info",
  job_related: "rf-mail-chip rf-mail-chip-info",
  other: "rf-mail-chip rf-mail-chip-neutral",
};

export type MailRowMenuAction =
  | "reply"
  | "reply_all"
  | "forward"
  | "mark_read"
  | "mark_unread"
  | "star"
  | "unstar"
  | "job_exclude"
  | "job_reset"
  | "link_job"
  /** 把误判的垃圾邮件移回收件箱。 */
  | "not_spam"
  /** 进入多选：勾选框平时不露出来，从这里开一列（2026-12-14）。 */
  | "batch_select";

interface Props {
  item: MailMessageListItem;
  view: MailView;
  active: boolean;
  starPending: boolean;
  rowDetail: MailMessageDetail | undefined;
  /** Q-10：批量识别需要多选；不传就是只读列表（默认行为不变）。 */
  selected?: boolean;
  onToggleSelect?: (id: number, selected: boolean) => void;
  /**
   * 列表支持多选（菜单里给「多选」入口）。与 `selecting` 分开：支持多选不等于正在多选。
   */
  selectable?: boolean;
  /** 正在多选：这一列才渲染勾选框。平时不占位，也不裸露一排空框。 */
  selecting?: boolean;
  onOpen: (id: number) => void;
  onToggleStar: (item: MailMessageListItem) => void;
  onMenuOpen: (id: number) => void;
  onMenuAction: (item: MailMessageListItem, action: MailRowMenuAction) => void;
}

function isContextMenuKey(event: React.KeyboardEvent): boolean {
  return event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
}

export default function MailListItem({
  item,
  view,
  active,
  starPending,
  rowDetail,
  selected = false,
  onToggleSelect,
  selectable = false,
  selecting = false,
  onOpen,
  onToggleStar,
  onMenuOpen,
  onMenuAction,
}: Props) {
  useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  const sender = item.from_name || item.from_address || t("mail.list.senderUnknown");
  const subject = item.subject || t("mail.list.noSubject");
  const starLabel = item.is_starred
    ? t("mail.list.unstarAria", { subject })
    : t("mail.list.starAria", { subject });
  const initial = sender.trim().slice(0, 1).toUpperCase() || "?";
  // "other + job_related" is exactly the smart view's loose bucket: label it as a job mail
  // instead of showing "普通邮件" inside the 求职邮件 folder.
  const displayCategory: MailCategory =
    item.category === "other" && item.job_related ? "job_related" : item.category;
  const manualJob = Boolean(rowDetail?.recognition.manual_override);
  const showReplyAll = Boolean(rowDetail?.can_reply_all);

  const items: MenuProps["items"] = [
    { key: "reply", label: t("mail.rowMenu.reply") },
    ...(showReplyAll ? [{ key: "reply_all", label: t("mail.rowMenu.replyAll") }] : []),
    { key: "forward", label: t("mail.rowMenu.forward") },
    { type: "divider" as const },
    item.is_read
      ? { key: "mark_unread", label: t("mail.rowMenu.markUnread") }
      : { key: "mark_read", label: t("mail.rowMenu.markRead") },
    item.is_starred
      ? { key: "unstar", label: t("mail.rowMenu.unstar") }
      : { key: "star", label: t("mail.rowMenu.star") },
    ...(item.job_related
      ? [
          manualJob
            ? { key: "job_reset", label: t("mail.rowMenu.reset") }
            : { key: "job_exclude", label: t("mail.rowMenu.exclude") },
        ]
      : [{ key: "link_job", label: t("mail.rowMenu.linkJob") }]),
    ...(item.folder_role === "spam" ? [{ key: "not_spam", label: t("mail.rowMenu.notSpam") }] : []),
    // 多选入口放在最底：平时勾选框不露出来，从这里开一列并把这封先选上。
    ...(selectable
      ? [
          { type: "divider" as const },
          { key: "batch_select", label: t("mail.rowMenu.batchSelect") },
        ]
      : []),
  ];

  const rowClass = ["rf-mail-row", active ? "is-active" : "", item.is_read ? "" : "is-unread"]
    .filter(Boolean)
    .join(" ");

  return (
    <li className={rowClass}>
      <Dropdown
        menu={{
          items,
          onClick: ({ key }) => {
            setMenuOpen(false);
            onMenuAction(item, key as MailRowMenuAction);
          },
        }}
        trigger={["contextMenu"]}
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (next) onMenuOpen(item.id);
        }}
      >
        <div
          className="rf-mail-row-content"
          onKeyDown={(event) => {
            if (!isContextMenuKey(event)) return;
            event.preventDefault();
            setMenuOpen(true);
            onMenuOpen(item.id);
          }}
        >
          {selecting && onToggleSelect ? (
            <Checkbox
              className="rf-mail-row-check"
              checked={selected}
              aria-label={t("mail.batch.selectAria", { subject })}
              onChange={(event) => onToggleSelect(item.id, event.target.checked)}
            />
          ) : null}
          <button
            type="button"
            className="rf-mail-row-open"
            onClick={() => onOpen(item.id)}
            aria-label={t("mail.list.openAria", { subject })}
            aria-current={active ? "true" : undefined}
          >
            <span className="rf-mail-avatar" aria-hidden="true">
              {initial}
            </span>
            <span className="rf-mail-row-main">
              <span className="rf-mail-row-top">
                <span className="rf-mail-row-sender">{sender}</span>
                <span className="rf-mail-row-time">{formatMailListTime(item.received_at)}</span>
              </span>
              <span className="rf-mail-row-subject">{subject}</span>
              <span className="rf-mail-row-snippet">{item.snippet}</span>
              <span className="rf-mail-row-tags">
                {item.is_sent || item.is_draft ? null : (
                  <span className={CHIP_CLASS[displayCategory]}>
                    {t(MAIL_CATEGORY_KEYS[displayCategory])}
                  </span>
                )}
                {view !== "spam" && item.folder_role === "spam" ? (
                  <span className="rf-mail-spam-origin">{t("mail.reader.folder.spam")}</span>
                ) : null}
                {item.is_sent ? (
                  <span className="rf-mail-chip rf-mail-chip-neutral">
                    {t("mail.reader.folder.sent")}
                  </span>
                ) : null}
                {item.is_draft ? (
                  <span className="rf-mail-chip rf-mail-chip-neutral">
                    {t("mail.reader.folder.drafts")}
                  </span>
                ) : null}
                {item.remote_deleted ? (
                  <span className="rf-mail-chip rf-mail-chip-neutral">{t("mail.list.notice")}</span>
                ) : null}
                {item.has_attachment ? (
                  <Tooltip title={t("mail.list.attachment")}>
                    <PaperClipOutlined
                      className="rf-mail-row-clip"
                      aria-label={t("mail.list.attachment")}
                    />
                  </Tooltip>
                ) : null}
              </span>
            </span>
          </button>
          <Tooltip title={starLabel}>
            <button
              type="button"
              className={item.is_starred ? "rf-mail-star-button is-starred" : "rf-mail-star-button"}
              aria-pressed={item.is_starred}
              aria-label={starLabel}
              disabled={starPending}
              onClick={() => onToggleStar(item)}
            >
              {starPending ? (
                <LoadingOutlined spin />
              ) : item.is_starred ? (
                <StarFilled />
              ) : (
                <StarOutlined />
              )}
            </button>
          </Tooltip>
        </div>
      </Dropdown>
    </li>
  );
}
