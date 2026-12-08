// SPDX-License-Identifier: Apache-2.0
/**
 * Assistant mail scope (default OFF, sensitive). Also holds the AI-recognition consent
 * so both data-boundary switches live in one place.
 */
import { Alert, Button, Radio, Select, Switch } from "antd";
import { useState } from "react";
import MailModal from "./MailModal";
import { useApi } from "../../hooks/useApi";
import { useToast } from "../../hooks/useToast";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import {
  getAssistantScope,
  getMailSettings,
  updateAssistantScope,
  updateMailSettings,
} from "./api";
import type {
  MailAccount,
  MailAiStatus,
  MailAssistantScope,
  MailAssistantScopeMode,
  MailSettings,
} from "./types";

interface Props {
  accounts: MailAccount[];
  aiStatus: MailAiStatus | undefined;
  initialThreadId: number | null;
  onClose: () => void;
  onSaved: () => void;
}

export default function MailAssistantScopeModal({
  accounts,
  aiStatus,
  initialThreadId,
  onClose,
  onSaved,
}: Props) {
  useLocale();
  const toast = useToast();
  const scopeApi = useApi(() => getAssistantScope(), []);
  const settingsApi = useApi(() => getMailSettings(), []);
  const [draft, setDraft] = useState<MailAssistantScope | null>(null);
  const [aiClassify, setAiClassify] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const scope = draft ?? scopeApi.data ?? null;
  const settings: MailSettings | undefined = settingsApi.data;
  const classify = aiClassify ?? settings?.ai_classify_enabled ?? false;
  const aiConfigured = aiStatus?.configured ?? settings?.ai_configured ?? false;

  // Render-time guarded initialisation (the repo's pattern): only when data first
  // arrives, so user edits are never overwritten by a late response.
  if (draft === null && scopeApi.data) setDraft(scopeApi.data);
  if (aiClassify === null && settings) setAiClassify(settings.ai_classify_enabled);

  const update = (patch: Partial<MailAssistantScope>) => {
    if (!scope) return;
    setDraft({ ...scope, ...patch });
  };

  const save = async () => {
    if (!scope) return;
    if (scope.enabled && scope.scope === "accounts" && scope.account_ids.length === 0) {
      setError(t("mail.scope.needAccounts"));
      return;
    }
    setError("");
    setSaving(true);
    try {
      await updateAssistantScope({
        enabled: scope.enabled,
        scope: scope.scope,
        account_ids: scope.scope === "accounts" ? scope.account_ids : [],
        thread_id: scope.scope === "current_thread" ? (scope.thread_id ?? initialThreadId) : null,
      });
      if (settings && classify !== settings.ai_classify_enabled) {
        await updateMailSettings({ ai_classify_enabled: classify });
      }
      toast.success(t("mail.scope.saved"));
      onSaved();
      onClose();
    } catch (saveError) {
      setError(t("mail.scope.failed", { message: (saveError as Error).message }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <MailModal
      width={680}
      closable={!saving}
      keyboard={!saving}
      title={t("mail.scope.title")}
      onCancel={saving ? undefined : onClose}
      footer={[
        <Button
          key="save"
          type="primary"
          loading={saving}
          disabled={!scope || undefined}
          onClick={save}
        >
          {t("mail.scope.save")}
        </Button>,
      ]}
    >
      {scopeApi.error ? <Alert type="error" showIcon title={t("mail.scope.loadFailed")} /> : null}
      <div className="rf-mail-scope-enable">
        <Switch
          checked={Boolean(scope?.enabled)}
          onChange={(checked) => update({ enabled: checked })}
          aria-label={t("mail.scope.enable")}
        />
        <span className="rf-mail-scope-enable-copy">
          <span className="rf-mail-scope-title">{t("mail.scope.enable")}</span>
          <span className="rf-mail-form-hint">
            {scope?.enabled ? t("mail.scope.enableHint") : t("mail.scope.disabledHint")}
          </span>
        </span>
      </div>
      <Radio.Group
        className="rf-mail-scope-modes"
        value={scope?.scope ?? "job"}
        disabled={!scope?.enabled || undefined}
        onChange={(event) => update({ scope: event.target.value as MailAssistantScopeMode })}
      >
        <Radio value="job">{t("mail.scope.mode.job")}</Radio>
        <Radio value="current_thread">{t("mail.scope.mode.current_thread")}</Radio>
        <Radio value="accounts">{t("mail.scope.mode.accounts")}</Radio>
        <Radio value="all">{t("mail.scope.mode.all")}</Radio>
      </Radio.Group>
      {scope?.scope === "accounts" ? (
        <Select
          mode="multiple"
          className="rf-mail-scope-accounts"
          value={scope.account_ids}
          placeholder={t("mail.scope.accounts")}
          aria-label={t("mail.scope.accounts")}
          disabled={!scope.enabled || undefined}
          options={accounts.map((account) => ({
            value: account.id,
            label: account.label || account.email_address,
          }))}
          onChange={(value: number[]) => update({ account_ids: value })}
        />
      ) : null}
      <p className="rf-mail-form-hint">{t("mail.scope.defaultJob")}</p>
      <p className="rf-mail-form-hint">{t("mail.scope.readOnlyHint")}</p>

      <div className="rf-mail-scope-enable rf-mail-scope-ai">
        <Switch
          checked={classify}
          disabled={!aiConfigured || undefined}
          onChange={(checked) => setAiClassify(checked)}
          aria-label={t("mail.settings.aiClassify")}
        />
        <span className="rf-mail-scope-enable-copy">
          <span className="rf-mail-scope-title">{t("mail.settings.aiClassify")}</span>
          <span className="rf-mail-form-hint">
            {aiConfigured
              ? t("mail.settings.aiClassifyHint")
              : t("mail.settings.aiClassifyUnavailable")}
          </span>
        </span>
      </div>
      {error ? <Alert type="error" showIcon title={error} /> : null}
    </MailModal>
  );
}
