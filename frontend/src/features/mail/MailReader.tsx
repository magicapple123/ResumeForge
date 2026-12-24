// SPDX-License-Identifier: Apache-2.0
/** Reader pane (prototype `.reader-pane`): chips, title, sender card, body, action bar. */
import {
  ArrowLeftOutlined,
  ForwardOutlined,
  MailOutlined,
  RobotOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  SwapLeftOutlined,
} from "@ant-design/icons";
import { Button, Tooltip } from "antd";
import { useMemo, useState } from "react";
import ErrorState from "../../components/common/ErrorState";
import EmptyState from "../../components/common/EmptyState";
import LoadingBlock from "../../components/common/LoadingBlock";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import MailAttachmentList from "./MailAttachmentList";
import MailCalendarInvite from "./MailCalendarInvite";
import MailHtmlBody from "./MailHtmlBody";
import {
  MAIL_CATEGORY_KEYS,
  MAIL_FOLDER_ROLE_KEYS,
  MAIL_PROVIDER_KEYS,
  formatMailDateTime,
} from "./mailLabels";
import type { MailAttachment, MailCategory, MailMessageDetail } from "./types";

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

interface Props {
  detail: MailMessageDetail | undefined;
  loading: boolean;
  error: string;
  onReload: () => void;
  onBack: () => void;
  onReply: (mode: "reply" | "reply_all" | "forward") => void;
  onMarkUnread: () => void;
  onOpenAssistant: () => void;
  onDownloadAttachment: (attachment: MailAttachment) => void;
  replyPending: boolean;
}

function addressText(items: { name: string; address: string }[]): string {
  return items
    .map((item) => (item.name ? `${item.name} <${item.address}>` : item.address))
    .join(", ");
}

export default function MailReader({
  detail,
  loading,
  error,
  onReload,
  onBack,
  onReply,
  onMarkUnread,
  onOpenAssistant,
  onDownloadAttachment,
  replyPending,
}: Props) {
  useLocale();
  // 已在正文渲染的内联图不重复出现在附件区；取图失败的仍留在列表里。
  const [hiddenAttachmentIds, setHiddenAttachmentIds] = useState<ReadonlySet<number>>(new Set());
  const [lastDetailId, setLastDetailId] = useState<number | undefined>(detail?.id);
  if (lastDetailId !== detail?.id) {
    setLastDetailId(detail?.id);
    setHiddenAttachmentIds(new Set());
  }
  const visibleAttachments = useMemo(
    () => detail?.attachments.filter((item) => !hiddenAttachmentIds.has(item.id)) ?? [],
    [detail, hiddenAttachmentIds],
  );
  // 无错误、非加载、且未选中邮件才是空态；`is-empty` 加在 pane 根节点（不是空态本身）。
  const isEmpty = !error && !loading && !detail;
  return (
    <section
      className={isEmpty ? "rf-mail-reader-pane is-empty" : "rf-mail-reader-pane"}
      aria-label={t("mail.a11y.reader")}
    >
      <div className="rf-mail-reader-inner">
        <Button className="rf-mail-mobile-back" icon={<ArrowLeftOutlined />} onClick={onBack}>
          {t("mail.reader.back")}
        </Button>
        {error ? (
          <ErrorState
            description={t("mail.common.reasonLine", {
              message: t("mail.error.detail"),
              reason: error,
            })}
            onRetry={onReload}
          />
        ) : loading && !detail ? (
          <LoadingBlock tip={t("mail.loading.mail")} />
        ) : !detail ? (
          <EmptyState description={t("mail.empty.reader.title")} />
        ) : (
          <article>
            {/* One compact action row at the top; the old bottom bar is gone so the same
                action never appears twice (E2E still finds .rf-mail-reader-actions here). */}
            <div className="rf-mail-reader-actions rf-mail-reader-toolbar">
              <Button
                size="small"
                icon={<RollbackOutlined />}
                loading={replyPending}
                onClick={() => onReply("reply")}
                disabled={detail.reply_to_recipients.length === 0 || undefined}
              >
                {t("mail.reader.reply")}
              </Button>
              {detail.can_reply_all ? (
                <Tooltip title={t("mail.reader.replyAll")}>
                  <Button
                    size="small"
                    icon={<SwapLeftOutlined />}
                    onClick={() => onReply("reply_all")}
                  >
                    {t("mail.reader.replyAll")}
                  </Button>
                </Tooltip>
              ) : null}
              <Button size="small" icon={<ForwardOutlined />} onClick={() => onReply("forward")}>
                {t("mail.reader.forward")}
              </Button>
              <span className="rf-mail-reader-toolbar-spacer" />
              <Button size="small" type="text" icon={<MailOutlined />} onClick={onMarkUnread}>
                {t("mail.reader.markUnread")}
              </Button>
              <Button size="small" type="text" icon={<RobotOutlined />} onClick={onOpenAssistant}>
                {t("mail.reader.assistant")}
              </Button>
            </div>
            <div className="rf-mail-reader-kicker">
              {/* "HR 回复/面试邀请" describes an incoming mail; on your own sent/draft mail the
                  folder chip already says 已发送/草稿, so the category would be misleading. */}
              {detail.is_sent || detail.is_draft ? null : (
                <span className={CHIP_CLASS[detail.category]}>
                  {t(MAIL_CATEGORY_KEYS[detail.category])}
                </span>
              )}
              <span className="rf-mail-chip rf-mail-chip-info">
                {detail.job_related ? t("mail.category.job_related") : t("mail.category.other")}
              </span>
              <span className="rf-mail-chip rf-mail-chip-neutral">
                {t(MAIL_PROVIDER_KEYS[detail.account.provider])}
              </span>
              {detail.remote_deleted ? (
                <span className="rf-mail-chip rf-mail-chip-neutral">{t("mail.list.notice")}</span>
              ) : null}
            </div>
            <h2 className="rf-mail-reader-subject">{detail.subject || t("mail.list.noSubject")}</h2>
            <div className="rf-mail-sender-card">
              <span className="rf-mail-sender-avatar" aria-hidden="true">
                {(detail.from_name || detail.from_address || "?").slice(0, 1).toUpperCase()}
              </span>
              <span className="rf-mail-sender-detail">
                <span className="rf-mail-sender-line">
                  <strong className="rf-mail-sender-name">
                    {detail.from_name || detail.from_address || t("mail.list.senderUnknown")}
                  </strong>
                  <span className="rf-mail-chip rf-mail-chip-neutral">
                    {t(MAIL_FOLDER_ROLE_KEYS[detail.folder_role])}
                  </span>
                </span>
                <span className="rf-mail-sender-address">{detail.from_address}</span>
                <span className="rf-mail-recipient-line">
                  {t("mail.reader.to")} · {addressText(detail.to)}
                </span>
                {detail.cc.length > 0 ? (
                  <span className="rf-mail-recipient-line">
                    {t("mail.reader.cc")} · {addressText(detail.cc)}
                  </span>
                ) : null}
              </span>
              <span className="rf-mail-date">
                {formatMailDateTime(detail.sent_at || detail.received_at)}
              </span>
            </div>
            <p className="rf-mail-privacy-line">
              <SafetyCertificateOutlined aria-hidden="true" />
              {t("mail.reader.security")}
            </p>
            {detail.remote_deleted ? (
              <p className="rf-mail-deleted-notice">{t("mail.reader.deletedNotice")}</p>
            ) : null}
            <MailCalendarInvite
              attachments={detail.attachments}
              onDownload={onDownloadAttachment}
            />
            <MailHtmlBody
              key={detail.id}
              html={detail.body_html}
              text={detail.body_text}
              attachments={detail.attachments}
              onInlineReady={(resolved) => setHiddenAttachmentIds(new Set(resolved))}
            />
            <MailAttachmentList
              attachments={visibleAttachments}
              onDownload={onDownloadAttachment}
            />
          </article>
        )}
      </div>
    </section>
  );
}
