// SPDX-License-Identifier: Apache-2.0
/** Shared error alert: localized base message, actionable hint and CORS/network checklist. */
import { Alert, Typography } from "antd";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import { browserErrorKey } from "../../ui/errorText";
import { errorHintKey } from "./aiCopy";
import type { AiErrorLike } from "./aiTypes";

export function CorsChecklist() {
  const { t } = useI18n();
  return (
    <div data-testid="ai-cors-checklist">
      <Typography.Text strong>{t("browserAi.cors.title")}</Typography.Text>
      <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
        <li>{t("browserAi.cors.check1")}</li>
        <li>{t("browserAi.cors.check2")}</li>
        <li>{t("browserAi.cors.check3")}</li>
        <li>{t("browserAi.cors.check4")}</li>
      </ul>
    </div>
  );
}

export default function AiErrorAlert({
  error,
  testId,
  titleKey = "browserAi.error.title",
}: {
  error: AiErrorLike;
  testId?: string;
  titleKey?: MessageKey;
}) {
  const { t } = useI18n();
  const code = error.errorCode;
  const showCors = code === "ai.cors" || code === "ai.network";
  const type = code === "ai.cancelled" ? "info" : "error";
  return (
    <Alert
      type={type}
      showIcon
      title={t(titleKey)}
      data-testid={testId}
      description={
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span>{t(browserErrorKey(code), error.params)}</span>
          <span>{t(errorHintKey(code))}</span>
          {error.status ? (
            <span>{t("browserAi.error.status", { status: error.status })}</span>
          ) : null}
          {error.detail ? (
            <span style={{ wordBreak: "break-word" }}>
              {t("browserAi.error.detail", { detail: error.detail })}
            </span>
          ) : null}
          {showCors ? <CorsChecklist /> : null}
        </div>
      }
    />
  );
}
