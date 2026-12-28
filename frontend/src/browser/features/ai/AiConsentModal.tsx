// SPDX-License-Identifier: Apache-2.0
/** First-use consent dialog: lists exact data types to send and what is never sent. */
import { Alert, Button, Modal, Typography } from "antd";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiConsentState } from "../../core/ai/types";
import { DATA_TYPE_DESC_KEYS, DATA_TYPE_LABEL_KEYS, providerText } from "./aiCopy";

export interface AiConsentModalProps {
  open: boolean;
  state: AiConsentState | null;
  provider: string;
  baseUrl: string;
  model: string;
  confirming: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function AiConsentModal({
  open,
  state,
  provider,
  baseUrl,
  model,
  confirming,
  onCancel,
  onConfirm,
}: AiConsentModalProps) {
  const { t } = useI18n();
  return (
    <Modal
      open={open}
      title={t("browserAi.consent.title")}
      width={600}
      mask={{ closable: false }}
      closable={!confirming}
      keyboard={!confirming}
      onCancel={() => {
        if (!confirming) onCancel();
      }}
      data-testid="ai-consent-modal"
      footer={[
        <Button
          key="decline"
          onClick={onCancel}
          disabled={confirming || undefined}
          data-testid="ai-consent-decline"
        >
          {t("browserAi.consent.decline")}
        </Button>,
        <Button
          key="agree"
          type="primary"
          loading={confirming}
          onClick={onConfirm}
          data-testid="ai-consent-agree"
        >
          {t("browserAi.consent.agree")}
        </Button>,
      ]}
    >
      {state ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <Typography.Paragraph style={{ margin: 0 }} data-testid="ai-consent-intro">
            {t("browserAi.consent.intro", {
              provider: providerText(provider, t),
              baseUrl,
              model,
            })}
          </Typography.Paragraph>
          <div>
            <Typography.Text strong>{t("browserAi.consent.scopeTitle")}</Typography.Text>
            <ul
              style={{
                margin: "6px 0 0",
                paddingInlineStart: 18,
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
              data-testid="ai-consent-scopes"
            >
              {state.dataTypes.map((type) => (
                <li key={type} data-testid={`ai-consent-scope-${type}`}>
                  <Typography.Text strong>{t(DATA_TYPE_LABEL_KEYS[type])}</Typography.Text>
                  <div className="bp-muted">{t(DATA_TYPE_DESC_KEYS[type])}</div>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <Typography.Text strong>{t("browserAi.consent.notSentTitle")}</Typography.Text>
            <ul
              style={{ margin: "6px 0 0", paddingInlineStart: 18 }}
              data-testid="ai-consent-not-sent"
            >
              <li>{t("browserAi.consent.notSent1")}</li>
              <li>{t("browserAi.consent.notSent2")}</li>
              <li>{t("browserAi.consent.notSent3")}</li>
              <li>{t("browserAi.consent.notSent4")}</li>
            </ul>
          </div>
          <Alert type="info" showIcon title={t("browserAi.consent.notice")} />
        </div>
      ) : null}
    </Modal>
  );
}
