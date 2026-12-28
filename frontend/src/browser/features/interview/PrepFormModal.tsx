// SPDX-License-Identifier: Apache-2.0
/** Create/edit modal for a manual prep set: three fixed question groups, at least one question overall. */
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, App, Button, Form, Input, Modal, Select, Space } from "antd";
import { useEffect, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import { QUESTION_BANK_TYPES } from "../../../types/interview";
import ErrorAlert from "./ErrorAlert";
import { prepFormInitial } from "./forms";
import { collectPrepGroups } from "./helpers";
import {
  formatJobLabel,
  formatResumeLabel,
  jobOptionsWithSnapshot,
  prepTypeText,
  resumeOptionsWithSnapshot,
} from "./labels";
import { createPrepRecord, updatePrepRecord } from "./repository";
import type { JobOption, PrepFormValues, PrepRecord, ResumeOption } from "./types";

interface Props {
  db: BrowserDatabasePort;
  open: boolean;
  record: PrepRecord | null;
  jobs: readonly JobOption[];
  resumes: readonly ResumeOption[];
  onCancel: () => void;
  onSaved: () => void;
}

export default function PrepFormModal({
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
  const [form] = Form.useForm<PrepFormValues>();
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [validationError, setValidationError] = useState<MessageKey | null>(null);
  const jobOptions = jobOptionsWithSnapshot(jobs, record);
  const resumeOptions = resumeOptionsWithSnapshot(resumes, record);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(prepFormInitial(record));
  }, [open, record, form]);

  const handleJobChange = (value: number | null | undefined) => {
    const selected = value == null ? undefined : jobOptions.find((job) => job.id === value);
    if (selected) form.setFieldsValue({ title: selected.title });
  };

  const handleFinish = async (values: PrepFormValues) => {
    if (saving) return;
    const collected = collectPrepGroups(values.groups);
    if (!collected.ok) {
      setValidationError(collected.errorKey);
      return;
    }
    setValidationError(null);
    const jobId = values.job_id ?? null;
    const resumeId = values.resume_id ?? null;
    const selectedJob = jobId == null ? undefined : jobOptions.find((job) => job.id === jobId);
    const selectedResume =
      resumeId == null ? undefined : resumeOptions.find((resume) => resume.id === resumeId);
    const typedTitle = (values.title ?? "").trim();
    const payload = {
      job_id: jobId,
      job_title: typedTitle || (selectedJob ? selectedJob.title : (record?.job_title ?? "")),
      company: selectedJob ? selectedJob.company : (record?.company ?? ""),
      resume_id: resumeId,
      resume_title: selectedResume ? selectedResume.title : (record?.resume_title ?? ""),
      groups: collected.groups,
    };
    setSaving(true);
    setSubmitError(null);
    try {
      if (record)
        await updatePrepRecord(db, record.id, { ...payload, model: record.model || "manual" });
      else await createPrepRecord(db, payload);
      message.success(t("browserInterview.prep.saved"));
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
          ? t("browserInterview.prep.form.editTitle")
          : t("browserInterview.prep.form.createTitle")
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
            data-testid="prep-save-button"
          >
            {t("browserInterview.prep.save")}
          </Button>
        </Space>
      }
    >
      <div data-testid="prep-form-modal">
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
        <Form
          form={form}
          key={record?.id ?? "new"}
          initialValues={prepFormInitial(record)}
          layout="vertical"
          onFinish={(values) => void handleFinish(values)}
          onValuesChange={() => {
            if (submitError) setSubmitError(null);
            if (validationError) setValidationError(null);
          }}
        >
          <div className="bp-form-grid">
            <Form.Item label={t("browserInterview.prep.field.job")} name="job_id">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={t("browserInterview.prep.placeholder.job")}
                options={jobOptions.map((job) => ({ value: job.id, label: formatJobLabel(job) }))}
                notFoundContent={t("browserInterview.common.noOptions")}
                onChange={(value) => handleJobChange(value)}
                data-testid="prep-job-select"
              />
            </Form.Item>
            <Form.Item label={t("browserInterview.prep.field.resume")} name="resume_id">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder={t("browserInterview.prep.placeholder.resume")}
                options={resumeOptions.map((resume) => ({
                  value: resume.id,
                  label: formatResumeLabel(resume),
                }))}
                notFoundContent={t("browserInterview.common.noOptions")}
                data-testid="prep-resume-select"
              />
            </Form.Item>
          </div>
          <Form.Item label={t("browserInterview.prep.field.title")} name="title">
            <Input
              maxLength={128}
              placeholder={t("browserInterview.prep.placeholder.title")}
              data-testid="prep-title-input"
            />
          </Form.Item>
          <Alert
            type="info"
            showIcon
            title={t("browserInterview.prep.hint.groups")}
            style={{ marginBottom: 12 }}
          />
          {QUESTION_BANK_TYPES.map((type, groupIndex) => (
            <section key={type} style={{ marginBottom: 16 }}>
              <h3 style={{ margin: "0 0 8px", fontSize: 15 }}>{prepTypeText(type, t)}</h3>
              <Form.List name={["groups", groupIndex, "questions"]}>
                {(fields, { add, remove }) => (
                  <Space orientation="vertical" size={8} style={{ width: "100%" }}>
                    {fields.map((field) => (
                      <div key={field.key} className="bp-card" style={{ padding: 10 }}>
                        <Form.Item
                          name={[field.name, "question"]}
                          label={t("browserInterview.prep.field.question")}
                          style={{ marginBottom: 8 }}
                        >
                          <Input.TextArea
                            data-testid="prep-question-input"
                            autoSize={{ minRows: 1, maxRows: 4 }}
                            placeholder={t("browserInterview.prep.placeholder.question")}
                          />
                        </Form.Item>
                        <div className="bp-form-grid">
                          <Form.Item
                            name={[field.name, "purpose"]}
                            label={t("browserInterview.prep.field.purpose")}
                            style={{ marginBottom: 8 }}
                          >
                            <Input
                              data-testid="prep-purpose-input"
                              placeholder={t("browserInterview.prep.placeholder.purpose")}
                            />
                          </Form.Item>
                          <Form.Item
                            name={[field.name, "answer_hint"]}
                            label={t("browserInterview.prep.field.answerHint")}
                            style={{ marginBottom: 8 }}
                          >
                            <Input
                              data-testid="prep-answer-hint-input"
                              placeholder={t("browserInterview.prep.placeholder.answerHint")}
                            />
                          </Form.Item>
                        </div>
                        <Button
                          danger
                          size="small"
                          className="bp-touch-target"
                          icon={<DeleteOutlined />}
                          onClick={() => remove(field.name)}
                          data-testid={`prep-remove-question-${groupIndex}-${field.name}`}
                        >
                          {t("browserInterview.prep.group.remove")}
                        </Button>
                      </div>
                    ))}
                    <Button
                      icon={<PlusOutlined />}
                      className="bp-touch-target"
                      onClick={() => add({ question: "", purpose: "", answer_hint: "" })}
                      data-testid={`prep-add-question-${groupIndex}`}
                    >
                      {t("browserInterview.prep.group.add")}
                    </Button>
                  </Space>
                )}
              </Form.List>
            </section>
          ))}
        </Form>
      </div>
    </Modal>
  );
}
