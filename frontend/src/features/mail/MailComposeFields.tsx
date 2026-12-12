// SPDX-License-Identifier: Apache-2.0
/** Compose form fields (prototype `.form-row`): 110px label column, 40px controls. */
import { DeleteOutlined, PaperClipOutlined } from "@ant-design/icons";
import { Button, Collapse, Input, Select, Tag } from "antd";
import type { ReactNode } from "react";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import { MAIL_ATTACHMENT_SOURCE_KEYS, formatMailSize } from "./mailLabels";
import type { MailAccount, MailComposeAttachment } from "./types";

interface Props {
  accounts: MailAccount[];
  accountId: number | null;
  onAccountChange: (id: number) => void;
  toInput: string;
  onToChange: (value: string) => void;
  ccInput: string;
  onCcChange: (value: string) => void;
  bccInput: string;
  onBccChange: (value: string) => void;
  showCc: boolean;
  subject: string;
  onSubjectChange: (value: string) => void;
  body: string;
  onBodyChange: (value: string) => void;
  /** Q-15：只读原文引用；回复时才有，展示在编辑区下方的折叠卡里。 */
  quotedText?: string;
  attachments: MailComposeAttachment[];
  onAddAttachment: () => void;
  onRemoveAttachment: (key: string) => void;
  /** AI drafting bar rendered right above the body, as in the prototype. */
  aiBar?: ReactNode;
}

export default function MailComposeFields({
  accounts,
  accountId,
  onAccountChange,
  toInput,
  onToChange,
  ccInput,
  onCcChange,
  bccInput,
  onBccChange,
  showCc,
  subject,
  onSubjectChange,
  body,
  onBodyChange,
  quotedText,
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  aiBar,
}: Props) {
  useLocale();
  // Q-15：引用来自接口的 `quoted_text`（只读），不再从正文里解析 `>` 行——
  // 那是同一份内容出现两次的根源（正文一份、折叠区一份），也逼着用户先删掉引文再写回复。
  const quotedBlock = (quotedText ?? "").trim();
  const accountOptions = accounts
    .filter((account) => account.status !== "disabled")
    .map((account) => ({
      value: account.id,
      label: account.label || account.email_address,
      disabled: account.status === "reauth_required" || undefined,
    }));

  return (
    <div className="rf-mail-form">
      <div className="rf-mail-form-row">
        <span className="rf-mail-form-label">{t("mail.compose.from")}</span>
        <Select
          className="rf-mail-compose-account"
          value={accountId ?? undefined}
          placeholder={t("mail.compose.noAccount")}
          aria-label={t("mail.compose.from")}
          options={accountOptions}
          onChange={(value) => onAccountChange(value)}
        />
      </div>
      <div className="rf-mail-form-row">
        <span className="rf-mail-form-label">{t("mail.compose.to")}</span>
        <Input
          value={toInput}
          aria-label={t("mail.compose.to")}
          placeholder={t("mail.compose.recipientHint")}
          onChange={(event) => onToChange(event.target.value)}
        />
      </div>
      {showCc ? (
        <>
          <div className="rf-mail-form-row">
            <span className="rf-mail-form-label">{t("mail.compose.cc")}</span>
            <Input
              value={ccInput}
              aria-label={t("mail.compose.cc")}
              placeholder={t("mail.compose.cc")}
              onChange={(event) => onCcChange(event.target.value)}
            />
          </div>
          <div className="rf-mail-form-row">
            <span className="rf-mail-form-label">{t("mail.compose.bcc")}</span>
            <Input
              value={bccInput}
              aria-label={t("mail.compose.bcc")}
              placeholder={t("mail.compose.bcc")}
              onChange={(event) => onBccChange(event.target.value)}
            />
          </div>
        </>
      ) : null}
      <div className="rf-mail-form-row">
        <span className="rf-mail-form-label">{t("mail.compose.subject")}</span>
        <Input
          value={subject}
          aria-label={t("mail.compose.subject")}
          onChange={(event) => onSubjectChange(event.target.value)}
        />
      </div>
      <div className="rf-mail-form-row is-top">
        <span className="rf-mail-form-label">{t("mail.compose.body")}</span>
        <div className="rf-mail-form-control">
          {aiBar}
          <Input.TextArea
            className="rf-mail-compose-body"
            rows={7}
            maxLength={200000}
            value={body}
            aria-label={t("mail.compose.body")}
            placeholder={t("mail.compose.bodyPlaceholder")}
            onChange={(event) => onBodyChange(event.target.value)}
          />
          {quotedBlock ? (
            <Collapse
              ghost
              size="small"
              className="rf-mail-compose-quote-collapse"
              items={[
                {
                  key: "quote",
                  label: t("mail.compose.quotedOriginal"),
                  children: <pre className="rf-mail-compose-quote">{quotedBlock}</pre>,
                },
              ]}
            />
          ) : null}
        </div>
      </div>
      <div className="rf-mail-form-row is-top">
        <span className="rf-mail-form-label">{t("mail.compose.attachment")}</span>
        <div className="rf-mail-form-control">
          <div className="rf-mail-compose-attachment-head">
            <Button size="small" icon={<PaperClipOutlined />} onClick={onAddAttachment}>
              {t("mail.compose.attachmentAdd")}
            </Button>
            <span className="rf-mail-form-hint">{t("mail.compose.attachmentEmpty")}</span>
          </div>
          {attachments.length > 0 ? (
            <ul className="rf-mail-attach-rows">
              {attachments.map((attachment) => (
                <li key={attachment.key} className="rf-mail-attach-row">
                  <span className="rf-mail-attach-copy">
                    <span className="rf-mail-attach-name">{attachment.filename}</span>
                    <span className="rf-mail-attach-meta">
                      <Tag>{t(MAIL_ATTACHMENT_SOURCE_KEYS[attachment.source])}</Tag>
                      {formatMailSize(attachment.size_bytes)}
                    </span>
                  </span>
                  <Button
                    size="small"
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    aria-label={t("mail.compose.attachmentRemove", { name: attachment.filename })}
                    onClick={() => onRemoveAttachment(attachment.key)}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
    </div>
  );
}
