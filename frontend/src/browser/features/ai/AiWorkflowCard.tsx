// SPDX-License-Identifier: Apache-2.0
/** Workflow card: mode switch, workflow + local record selection, instructions and run controls. */
import { FileTextOutlined, SendOutlined } from "@ant-design/icons";
import { Alert, Button, Checkbox, Input, Segmented, Select, Tag } from "antd";
import type { ReactNode } from "react";
import EmptyState from "../../../components/common/EmptyState";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { AiConsentState, AiDataType, AiMode, AiWorkflowId } from "../../core/ai/types";
import { WORKFLOW_DESC_KEYS, WORKFLOW_OPTIONS, dataTypeLabel } from "./aiCopy";
import type { AiJobOption, AiResumeOption } from "./aiRepository";
import { ROUTES, jobOptionLabel, resumeOptionLabel, type PolishFieldOption } from "./aiViewModel";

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

export interface AiWorkflowCardProps {
  workflow: AiWorkflowId;
  effectiveMode: AiMode;
  offline: boolean;
  jobs: AiJobOption[];
  resumes: AiResumeOption[];
  jobId: number | null;
  resumeId: number | null;
  polishFields: PolishFieldOption[];
  polishFieldKey: string | null;
  includeJobContext: boolean;
  instructions: string;
  profileBlocks: number;
  missing: MessageKey[];
  scopes: AiDataType[];
  running: boolean;
  promptBusy: boolean;
  consentState: AiConsentState | null;
  onModeChange: (mode: AiMode) => void;
  onWorkflowChange: (workflow: AiWorkflowId) => void;
  onJobChange: (jobId: number | null) => void;
  onResumeChange: (resumeId: number | null) => void;
  onPolishFieldChange: (key: string | null) => void;
  onIncludeJobContextChange: (checked: boolean) => void;
  onInstructionsChange: (value: string) => void;
  onRun: () => void;
  onCancelRun: () => void;
  onPreparePrompt: () => void;
  onRevokeConsent: () => void;
  onNavigate: (path: string) => void;
}

export default function AiWorkflowCard({
  workflow,
  effectiveMode,
  offline,
  jobs,
  resumes,
  jobId,
  resumeId,
  polishFields,
  polishFieldKey,
  includeJobContext,
  instructions,
  profileBlocks,
  missing,
  scopes,
  running,
  promptBusy,
  consentState,
  onModeChange,
  onWorkflowChange,
  onJobChange,
  onResumeChange,
  onPolishFieldChange,
  onIncludeJobContextChange,
  onInstructionsChange,
  onRun,
  onCancelRun,
  onPreparePrompt,
  onRevokeConsent,
  onNavigate,
}: AiWorkflowCardProps) {
  const { t } = useI18n();
  const ready = missing.length === 0;
  const wantsJob = workflow !== "resume_polish" || includeJobContext;
  const wantsResume =
    workflow === "job_match" || workflow === "interview_prep" || workflow === "resume_polish";
  const wantsField = workflow === "resume_polish";
  const wantsProfile = workflow === "resume_generate";
  const jobEmpty = (
    <EmptyState
      inline
      description={t("browserAi.workbench.jobEmpty")}
      actionLabel={t("browserAi.workbench.addJob")}
      onAction={() => onNavigate(ROUTES.jobs)}
    />
  );
  const resumeEmpty = (
    <EmptyState
      inline
      description={t("browserAi.workbench.resumeEmpty")}
      actionLabel={t("browserAi.workbench.addResume")}
      onAction={() => onNavigate(ROUTES.resumes)}
    />
  );
  return (
    <section className="bp-card" data-testid="ai-workflow-card" aria-labelledby="ai-workflow-title">
      <h2 id="ai-workflow-title" className="bp-card-title">
        {t("browserAi.workbench.title")}
      </h2>
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 12 }}>
        <span className="bp-muted">{t("browserAi.workbench.mode")}</span>
        <div data-testid="ai-mode-select">
          <Segmented
            block
            value={effectiveMode}
            onChange={(value) => onModeChange(value as AiMode)}
            options={[
              { label: t("browserAi.workbench.mode.direct"), value: "direct", disabled: offline },
              { label: t("browserAi.workbench.mode.manual"), value: "manual" },
            ]}
          />
        </div>
        <span className="bp-muted" data-testid="ai-mode-desc">
          {t(
            effectiveMode === "direct"
              ? "browserAi.workbench.modeDirectDesc"
              : "browserAi.workbench.modeManualDesc",
          )}
        </span>
      </div>
      <div className="bp-form-grid">
        <div className="bp-full" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <Field label={t("browserAi.workbench.workflow")} htmlFor="ai-workflow-select">
            <Select
              id="ai-workflow-select"
              data-testid="ai-workflow-select"
              value={workflow}
              showSearch
              optionFilterProp="label"
              options={WORKFLOW_OPTIONS.map((option) => ({
                value: option.value,
                label: t(option.labelKey),
              }))}
              onChange={(value) => onWorkflowChange(value as AiWorkflowId)}
              style={{ width: "100%" }}
            />
          </Field>
          <span className="bp-muted" data-testid="ai-workflow-desc">
            {t(WORKFLOW_DESC_KEYS[workflow])}
          </span>
        </div>
        {wantsJob ? (
          <Field label={t("browserAi.workbench.job")} htmlFor="ai-job-select">
            {jobs.length === 0 ? (
              <div data-testid="ai-job-empty">{jobEmpty}</div>
            ) : (
              <Select
                id="ai-job-select"
                data-testid="ai-job-select"
                allowClear
                showSearch
                optionFilterProp="label"
                value={jobId ?? undefined}
                placeholder={t("browserAi.workbench.jobPlaceholder")}
                options={jobs.map((job) => ({ value: job.id, label: jobOptionLabel(job) }))}
                notFoundContent={jobEmpty}
                onChange={(value) => onJobChange((value as number | undefined) ?? null)}
                style={{ width: "100%" }}
              />
            )}
          </Field>
        ) : null}
        {wantsResume ? (
          <Field label={t("browserAi.workbench.resume")} htmlFor="ai-resume-select">
            {resumes.length === 0 ? (
              <div data-testid="ai-resume-empty">{resumeEmpty}</div>
            ) : (
              <Select
                id="ai-resume-select"
                data-testid="ai-resume-select"
                allowClear
                showSearch
                optionFilterProp="label"
                value={resumeId ?? undefined}
                placeholder={t("browserAi.workbench.resumePlaceholder")}
                options={resumes.map((resume) => ({
                  value: resume.id,
                  label: resumeOptionLabel(resume),
                }))}
                notFoundContent={resumeEmpty}
                onChange={(value) => onResumeChange((value as number | undefined) ?? null)}
                style={{ width: "100%" }}
              />
            )}
          </Field>
        ) : null}
        {wantsField && resumeId !== null ? (
          <Field label={t("browserAi.workbench.polishField")} htmlFor="ai-polish-field-select">
            {polishFields.length === 0 ? (
              <div data-testid="ai-polish-field-empty">
                <EmptyState
                  inline
                  description={t("browserAi.workbench.polishFieldEmpty")}
                  actionLabel={t("browserAi.workbench.openResume")}
                  onAction={() => onNavigate(ROUTES.resumes)}
                />
              </div>
            ) : (
              <Select
                id="ai-polish-field-select"
                data-testid="ai-polish-field-select"
                showSearch
                optionFilterProp="label"
                value={polishFieldKey ?? undefined}
                placeholder={t("browserAi.workbench.polishFieldPlaceholder")}
                options={polishFields.map((field) => ({ value: field.key, label: field.label }))}
                onChange={(value) => onPolishFieldChange((value as string | undefined) ?? null)}
                style={{ width: "100%" }}
              />
            )}
          </Field>
        ) : null}
        {wantsField ? (
          <div className="bp-full" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <Checkbox
              checked={includeJobContext}
              onChange={(event) => onIncludeJobContextChange(event.target.checked)}
              data-testid="ai-include-job-context"
            >
              {t("browserAi.workbench.includeJobContext")}
            </Checkbox>
            <span className="bp-muted" style={{ fontSize: 12, lineHeight: 1.5 }}>
              {t("browserAi.workbench.includeJobContextHelp")}
            </span>
          </div>
        ) : null}
        {wantsProfile ? (
          <div className="bp-full" data-testid="ai-profile-summary">
            {profileBlocks === 0 ? (
              <EmptyState
                inline
                description={t("browserAi.workbench.profileEmpty")}
                actionLabel={t("browserAi.workbench.addProfile")}
                onAction={() => onNavigate(ROUTES.profile)}
              />
            ) : (
              <Alert
                type="info"
                showIcon
                title={t("browserAi.workbench.profileReady", { count: profileBlocks })}
              />
            )}
          </div>
        ) : null}
        <div className="bp-full">
          <Field
            label={t("browserAi.workbench.instructions")}
            htmlFor="ai-instructions"
            help={t("browserAi.workbench.instructionsHelp")}
          >
            <Input.TextArea
              id="ai-instructions"
              data-testid="ai-instructions"
              rows={2}
              value={instructions}
              placeholder={t("browserAi.workbench.instructionsPlaceholder")}
              onChange={(event) => onInstructionsChange(event.target.value)}
            />
          </Field>
        </div>
      </div>
      {!ready ? (
        <div style={{ marginTop: 12 }}>
          <Alert
            type="info"
            showIcon
            title={t("browserAi.workbench.inputNotReady", {
              items: missing.map((key) => t(key)).join(", "),
            })}
            data-testid="ai-input-hint"
          />
        </div>
      ) : null}
      <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
        {effectiveMode === "direct" ? (
          <>
            <div className="bp-actions" data-testid="ai-consent-row">
              {consentState ? (
                <Tag
                  color={consentState.granted ? "green" : "orange"}
                  data-testid="ai-consent-status"
                >
                  {t(
                    consentState.granted ? "browserAi.consent.granted" : "browserAi.consent.needed",
                  )}
                </Tag>
              ) : null}
              {scopes.length > 0 ? (
                <span className="bp-muted" data-testid="ai-scope-summary">
                  {t("browserAi.workbench.scopeSummary", {
                    scopes: scopes.map((scope) => dataTypeLabel(scope, t)).join(", "),
                  })}
                </span>
              ) : null}
              <Button
                type="link"
                size="small"
                danger
                onClick={onRevokeConsent}
                data-testid="ai-revoke-consent"
              >
                {t("browserAi.consent.revoke")}
              </Button>
            </div>
            <div className="bp-actions">
              <Button
                type="primary"
                icon={<SendOutlined />}
                loading={running}
                disabled={!ready || offline || running || undefined}
                onClick={onRun}
                data-testid="ai-run-button"
              >
                {t("browserAi.workbench.run")}
              </Button>
              {running ? (
                <Button onClick={onCancelRun} data-testid="ai-cancel-button">
                  {t("browserAi.workbench.cancel")}
                </Button>
              ) : null}
              {running ? (
                <span className="bp-muted" data-testid="ai-running-hint">
                  {t("browserAi.workbench.running")}
                </span>
              ) : null}
              {offline ? (
                <span className="bp-muted" data-testid="ai-run-offline-hint">
                  {t("browserAi.workbench.runOffline")}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <div className="bp-actions">
              <Button
                type="primary"
                icon={<FileTextOutlined />}
                loading={promptBusy}
                disabled={!ready || promptBusy || undefined}
                onClick={onPreparePrompt}
                data-testid="ai-generate-prompt"
              >
                {t("browserAi.workbench.generatePrompt")}
              </Button>
            </div>
            <span className="bp-muted">{t("browserAi.workbench.manualNoNetwork")}</span>
          </>
        )}
      </div>
    </section>
  );
}
