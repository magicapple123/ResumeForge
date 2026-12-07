// SPDX-License-Identifier: Apache-2.0
/** Pre-send checklist pane: recipients, subject, attachments, irreversible warning. */
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { formatMailSize } from "./mailLabels";
import type { MailComposeAttachment } from "./types";

interface Props {
  accountLabel: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  attachments: MailComposeAttachment[];
}

export default function MailSendConfirm({
  accountLabel,
  to,
  cc,
  bcc,
  subject,
  attachments,
}: Props) {
  useLocale();
  const size = attachments.reduce((sum, item) => sum + item.size_bytes, 0);
  const tooLarge = size > 25 * 1024 * 1024;
  return (
    <div className="rf-mail-send-summary">
      <p className="rf-mail-modal-intro">{t("mail.compose.sendConfirmIntro")}</p>
      <div className="rf-mail-send-row">
        <span className="rf-mail-context-label">{t("mail.compose.from")}</span>
        <span className="rf-mail-context-value">{accountLabel}</span>
      </div>
      <div className="rf-mail-send-row">
        <span className="rf-mail-context-label">{t("mail.compose.to")}</span>
        <span className="rf-mail-context-value">
          {to.join(", ") || t("mail.compose.sendConfirmNone")}
        </span>
      </div>
      {cc.length > 0 ? (
        <div className="rf-mail-send-row">
          <span className="rf-mail-context-label">{t("mail.compose.cc")}</span>
          <span className="rf-mail-context-value">{cc.join(", ")}</span>
        </div>
      ) : null}
      {bcc.length > 0 ? (
        <div className="rf-mail-send-row">
          <span className="rf-mail-context-label">{t("mail.compose.bcc")}</span>
          <span className="rf-mail-context-value">{bcc.join(", ")}</span>
        </div>
      ) : null}
      <div className="rf-mail-send-row">
        <span className="rf-mail-context-label">{t("mail.compose.subject")}</span>
        <span className="rf-mail-context-value">
          {subject || t("mail.compose.sendConfirmNoSubject")}
        </span>
      </div>
      <div className="rf-mail-send-row">
        <span className="rf-mail-context-label">{t("mail.compose.sendConfirmAttachments")}</span>
        <span className="rf-mail-context-value">
          {attachments.length > 0
            ? `${attachments.map((item) => item.filename).join(", ")} · ${formatMailSize(size)}`
            : t("mail.compose.sendConfirmNone")}
        </span>
      </div>
      {tooLarge ? (
        <p className="rf-mail-outbound-warning">
          {t("mail.compose.attachmentTooLarge", { limit: "25 MB" })}
        </p>
      ) : null}
      <p className="rf-mail-context-hint">{t("mail.compose.sendConfirmIrreversible")}</p>
    </div>
  );
}
