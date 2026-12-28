// SPDX-License-Identifier: Apache-2.0
/** Two import entries: JSON batches with per-item skip reasons, and one pasted JD form. */
import { Alert, App, Button, Form, Input, Modal, Select } from "antd";
import { useEffect, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import { errorText } from "../../ui/errorText";
import { JOB_FIELD_LIMITS, jobTypeOptions, type Translate } from "./jobFields";
import {
  parseJobImportJson,
  validatePastedJob,
  type JobImportErrorCode,
  type JobImportField,
  type JobImportIssue,
  type JobImportIssueCode,
  type JobImportSkipped,
} from "./importJobs";
import { createJobs } from "./repository";

type ImportMode = "json" | "text";

interface JobImportModalProps {
  open: boolean;
  db: BrowserDatabasePort;
  onClose: () => void;
  onImported: () => void;
}

interface ImportTextValues {
  title: string;
  company?: string;
  location?: string;
  salary?: string;
  job_type?: string;
  source_url?: string;
  origin_source?: string;
  note?: string;
  description?: string;
}

interface ImportOutcome {
  status: "done" | "rejected";
  imported: number;
  skipped: JobImportSkipped[];
  total: number;
  errorCode?: JobImportErrorCode;
}

const IMPORT_FIELD_LABEL_KEYS: Record<JobImportField, MessageKey> = {
  title: "browserJobs.form.title",
  company: "browserJobs.form.company",
  location: "browserJobs.form.location",
  salary: "browserJobs.form.salary",
  job_type: "browserJobs.form.jobType",
  status: "browserJobs.form.status",
  description: "browserJobs.form.description",
  requirements: "browserJobs.form.requirements",
  additional_info: "browserJobs.form.additionalInfo",
  source_url: "browserJobs.form.sourceUrl",
  origin_source: "browserJobs.form.originSource",
  note: "browserJobs.form.note",
  favorite: "browserJobs.import.fieldFavorite",
  item: "browserJobs.import.item",
};

const IMPORT_ERROR_KEYS: Record<JobImportErrorCode, MessageKey> = {
  empty: "browserJobs.import.error.empty",
  "invalid-json": "browserJobs.import.error.invalidJson",
  "unsupported-shape": "browserJobs.import.error.unsupportedShape",
};

const ISSUE_REASON_KEYS: Record<Exclude<JobImportIssueCode, "too-long">, MessageKey> = {
  required: "browserJobs.import.issue.required",
  "invalid-type": "browserJobs.import.issue.invalidType",
  "invalid-option": "browserJobs.import.issue.invalidOption",
  "invalid-favorite": "browserJobs.import.issue.invalidFavorite",
  "not-object": "browserJobs.import.issue.notObject",
};

function issueReason(issue: JobImportIssue, t: Translate): string {
  if (issue.code === "too-long") {
    return t("browserJobs.import.issue.tooLong", { max: issue.max ?? 0 });
  }
  return t(ISSUE_REASON_KEYS[issue.code]);
}

function formatIssues(issues: JobImportIssue[], t: Translate): string {
  return issues
    .map((issue) => {
      if (issue.field === "item") return issueReason(issue, t);
      const fieldLabel = t(IMPORT_FIELD_LABEL_KEYS[issue.field]);
      return t("browserJobs.import.issueLine", {
        field: fieldLabel,
        reason: issueReason(issue, t),
      });
    })
    .join(t("browserJobs.import.reasonJoin"));
}

export default function JobImportModal({ open, db, onClose, onImported }: JobImportModalProps) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const [form] = Form.useForm<ImportTextValues>();
  const [mode, setMode] = useState<ImportMode>("json");
  const [jsonText, setJsonText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const [saveError, setSaveError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setMode("json");
    setJsonText("");
    setOutcome(null);
    setSaveError(null);
    setSubmitting(false);
    form.resetFields();
  }, [open, form]);

  const clearOutcome = () => {
    setOutcome(null);
    setSaveError(null);
  };

  const handleCancel = () => {
    if (submitting) return;
    onClose();
  };

  const switchMode = (next: ImportMode) => {
    if (submitting) return;
    setMode(next);
    clearOutcome();
  };

  const importText = async (values: ImportTextValues) => {
    const validation = validatePastedJob({ ...values, description: values.description ?? "" });
    if (!validation.input) {
      setOutcome({
        status: "rejected",
        imported: 0,
        skipped: [{ index: 0, title: values.title ?? "", issues: validation.issues }],
        total: 1,
      });
      return;
    }
    setSubmitting(true);
    setSaveError(null);
    try {
      const created = await createJobs(db, [validation.input]);
      setOutcome({ status: "done", imported: created.length, skipped: [], total: 1 });
      message.success(t("browserJobs.toast.imported", { count: created.length }));
      onImported();
    } catch (error) {
      setSaveError(error);
    } finally {
      setSubmitting(false);
    }
  };

  const importJson = async () => {
    const parsed = parseJobImportJson(jsonText);
    if (parsed.errorCode) {
      setOutcome({
        status: "rejected",
        imported: 0,
        skipped: [],
        total: parsed.total,
        errorCode: parsed.errorCode,
      });
      return;
    }
    if (parsed.valid.length === 0) {
      setOutcome({ status: "rejected", imported: 0, skipped: parsed.skipped, total: parsed.total });
      return;
    }
    setSubmitting(true);
    setSaveError(null);
    try {
      const created = await createJobs(db, parsed.valid);
      setOutcome({
        status: "done",
        imported: created.length,
        skipped: parsed.skipped,
        total: parsed.total,
      });
      message.success(t("browserJobs.toast.imported", { count: created.length }));
      onImported();
    } catch (error) {
      setSaveError(error);
    } finally {
      setSubmitting(false);
    }
  };

  const doing = outcome?.status === "done";
  const skippedCount = outcome?.skipped.length ?? 0;
  const submitLabel = doing
    ? t("browserJobs.import.done")
    : mode === "json"
      ? t("browserJobs.import.submitJson")
      : t("browserJobs.import.submitText");

  const handleSubmit = () => {
    if (submitting) return;
    if (doing) {
      onClose();
      return;
    }
    if (mode === "json") void importJson();
    else form.submit();
  };

  return (
    <Modal
      open={open}
      title={t("browserJobs.import.title")}
      onCancel={handleCancel}
      mask={{ closable: false }}
      closable={submitting ? false : undefined}
      keyboard={submitting ? false : undefined}
      destroyOnHidden
      width="min(760px, calc(100vw - 24px))"
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
      data-testid="jobs-import-modal"
      footer={
        doing
          ? [
              <Button
                key="done"
                type="primary"
                onClick={handleSubmit}
                data-testid="jobs-import-submit"
              >
                {submitLabel}
              </Button>,
            ]
          : [
              <Button key="cancel" onClick={handleCancel} disabled={submitting || undefined}>
                {t("browserCommon.common.cancel")}
              </Button>,
              <Button
                key="submit"
                type="primary"
                loading={submitting || undefined}
                onClick={handleSubmit}
                data-testid="jobs-import-submit"
              >
                {submitLabel}
              </Button>,
            ]
      }
    >
      <div
        className="bp-toolbar jobs-import-modes"
        role="tablist"
        aria-label={t("browserJobs.import.title")}
      >
        <Button
          role="tab"
          aria-selected={mode === "json"}
          type={mode === "json" ? "primary" : "default"}
          disabled={submitting || undefined}
          onClick={() => switchMode("json")}
          data-testid="jobs-import-mode-json"
        >
          {t("browserJobs.import.modeJson")}
        </Button>
        <Button
          role="tab"
          aria-selected={mode === "text"}
          type={mode === "text" ? "primary" : "default"}
          disabled={submitting || undefined}
          onClick={() => switchMode("text")}
          data-testid="jobs-import-mode-text"
        >
          {t("browserJobs.import.modeText")}
        </Button>
      </div>
      <div hidden={mode !== "json"} role="tabpanel" className="jobs-import-panel">
        <p className="bp-muted">{t("browserJobs.import.jsonHint")}</p>
        <label className="jobs-import-label" htmlFor="jobs-import-json">
          {t("browserJobs.import.jsonLabel")}
        </label>
        <Input.TextArea
          id="jobs-import-json"
          data-testid="jobs-import-json"
          value={jsonText}
          rows={9}
          spellCheck={false}
          disabled={submitting || undefined}
          placeholder={t("browserJobs.import.jsonPlaceholder")}
          onChange={(event) => {
            setJsonText(event.target.value);
            clearOutcome();
          }}
        />
      </div>
      <div hidden={mode !== "text"} role="tabpanel" className="jobs-import-panel">
        <p className="bp-muted">{t("browserJobs.import.textHint")}</p>
        <Form
          form={form}
          layout="vertical"
          name="jobImportText"
          onFinish={(values) => void importText(values)}
          onValuesChange={clearOutcome}
          disabled={submitting || undefined}
        >
          <div className="bp-form-grid">
            <Form.Item
              className="bp-full"
              label={t("browserJobs.import.titleLabel")}
              name="title"
              rules={[
                { required: true, whitespace: true, message: t("browserJobs.form.titleRequired") },
                {
                  max: JOB_FIELD_LIMITS.title,
                  message: t("browserJobs.form.tooLong", { max: JOB_FIELD_LIMITS.title }),
                },
              ]}
            >
              <Input
                data-testid="jobs-import-title"
                maxLength={JOB_FIELD_LIMITS.title}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.companyLabel")} name="company">
              <Input
                data-testid="jobs-import-company"
                maxLength={JOB_FIELD_LIMITS.company}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.locationLabel")} name="location">
              <Input
                data-testid="jobs-import-location"
                maxLength={JOB_FIELD_LIMITS.location}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.salaryLabel")} name="salary">
              <Input
                data-testid="jobs-import-salary"
                maxLength={JOB_FIELD_LIMITS.salary}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.jobTypeLabel")} name="job_type">
              <Select
                data-testid="jobs-import-type"
                options={jobTypeOptions(t)}
                style={{ width: "100%" }}
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.sourceUrlLabel")} name="source_url">
              <Input
                data-testid="jobs-import-source-url"
                maxLength={JOB_FIELD_LIMITS.source_url}
                autoComplete="off"
                inputMode="url"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.originSourceLabel")} name="origin_source">
              <Input
                data-testid="jobs-import-origin-source"
                maxLength={JOB_FIELD_LIMITS.origin_source}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item label={t("browserJobs.import.noteLabel")} name="note">
              <Input
                data-testid="jobs-import-note"
                maxLength={JOB_FIELD_LIMITS.note}
                autoComplete="off"
              />
            </Form.Item>
            <Form.Item
              className="bp-full"
              label={t("browserJobs.import.jdLabel")}
              name="description"
            >
              <Input.TextArea
                data-testid="jobs-import-text"
                rows={7}
                maxLength={JOB_FIELD_LIMITS.description}
                showCount
                placeholder={t("browserJobs.import.jdPlaceholder")}
              />
            </Form.Item>
          </div>
        </Form>
      </div>
      {saveError ? (
        <Alert
          type="error"
          showIcon
          title={t("browserJobs.import.error.saveFailed")}
          description={errorText(t, saveError)}
          data-testid="jobs-import-error"
        />
      ) : null}
      {outcome ? (
        <div className="jobs-import-result" data-testid="jobs-import-result">
          {doing ? (
            <Alert
              type={skippedCount > 0 ? "warning" : "success"}
              showIcon
              title={t("browserJobs.import.resultSummary", {
                imported: outcome.imported,
                skipped: skippedCount,
              })}
              data-testid="jobs-import-summary"
            />
          ) : outcome.errorCode ? (
            <Alert
              type="error"
              showIcon
              title={t(IMPORT_ERROR_KEYS[outcome.errorCode])}
              data-testid="jobs-import-summary"
            />
          ) : (
            <Alert
              type="error"
              showIcon
              title={t("browserJobs.import.error.noValid")}
              description={t("browserJobs.import.resultSummary", {
                imported: 0,
                skipped: skippedCount,
              })}
              data-testid="jobs-import-summary"
            />
          )}
          {outcome.skipped.length > 0 ? (
            <div>
              <div className="jobs-import-skipped-title">
                {t("browserJobs.import.skippedTitle")}
              </div>
              <ul className="jobs-import-skipped" data-testid="jobs-import-skipped">
                {outcome.skipped.map((entry) => (
                  <li key={entry.index} data-testid={`jobs-import-skipped-${entry.index}`}>
                    <strong>
                      {entry.title
                        ? t("browserJobs.import.skippedItem", {
                            index: entry.index + 1,
                            title: entry.title,
                          })
                        : t("browserJobs.import.skippedItemNoTitle", { index: entry.index + 1 })}
                    </strong>
                    <span>{formatIssues(entry.issues, t)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
