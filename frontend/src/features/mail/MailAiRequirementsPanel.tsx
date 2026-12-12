// SPDX-License-Identifier: Apache-2.0
/** AI drafting bar (prototype `.ai-draft-bar` + `.ai-custom-panel`): compact header, collapsible requirements. */
import { Alert, Button, Checkbox, Collapse, Input, Select } from "antd";
import { useLocale } from "../../i18n/i18nContext";
import { t } from "../../i18n";
import type { MailAiRequirementsIn, MailAiStatus } from "./types";

interface Props {
  aiStatus: MailAiStatus | undefined;
  requirements: MailAiRequirementsIn;
  onChange: (value: MailAiRequirementsIn) => void;
  saveDefaults: boolean;
  onSaveDefaultsChange: (value: boolean) => void;
  generating: boolean;
  onGenerate: () => void;
  error: string;
  /** Q-10：起草任务还在服务端跑（弹窗关掉又打开时的提示；取消在页头任务条上）。 */
  runningHint?: string;
  hasPreview: boolean;
  onOpenPreview: () => void;
}

const TONES = [
  ["professional", "mail.compose.aiToneProfessional"],
  ["sincere", "mail.compose.aiToneSincere"],
  ["formal", "mail.compose.aiToneFormal"],
] as const;
const LENGTHS = [
  ["short", "mail.compose.aiLengthShort"],
  ["standard", "mail.compose.aiLengthStandard"],
  ["detailed", "mail.compose.aiLengthDetailed"],
] as const;
const LANGUAGES = [
  ["auto", "mail.compose.aiLanguageAuto"],
  ["zh", "mail.compose.aiLanguageZh"],
  ["en", "mail.compose.aiLanguageEn"],
] as const;

export default function MailAiRequirementsPanel({
  aiStatus,
  requirements,
  onChange,
  saveDefaults,
  onSaveDefaultsChange,
  generating,
  onGenerate,
  error,
  runningHint = "",
  hasPreview,
  onOpenPreview,
}: Props) {
  useLocale();
  const configured = Boolean(aiStatus?.configured);

  const customPanel = (
    <div className="rf-mail-ai-custom">
      <label className="rf-mail-form-label" htmlFor="rf-mail-ai-instruction">
        {t("mail.compose.aiInstruction")}
      </label>
      <Input.TextArea
        id="rf-mail-ai-instruction"
        className="rf-mail-ai-instruction"
        rows={2}
        maxLength={2000}
        value={requirements.instruction}
        placeholder={t("mail.compose.aiInstructionPlaceholder")}
        onChange={(event) => onChange({ ...requirements, instruction: event.target.value })}
      />
      <div className="rf-mail-ai-grid">
        <label className="rf-mail-ai-field">
          <span>{t("mail.compose.aiTone")}</span>
          <Select
            value={requirements.tone || undefined}
            placeholder={t("mail.compose.aiTone")}
            aria-label={t("mail.compose.aiTone")}
            options={TONES.map(([value, key]) => ({ value, label: t(key) }))}
            onChange={(value) => onChange({ ...requirements, tone: value })}
          />
        </label>
        <label className="rf-mail-ai-field">
          <span>{t("mail.compose.aiLength")}</span>
          <Select
            value={requirements.length || undefined}
            placeholder={t("mail.compose.aiLength")}
            aria-label={t("mail.compose.aiLength")}
            options={LENGTHS.map(([value, key]) => ({ value, label: t(key) }))}
            onChange={(value) => onChange({ ...requirements, length: value })}
          />
        </label>
        <label className="rf-mail-ai-field">
          <span>{t("mail.compose.aiLanguage")}</span>
          <Select
            value={requirements.language || undefined}
            placeholder={t("mail.compose.aiLanguage")}
            aria-label={t("mail.compose.aiLanguage")}
            options={LANGUAGES.map(([value, key]) => ({ value, label: t(key) }))}
            onChange={(value) => onChange({ ...requirements, language: value })}
          />
        </label>
      </div>
      <div className="rf-mail-ai-custom-foot">
        <Checkbox
          checked={saveDefaults}
          onChange={(event) => onSaveDefaultsChange(event.target.checked)}
        >
          {t("mail.compose.aiSaveDefaults")}
        </Checkbox>
        <span className="rf-mail-form-hint">{t("mail.compose.aiCurrentFirst")}</span>
      </div>
      <p className="rf-mail-form-hint">{t("mail.compose.aiContext")}</p>
    </div>
  );

  return (
    <section className="rf-mail-ai-bar" aria-label={t("mail.compose.aiTitle")}>
      <div className="rf-mail-ai-head">
        <span className="rf-mail-ai-title">
          <span aria-hidden="true">✦</span> {t("mail.compose.aiTitle")}
        </span>
        <span className="rf-mail-ai-head-actions">
          {hasPreview ? (
            <Button type="link" size="small" onClick={onOpenPreview}>
              {t("mail.compose.aiPreview")}
            </Button>
          ) : null}
          <Button
            size="small"
            type="primary"
            loading={generating}
            disabled={!configured || undefined}
            onClick={onGenerate}
          >
            {generating ? t("mail.compose.aiGenerating") : t("mail.compose.aiGenerate")}
          </Button>
        </span>
      </div>
      {!configured ? (
        <Alert type="warning" showIcon title={t("mail.compose.aiUnavailable")} />
      ) : null}
      <Collapse
        ghost
        size="small"
        className="rf-mail-ai-collapse"
        items={[
          {
            key: "custom",
            label: t("mail.compose.aiInstruction"),
            children: customPanel,
          },
        ]}
      />
      {error ? <Alert type="error" showIcon title={error} /> : null}
      {runningHint ? <Alert type="info" showIcon title={runningHint} /> : null}
    </section>
  );
}
