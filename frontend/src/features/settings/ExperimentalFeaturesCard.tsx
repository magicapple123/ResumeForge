// SPDX-License-Identifier: Apache-2.0
/**
 * 设置 · 界面与操作 · 实验性功能（Q4-C）。
 *
 * 默认关闭的测试开关：外部简历编辑、历史版本、制作台口述一条、岗位链接导入、
 * 投递台登录状态、模拟面试语音通话。即时保存、没有保存按钮（与语言卡、默认视图卡
 * 同一口径）；关闭只隐藏入口，不删除任何历史版本数据。
 */
import { Alert, Card, Space, Switch, Tag, Typography } from "antd";
import { t } from "../../i18n";
import type { MessageKey } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  setExperimentalFeature,
  useExperimentalFeature,
  type ExperimentalFeature,
} from "../experimental/experimentalFeatures";

interface ExperimentalRow {
  feature: ExperimentalFeature;
  labelKey: MessageKey;
  hintKey: MessageKey;
  testId: string;
}

const ROWS: readonly ExperimentalRow[] = [
  {
    feature: "externalResumeEdit",
    labelKey: "settings.experimental.edit.label",
    hintKey: "settings.experimental.edit.hint",
    testId: "switch-external-resume-edit",
  },
  {
    feature: "externalResumeRevisions",
    labelKey: "settings.experimental.revisions.label",
    hintKey: "settings.experimental.revisions.hint",
    testId: "switch-external-resume-revisions",
  },
  {
    feature: "resumeVoiceMemo",
    labelKey: "settings.experimental.voiceMemo.label",
    hintKey: "settings.experimental.voiceMemo.hint",
    testId: "switch-resume-voice-memo",
  },
  {
    feature: "jobUrlImport",
    labelKey: "settings.experimental.jobUrlImport.label",
    hintKey: "settings.experimental.jobUrlImport.hint",
    testId: "switch-job-url-import",
  },
  {
    feature: "applyLoginStatus",
    labelKey: "settings.experimental.applyLoginStatus.label",
    hintKey: "settings.experimental.applyLoginStatus.hint",
    testId: "switch-apply-login-status",
  },
  {
    feature: "interviewVoiceCall",
    labelKey: "settings.experimental.interviewVoiceCall.label",
    hintKey: "settings.experimental.interviewVoiceCall.hint",
    testId: "switch-interview-voice-call",
  },
];

function ExperimentalRowSwitch({ row }: { row: ExperimentalRow }) {
  const enabled = useExperimentalFeature(row.feature);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 16,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
        <Space size={8} wrap>
          <Typography.Text strong>{t(row.labelKey)}</Typography.Text>
          <Tag data-testid="beta-tag">{t("externalEdit.beta.tag")}</Tag>
        </Space>
        <Typography.Text type="secondary">{t(row.hintKey)}</Typography.Text>
      </div>
      <Switch
        checked={enabled}
        aria-label={t(row.labelKey)}
        data-testid={row.testId}
        onChange={(checked) => setExperimentalFeature(row.feature, checked)}
      />
    </div>
  );
}

export default function ExperimentalFeaturesCard() {
  useLocale();
  return (
    <Card
      title={t("settings.experimental.title")}
      className="settings-card"
      data-testid="experimental-features-card"
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        title={t("settings.experimental.warning")}
      />
      <Space orientation="vertical" size={16} style={{ display: "flex" }}>
        {ROWS.map((row) => (
          <ExperimentalRowSwitch key={row.feature} row={row} />
        ))}
      </Space>
      <Typography.Text
        type="secondary"
        className="settings-card-footnote"
        style={{ marginTop: 12 }}
      >
        {t("settings.experimental.autoSaveHint")}
      </Typography.Text>
    </Card>
  );
}
