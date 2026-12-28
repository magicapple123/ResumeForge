// SPDX-License-Identifier: Apache-2.0
/** Create/edit modal for an interview review; unknown analysis keys and stored suggestions survive edits. */
import { Alert, App, Button, Form, Input, Modal, Select, Space } from "antd";
import { useEffect, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import ErrorAlert from "./ErrorAlert";
import { reviewFormInitial } from "./forms";
import { mergeAnalysis, reviewHasContent, splitLines } from "./helpers";
import {
  formatJobLabel,
  formatResumeLabel,
  jobOptionsWithSnapshot,
  resumeOptionsWithSnapshot,
} from "./labels";
import { createReviewRecord, updateReviewRecord } from "./repository";
import type { JobOption, ResumeOption, ReviewFormValues, ReviewRecord } from "./types";

interface Props {
  db: BrowserDatabasePort;
  open: boolean;
  record: ReviewRecord | null;
  jobs: readonly JobOption[];
  resumes: readonly ResumeOption[];
  onCancel: () => void;
  onSaved: () => void;
}

export default function ReviewFormModal({
  db,
  open,
  record,
  jobs,
  resumes,
  onCancel,
  onSaved,
}: Props) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const [form] = Form.useForm<ReviewFormValues>();
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [validationError, setValidationError] = useState<MessageKey | null>(null);
  const jobOptions = jobOptionsWithSnapshot(jobs, record);
  const resumeOptions = resumeOptionsWithSnapshot(resumes, record);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(reviewFormInitial(record));
  }, [open, record, form]);

  // Selecting a job snapshots company and role title only when those fields are still empty.
  const handleJobChange = (value: number | null | undefined) => {
    const selected = value == null ? undefined : jobOptions.find((job) => job.id === value);
    if (!selected) return;
    const current = form.getFieldsValue();
    const patch: Partial<ReviewFormValues> = {};
    if (!(current.company ?? "").trim() && selected.company) patch.company = selected.company;
    if (!(current.job_title ?? "").trim() && selected.title) patch.job_title = selected.title;
    if (Object.keys(patch).length > 0) form.setFieldsValue(patch);
  };

  const handleFinish = async (values: ReviewFormValues) => {
    if (saving) return;
    const company = (values.company ?? "").trim();
    const jobTitleInput = (values.job_title ?? "").trim();
    const questions = splitLines(values.questions);
    const analysis = mergeAnalysis(record?.analysis, {
      question: values.analysis_question,
      framework: values.framework,
      keyPoints: values.key_points,
      followUp: values.follow_up,
      pitfalls: values.pitfalls,
    });
    if (!reviewHasContent(company, jobTitleInput, questions, analysis)) {
      setValidationError("browserInterview.review.needContent");
      return;
    }
    setValidationError(null);
    const jobId = values.job_id ?? null;
    const resumeId = values.resume_id ?? null;
    const selectedJob = jobId == null ? undefined : jobOptions.find((job) => job.id === jobId);
    const selectedResume =
      resumeId == null ? undefined : resumeOptions.find((resume) => resume.id === resumeId);
    const payload = {
      job_id: jobId,
      job_title: jobTitleInput || selectedJob?.title || "",
      company: company || selectedJob?.company || "",
      resume_id: resumeId,
      resume_title: selectedResume ? selectedResume.title : (record?.resume_title ?? ""),
      questions,
      analysis,
    };
    setSaving(true);
    setSubmitError(null);
    try {
      if (record)
        await updateReviewRecord(db, record.id, { ...payload, suggestions: record.suggestions });
      else await createReviewRecord(db, payload);
      message.success(t("browserInterview.review.saved"));
      onSaved();
    } catch (error) {
      setSubmitError(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={
        record
          ? t("browserInterview.review.form.editTitle")
          : t("browserInterview.review.form.createTitle")
      }
      width={760}
      mask={{ closable: false }}
      keyboard={!saving}
      closable={saving ? false : undefined}
      onCancel={saving ? undefined : onCancel}
      destroyOnHidden
      styles={{ body: { maxHeight: "72vh", overflowY: "auto" } }}
      footer={
        <Space wrap>
          <Button className="bp-touch-target" onClick={onCancel} disabled={saving || undefined}>
            {t("browserCommon.common.cancel")}
          </Button>
          <Button
            type="primary"
            className="bp-touch-target"
            loading={saving}
            onClick={() => form.submit()}
            data-testid="review-save-button"
          >
            {t("browserInterview.review.save")}
          </Button>
        </Space>
      }
    >
      <div data-testid="review-form-modal">
        {submitError ? (
          <ErrorAlert
            error={submitError}
            onRetry={() => form.submit()}
            description={t("browserInterview.form.errorHelp")}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        {validationError ? (
          <Alert type="warning" showIcon title={t(validationError)} style={{ marginBottom: 12 }} />
        ) : null}
        {record && record.suggestions.length > 0 ? (
          <Alert
            type="info"
            showIcon
            title={t("browserInterview.review.suggestionsTitle")}
            description={t("browserInterview.review.suggestionsBody", {
              count: record.suggestions.length,
            })}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <Form
          form={form}
          key={record?.id ?? "new"}
          initialValues={reviewFormInitial(record)}
          layout="vertical"
          onFinish={(values) => void handleFinish(values)}
          onValuesChange={() => {
            if (submitError) setSubmitError(null);
            if (validationError) setValidationError(null);
          }}
        >
          <div className="bp-form-grid">
            <Form.Item label={t("browserInterview.review.field.job")} name="job_id">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={t("browserInterview.review.field.job")}
                options={jobOptions.map((job) => ({ value: job.id, label: formatJobLabel(job) }))}
                notFoundContent={t("browserInterview.common.noOptions")}
                onChange={(value) => handleJobChange(value)}
                data-testid="review-job-select"
              />
            </Form.Item>
            <Form.Item label={t("browserInterview.review.field.company")} name="company">
              <Input maxLength={128} data-testid="review-company-input" />
            </Form.Item>
            <Form.Item label={t("browserInterview.review.field.jobTitle")} name="job_title">
              <Input maxLength={128} data-testid="review-job-title-input" />
            </Form.Item>
          </div>
          <Form.Item label={t("browserInterview.review.field.resume")} name="resume_id">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={t("browserInterview.review.field.resume")}
              options={resumeOptions.map((resume) => ({
                value: resume.id,
                label: formatResumeLabel(resume),
              }))}
              notFoundContent={t("browserInterview.common.noOptions")}
              data-testid="review-resume-select"
            />
          </Form.Item>
          <Form.Item
            label={t("browserInterview.review.field.questions")}
            name="questions"
            extra={t("browserInterview.review.hint.questions")}
          >
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 8 }}
              placeholder={t("browserInterview.review.placeholder.questions")}
              data-testid="review-question-input"
            />
          </Form.Item>
          <h3 style={{ margin: "4px 0 10px", fontSize: 15 }}>
            {t("browserInterview.review.analysisTitle")}
          </h3>
          <Form.Item
            label={t("browserInterview.review.field.analysisQuestion")}
            name="analysis_question"
          >
            <Input
              placeholder={t("browserInterview.review.placeholder.analysisQuestion")}
              data-testid="review-analysis-question-input"
            />
          </Form.Item>
          <Form.Item label={t("browserInterview.review.field.framework")} name="framework">
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 5 }}
              placeholder={t("browserInterview.review.placeholder.framework")}
              data-testid="review-framework-input"
            />
          </Form.Item>
          <div className="bp-form-grid">
            <Form.Item
              label={t("browserInterview.review.field.keyPoints")}
              name="key_points"
              extra={t("browserInterview.review.hint.lines")}
            >
              <Input.TextArea
                autoSize={{ minRows: 2, maxRows: 6 }}
                placeholder={t("browserInterview.review.placeholder.keyPoints")}
                data-testid="review-keypoints-input"
              />
            </Form.Item>
            <Form.Item
              label={t("browserInterview.review.field.followUp")}
              name="follow_up"
              extra={t("browserInterview.review.hint.lines")}
            >
              <Input.TextArea
                autoSize={{ minRows: 2, maxRows: 6 }}
                placeholder={t("browserInterview.review.placeholder.followUp")}
                data-testid="review-followup-input"
              />
            </Form.Item>
          </div>
          <Form.Item
            label={t("browserInterview.review.field.pitfalls")}
            name="pitfalls"
            extra={t("browserInterview.review.hint.lines")}
          >
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 6 }}
              placeholder={t("browserInterview.review.placeholder.pitfalls")}
              data-testid="review-pitfalls-input"
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
}
