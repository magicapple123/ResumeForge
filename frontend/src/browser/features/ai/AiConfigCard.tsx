// SPDX-License-Identifier: Apache-2.0
/** Model configuration card: provider/protocol/URL/model/limits, transient or remembered key, test. */
import { DeleteOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, InputNumber, Popconfirm, Select, Tag } from "antd";
import type { ReactNode } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiConfig, AiTestResult } from "../../core/ai/types";
import {
  PROTOCOL_OPTIONS,
  PROVIDER_OPTIONS,
  applyProtocolSelection,
  applyProviderSelection,
  configFieldErrorKey,
} from "./aiCopy";
import { formatTime } from "./aiViewModel";
import type { AiKeyStatus } from "./aiTypes";
import AiErrorAlert from "./AiErrorAlert";

function Field({
  label,
  htmlFor,
  help,
  children,
}: {
  label: string;
  htmlFor?: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <label className="bp-muted" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {help ? (
        <span className="bp-muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
          {help}
        </span>
      ) : null}
    </div>
  );
}

export interface AiConfigCardProps {
  draft: AiConfig;
  keyStatus: AiKeyStatus;
  keyInput: string;
  remember: boolean;
  offline: boolean;
  saving: boolean;
  testing: boolean;
  testResult: AiTestResult | null;
  configError: MessageKey | null;
  dirty: boolean;
  onDraftChange: (next: AiConfig) => void;
  onKeyInputChange: (value: string) => void;
  onRememberChange: (value: boolean) => void;
  onSave: () => void;
  onTest: () => void;
  onDeleteKey: () => void;
}

export default function AiConfigCard({
  draft,
  keyStatus,
  keyInput,
  remember,
  offline,
  saving,
  testing,
  testResult,
  configError,
  dirty,
  onDraftChange,
  onKeyInputChange,
  onRememberChange,
  onSave,
  onTest,
  onDeleteKey,
}: AiConfigCardProps) {
  const { t, locale } = useI18n();
  const keyStatusText = keyStatus.remembered
    ? keyStatus.updatedAt
      ? t("browserAi.config.keyRememberedAt", { time: formatTime(keyStatus.updatedAt, locale) })
      : t("browserAi.config.keyRemembered")
    : t("browserAi.config.keyNotRemembered");
  return (
    <section className="bp-card" data-testid="ai-config-card" aria-labelledby="ai-config-title">
      <h2 id="ai-config-title" className="bp-card-title">
        {t("browserAi.config.title")}
      </h2>
      <p className="bp-muted" style={{ margin: "0 0 12px" }}>
        {t("browserAi.config.description")}
      </p>
      <div className="bp-form-grid">
        <Field label={t("browserAi.config.provider")} htmlFor="ai-config-provider">
          <Select
            id="ai-config-provider"
            data-testid="ai-config-provider"
            value={draft.provider}
            showSearch
            optionFilterProp="label"
            options={PROVIDER_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.labelKey),
            }))}
            onChange={(value) => onDraftChange(applyProviderSelection(draft, value))}
            style={{ width: "100%" }}
          />
        </Field>
        <Field label={t("browserAi.config.protocol")} htmlFor="ai-config-protocol">
          <Select
            id="ai-config-protocol"
            data-testid="ai-config-protocol"
            value={draft.protocol}
            options={PROTOCOL_OPTIONS.map((option) => ({
              value: option.value,
              label: t(option.labelKey),
            }))}
            onChange={(value) => onDraftChange(applyProtocolSelection(draft, value))}
            style={{ width: "100%" }}
          />
        </Field>
        <Field
          label={t("browserAi.config.baseUrl")}
          htmlFor="ai-config-base-url"
          help={t("browserAi.config.baseUrlHelp")}
        >
          <Input
            id="ai-config-base-url"
            data-testid="ai-config-base-url"
            value={draft.baseUrl}
            placeholder={t("browserAi.config.baseUrlPlaceholder")}
            spellCheck={false}
            autoComplete="off"
            status={configError === configFieldErrorKey("baseUrl") ? "error" : undefined}
            onChange={(event) => onDraftChange({ ...draft, baseUrl: event.target.value })}
          />
        </Field>
        <Field label={t("browserAi.config.model")} htmlFor="ai-config-model">
          <Input
            id="ai-config-model"
            data-testid="ai-config-model"
            value={draft.model}
            placeholder={t("browserAi.config.modelPlaceholder")}
            spellCheck={false}
            autoComplete="off"
            status={configError === configFieldErrorKey("model") ? "error" : undefined}
            onChange={(event) => onDraftChange({ ...draft, model: event.target.value })}
          />
        </Field>
        <Field
          label={t("browserAi.config.temperature")}
          htmlFor="ai-config-temperature"
          help={t("browserAi.config.temperatureHelp")}
        >
          <InputNumber
            id="ai-config-temperature"
            data-testid="ai-config-temperature"
            value={draft.temperature}
            min={0}
            max={1}
            step={0.1}
            style={{ width: "100%" }}
            onChange={(value) =>
              onDraftChange({
                ...draft,
                temperature: typeof value === "number" ? value : draft.temperature,
              })
            }
          />
        </Field>
        <Field label={t("browserAi.config.maxTokens")} htmlFor="ai-config-max-tokens">
          <InputNumber
            id="ai-config-max-tokens"
            data-testid="ai-config-max-tokens"
            value={draft.maxTokens}
            min={64}
            max={8192}
            step={64}
            style={{ width: "100%" }}
            onChange={(value) =>
              onDraftChange({
                ...draft,
                maxTokens: typeof value === "number" ? Math.round(value) : draft.maxTokens,
              })
            }
          />
        </Field>
        <div className="bp-full" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Field
            label={t("browserAi.config.apiKey")}
            htmlFor="ai-config-api-key"
            help={t("browserAi.config.apiKeyHelp")}
          >
            <Input.Password
              id="ai-config-api-key"
              data-testid="ai-config-api-key"
              value={keyInput}
              placeholder={t("browserAi.config.apiKeyPlaceholder")}
              autoComplete="new-password"
              spellCheck={false}
              status={configError === configFieldErrorKey("apiKey") ? "error" : undefined}
              onChange={(event) => onKeyInputChange(event.target.value)}
            />
          </Field>
          <Checkbox
            checked={remember}
            onChange={(event) => onRememberChange(event.target.checked)}
            data-testid="ai-config-remember-key"
          >
            {t("browserAi.config.rememberKey")}
          </Checkbox>
          <span className="bp-muted" style={{ fontSize: 12 }}>
            {t("browserAi.config.rememberKeyHelp")}
          </span>
          <div className="bp-actions">
            <Tag
              color={keyStatus.remembered ? "green" : "default"}
              data-testid="ai-config-key-status"
            >
              {keyStatusText}
            </Tag>
            <Popconfirm
              title={t("browserAi.config.deleteKeyConfirmTitle")}
              description={t("browserAi.config.deleteKeyConfirmBody")}
              okText={t("browserAi.config.deleteKeyOk")}
              cancelText={t("browserAi.config.deleteKeyCancel")}
              okButtonProps={{ danger: true }}
              disabled={!keyStatus.remembered}
              onConfirm={() => onDeleteKey()}
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={!keyStatus.remembered || undefined}
                data-testid="ai-config-delete-key"
              >
                {t("browserAi.config.deleteKey")}
              </Button>
            </Popconfirm>
          </div>
        </div>
      </div>
      {configError ? (
        <div style={{ marginTop: 12 }}>
          <Alert type="error" showIcon title={t(configError)} data-testid="ai-config-error" />
        </div>
      ) : null}
      {offline ? (
        <div style={{ marginTop: 12 }}>
          <Alert
            type="info"
            showIcon
            title={t("browserAi.config.offlineNote")}
            data-testid="ai-config-offline-note"
          />
        </div>
      ) : null}
      <div className="bp-actions" style={{ marginTop: 12 }}>
        <Button
          type="primary"
          loading={saving}
          disabled={testing || undefined}
          onClick={onSave}
          data-testid="ai-config-save"
        >
          {t("browserAi.config.save")}
        </Button>
        <Button
          loading={testing}
          disabled={offline || saving || undefined}
          onClick={onTest}
          data-testid="ai-config-test"
        >
          {t("browserAi.config.test")}
        </Button>
        <Tag color={dirty ? "orange" : "green"} data-testid="ai-config-status">
          {t(dirty ? "browserAi.config.statusUnsaved" : "browserAi.config.statusSaved")}
        </Tag>
      </div>
      {testResult ? (
        <div style={{ marginTop: 12 }}>
          {testResult.ok ? (
            <Alert
              type="success"
              showIcon
              title={t("browserAi.config.testSuccess", { ms: testResult.latencyMs ?? 0 })}
              data-testid="ai-config-test-result"
            />
          ) : (
            <AiErrorAlert
              error={{
                errorCode: testResult.errorCode ?? "ai.invalidResponse",
                params: testResult.params,
                detail: testResult.detail,
                status: testResult.status,
              }}
              testId="ai-config-test-result"
              titleKey="browserAi.config.testFailed"
            />
          )}
        </div>
      ) : null}
      <div style={{ marginTop: 12 }}>
        <Alert
          type="info"
          showIcon
          title={t("browserAi.cors.notice")}
          data-testid="ai-config-cors-notice"
        />
      </div>
    </section>
  );
}
