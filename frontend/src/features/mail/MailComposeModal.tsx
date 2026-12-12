// SPDX-License-Identifier: Apache-2.0
/**
 * Compose overlay. Reply / reply-all / forward / new mail and the attachment picker,
 * pre-send check and AI outbound preview are PANES of this modal - never stacked
 * containers. Closing with content saves a local draft first.
 */
import { Alert, Button } from "antd";
import { SendOutlined } from "@ant-design/icons";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import MailAiRequirementsPanel from "./MailAiRequirementsPanel";
import MailAttachmentPicker from "./MailAttachmentPicker";
import MailComposeFields from "./MailComposeFields";
import MailModal from "./MailModal";
import MailOutboundPreview from "./MailOutboundPreview";
import MailSendConfirm from "./MailSendConfirm";
import { MAIL_DRAFT_KIND_KEYS } from "./mailLabels";
import type { MailAccount, MailAiStatus } from "./types";
import type { MailComposeSeed } from "./mailOverlay";
import { useMailCompose } from "./useMailCompose";

interface Props {
  seed: MailComposeSeed;
  accounts: MailAccount[];
  aiStatus: MailAiStatus | undefined;
  onClose: () => void;
  onSent: (threadId: number | null) => void;
  onDraftChanged: () => void;
}

export default function MailComposeModal({
  seed,
  accounts,
  aiStatus,
  onClose,
  onSent,
  onDraftChanged,
}: Props) {
  useLocale();
  const compose = useMailCompose({ seed, accounts, aiStatus, onClose, onSent, onDraftChanged });
  const busy = compose.sending;
  const account = accounts.find((item) => item.id === compose.accountId);
  const accountLabel = account?.label || account?.email_address || t("mail.unknown");

  const footer = (() => {
    if (compose.pane === "attachments") return undefined;
    if (compose.pane === "sendConfirm") {
      return [
        <Button key="back" onClick={() => compose.setPane("edit")} disabled={busy || undefined}>
          {t("mail.compose.back")}
        </Button>,
        <Button
          key="send"
          type="primary"
          icon={
            <span aria-hidden="true">
              <SendOutlined />
            </span>
          }
          loading={busy}
          onClick={compose.submitSend}
        >
          {t("mail.compose.sendConfirmSubmit")}
        </Button>,
      ];
    }
    if (compose.pane === "outbound") {
      return [
        <Button key="back" onClick={() => compose.setPane("edit")}>
          {t("mail.compose.back")}
        </Button>,
      ];
    }
    return [
      <Button key="draft" loading={compose.savingDraft} onClick={compose.saveDraftNow}>
        {t("mail.compose.saveDraft")}
      </Button>,
      <Button
        key="send"
        type="primary"
        icon={
          <span aria-hidden="true">
            <SendOutlined />
          </span>
        }
        onClick={compose.requestSend}
      >
        {t("mail.compose.send")}
      </Button>,
    ];
  })();

  const aiBar = (
    <MailAiRequirementsPanel
      aiStatus={aiStatus}
      requirements={compose.requirements}
      onChange={compose.setRequirements}
      saveDefaults={compose.saveDefaults}
      onSaveDefaultsChange={compose.setSaveDefaults}
      generating={compose.generating}
      onGenerate={compose.generate}
      error={compose.aiError}
      runningHint={compose.taskRunning ? t("mail.compose.aiTaskRunning") : ""}
      hasPreview={compose.outboundPreview !== null}
      onOpenPreview={() => compose.setPane("outbound")}
    />
  );

  return (
    <MailModal
      title={t(MAIL_DRAFT_KIND_KEYS[seed.kind])}
      width="min(820px, 92vw)"
      closable={!busy}
      keyboard={!busy}
      onCancel={busy ? undefined : () => void compose.cancel()}
      footer={footer}
    >
      {compose.pane === "edit" ? (
        <>
          {compose.error ? <Alert type="error" showIcon title={compose.error} /> : null}
          <MailComposeFields
            accounts={accounts}
            accountId={compose.accountId}
            onAccountChange={compose.setAccountId}
            toInput={compose.toInput}
            onToChange={compose.setToInput}
            ccInput={compose.ccInput}
            onCcChange={compose.setCcInput}
            bccInput={compose.bccInput}
            onBccChange={compose.setBccInput}
            showCc={compose.showCc}
            subject={compose.subject}
            onSubjectChange={compose.setSubject}
            body={compose.body}
            onBodyChange={compose.setBody}
            quotedText={compose.quotedText}
            attachments={compose.attachments}
            onAddAttachment={() => compose.setPane("attachments")}
            onRemoveAttachment={compose.removeAttachment}
            aiBar={aiBar}
          />
        </>
      ) : null}
      {compose.pane === "attachments" ? (
        <MailAttachmentPicker
          attachments={compose.attachments}
          onAddPicks={compose.addPicks}
          onAddUploaded={compose.addUploaded}
          onBack={() => compose.setPane("edit")}
        />
      ) : null}
      {compose.pane === "sendConfirm" ? (
        <MailSendConfirm
          accountLabel={accountLabel}
          to={compose.toInput ? compose.toInput.split(",").map((item) => item.trim()) : []}
          cc={compose.ccInput ? compose.ccInput.split(",").map((item) => item.trim()) : []}
          bcc={compose.bccInput ? compose.bccInput.split(",").map((item) => item.trim()) : []}
          subject={compose.subject}
          attachments={compose.attachments}
        />
      ) : null}
      {compose.pane === "outbound" && compose.outboundPreview ? (
        <MailOutboundPreview preview={compose.outboundPreview} contextUsed={compose.contextUsed} />
      ) : null}
    </MailModal>
  );
}
