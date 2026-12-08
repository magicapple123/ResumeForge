// SPDX-License-Identifier: Apache-2.0
/**
 * In-conversation notice for the "analyze this email" deep link.
 *
 * Two independent messages can appear, in this order:
 * 1. the mail message could not be read -> a light warning, never blocking;
 * 2. TouTou has no mail reading permission yet -> a guide card with a single
 *    "enable and analyze" action that flips both permission switches and then
 *    retries the preserved question once. A readable error is shown in place if
 *    either API rejects it; nothing is sent in that case.
 *
 * Styled with antd Alert so it inherits the app's warning palette and the
 * accessibility wiring of every other inline notice.
 */
import { Alert, Button } from "antd";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { mailPermissionBodyKey, type MailAnalysisPermissionGap } from "../mailAnalysis";

interface Props {
  /** GET /api/mail/messages/{id} failed; the turn may proceed without mail context. */
  loadFailed: boolean;
  gap: MailAnalysisPermissionGap;
  /** True while the two permission APIs are in flight (button shows a spinner). */
  enabling: boolean;
  /** Readable failure message from the enable APIs; empty = no error yet. */
  error: string;
  onEnable: () => void;
}

export default function MailAnalysisNotice({ loadFailed, gap, enabling, error, onEnable }: Props) {
  useLocale();
  return (
    <>
      {loadFailed ? (
        <Alert
          className="assistant-mail-analysis-notice"
          type="warning"
          showIcon
          title={t("assistantComposer.mailContext.loadFailed")}
        />
      ) : null}
      {gap === "none" ? null : (
        <Alert
          className="assistant-mail-analysis-notice"
          type="warning"
          showIcon
          title={t("assistantComposer.mailContext.permissionTitle")}
          description={t(mailPermissionBodyKey(gap))}
          action={
            <Button size="small" type="primary" loading={enabling} onClick={onEnable}>
              {t("assistantComposer.mailContext.permissionAction")}
            </Button>
          }
        />
      )}
      {error ? (
        <Alert className="assistant-mail-analysis-notice" type="error" showIcon title={error} />
      ) : null}
    </>
  );
}
