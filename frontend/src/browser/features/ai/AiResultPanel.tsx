// SPDX-License-Identifier: Apache-2.0
/** Result panel: error or structured result, apply actions and apply feedback. */
import { BulbOutlined, EditOutlined, FileAddOutlined, SaveOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Divider, Space, Tag } from "antd";
import EmptyState from "../../../components/common/EmptyState";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import { MODE_LABEL_KEYS, providerText, workflowLabel } from "./aiCopy";
import AiCardHeading from "./AiCardHeading";
import AiErrorAlert from "./AiErrorAlert";
import AiResultView from "./AiResultView";
import type { AiErrorLike, AiResultState } from "./aiTypes";

export interface AiResultPanelProps {
  result: AiResultState | null;
  runError: AiErrorLike | null;
  applied: boolean;
  appliedTitle: string;
  applyBusy: boolean;
  applyError: MessageKey | null;
  savedHistory: boolean;
  historyBusy: boolean;
  onSaveHistory: () => void;
  onCreateResume: () => void;
  onWriteBack: () => void;
  onSavePrep: () => void;
  onOpenResumes: () => void;
  onOpenPrep: () => void;
}

export default function AiResultPanel({
  result,
  runError,
  applied,
  appliedTitle,
  applyBusy,
  applyError,
  savedHistory,
  historyBusy,
  onSaveHistory,
  onCreateResume,
  onWriteBack,
  onSavePrep,
  onOpenResumes,
  onOpenPrep,
}: AiResultPanelProps) {
  const { t } = useI18n();
  const workflow = result?.workflow;
  const canWriteBack = Boolean(
    result && result.fieldRef && result.fieldLabel && result.expectedValue !== null,
  );
  const isHistoryPrimary = workflow === "jd_analysis" || workflow === "job_match";
  return (
    <Card
      data-testid="ai-result-panel"
      aria-labelledby="ai-result-title"
      title={
        <AiCardHeading
          id="ai-result-title"
          icon={<BulbOutlined />}
          title={t("browserAi.workbench.resultTitle")}
        />
      }
    >
      <div className="browser-ai-stack">
        {runError ? <AiErrorAlert error={runError} testId="ai-run-error" /> : null}
        {!result && !runError ? (
          <div data-testid="ai-result-empty">
            <EmptyState inline description={t("browserAi.workbench.resultEmpty")} />
          </div>
        ) : null}
        {result ? (
          <>
            <div className="browser-ai-tag-row">
              <Tag color={result.mode === "direct" ? "blue" : "default"}>
                {t(MODE_LABEL_KEYS[result.mode])}
              </Tag>
              <Tag>{workflowLabel(result.workflow, t)}</Tag>
              <span className="browser-ai-field-help" data-testid="ai-result-meta">
                {t("browserAi.workbench.resultSource", {
                  provider: providerText(result.provider, t),
                  model: result.model || "—",
                })}
              </span>
            </div>
            <AiResultView workflow={result.workflow} result={result.result} />
            <Divider className="browser-ai-divider" />
            {workflow === "resume_polish" ? (
              canWriteBack ? (
                <span className="browser-ai-field-help" data-testid="ai-write-back-target">
                  {t("browserAi.action.writeBackTarget", { field: result.fieldLabel ?? "—" })}
                </span>
              ) : (
                <Alert
                  type="warning"
                  showIcon
                  title={t("browserAi.action.writeBackFieldRequired")}
                  data-testid="ai-write-back-missing"
                />
              )
            ) : null}
            {applyError ? (
              <Alert type="error" showIcon title={t(applyError)} data-testid="ai-action-error" />
            ) : null}
            {applied ? (
              <Alert
                type="success"
                showIcon
                data-testid="ai-action-success"
                title={
                  workflow === "resume_generate"
                    ? t("browserAi.action.resumeCreated", { title: appliedTitle || "—" })
                    : workflow === "resume_polish"
                      ? t("browserAi.action.writeBackDone")
                      : t("browserAi.action.prepSaved")
                }
                action={
                  workflow === "resume_generate" ? (
                    <Button size="small" onClick={onOpenResumes} data-testid="ai-open-resumes">
                      {t("browserAi.action.openResumes")}
                    </Button>
                  ) : workflow === "interview_prep" ? (
                    <Button size="small" onClick={onOpenPrep} data-testid="ai-open-prep">
                      {t("browserAi.action.openPrep")}
                    </Button>
                  ) : undefined
                }
              />
            ) : null}
            <Space wrap size={[8, 8]} align="center" data-testid="ai-result-actions">
              {workflow === "resume_generate" ? (
                <Button
                  type="primary"
                  icon={<FileAddOutlined />}
                  loading={applyBusy}
                  disabled={applied || applyBusy || undefined}
                  onClick={onCreateResume}
                  data-testid="ai-action-create-resume"
                >
                  {t(applied ? "browserAi.action.applied" : "browserAi.action.createResume")}
                </Button>
              ) : null}
              {workflow === "resume_polish" ? (
                <Button
                  type="primary"
                  icon={<EditOutlined />}
                  loading={applyBusy}
                  disabled={applied || applyBusy || !canWriteBack || undefined}
                  onClick={onWriteBack}
                  data-testid="ai-action-write-back"
                >
                  {t(applied ? "browserAi.action.applied" : "browserAi.action.writeBack")}
                </Button>
              ) : null}
              {workflow === "interview_prep" ? (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={applyBusy}
                  disabled={applied || applyBusy || undefined}
                  onClick={onSavePrep}
                  data-testid="ai-action-save-prep"
                >
                  {t(applied ? "browserAi.action.applied" : "browserAi.action.savePrep")}
                </Button>
              ) : null}
              <Button
                type={isHistoryPrimary ? "primary" : "default"}
                icon={<SaveOutlined />}
                loading={historyBusy}
                disabled={savedHistory || historyBusy || undefined}
                onClick={onSaveHistory}
                data-testid="ai-action-save-history"
              >
                {t(savedHistory ? "browserAi.action.historySaved" : "browserAi.action.saveHistory")}
              </Button>
            </Space>
          </>
        ) : null}
      </div>
    </Card>
  );
}
