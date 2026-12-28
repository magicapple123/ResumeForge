// SPDX-License-Identifier: Apache-2.0
/** Create/edit job form. The mask never closes so unsaved edits are not lost by a stray click. */
import { Alert, Button, Form, Input, Modal, Select, Switch } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { errorText } from "../../ui/errorText";
import {
  JOB_FIELD_LIMITS,
  emptyJobInput,
  jobRecognitionOptions,
  jobStatusOptions,
  jobToInput,
  jobTypeOptions,
  normalizeJobInput,
  type JobInput,
} from "./jobFields";
import type { JobRecord } from "./repository";

interface JobFormModalProps {
  open: boolean;
  job: JobRecord | null;
  onCancel: () => void;
  onSubmit: (values: JobInput) => Promise<void>;
}

export default function JobFormModal({ open, job, onCancel, onSubmit }: JobFormModalProps) {
  const { t } = useI18n();
  const [form] = Form.useForm<JobInput>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);

  useEffect(() => {
    if (!open) return;
    setSubmitError(null);
    setSubmitting(false);
    form.resetFields();
    form.setFieldsValue(job ? jobToInput(job) : emptyJobInput());
  }, [open, job, form]);

  const currentValues = job ? jobToInput(job) : null;

  const handleCancel = () => {
    if (submitting) return;
    onCancel();
  };

  const handleFinish = async (values: JobInput) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmit(normalizeJobInput(values));
    } catch (error) {
      setSubmitError(error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={job ? t("browserJobs.form.editTitle") : t("browserJobs.form.createTitle")}
      onCancel={handleCancel}
      mask={{ closable: false }}
      closable={submitting ? false : undefined}
      keyboard={submitting ? false : undefined}
      destroyOnHidden
      width="min(760px, calc(100vw - 24px))"
      styles={{ body: { maxHeight: "70vh", overflowY: "auto" } }}
      data-testid="job-form-modal"
      footer={[
        <Button key="cancel" onClick={handleCancel} disabled={submitting || undefined}>
          {t("browserCommon.common.cancel")}
        </Button>,
        <Button
          key="save"
          type="primary"
          loading={submitting || undefined}
          onClick={() => form.submit()}
          data-testid="job-save-button"
        >
          {job ? t("browserJobs.form.editSubmit") : t("browserJobs.form.createSubmit")}
        </Button>,
      ]}
    >
      <Form
        form={form}
        layout="vertical"
        name="jobForm"
        onFinish={(values) => void handleFinish(values)}
        disabled={submitting || undefined}
      >
        {submitError ? (
          <Alert
            type="error"
            showIcon
            title={t("browserJobs.form.saveError")}
            description={errorText(t, submitError)}
            data-testid="job-form-error"
          />
        ) : null}
        <div className="bp-form-grid">
          <Form.Item
            className="bp-full"
            label={t("browserJobs.form.title")}
            name="title"
            rules={[
              {
                required: true,
                whitespace: true,
                message: t("browserJobs.form.titleRequired"),
              },
              {
                max: JOB_FIELD_LIMITS.title,
                message: t("browserJobs.form.tooLong", { max: JOB_FIELD_LIMITS.title }),
              },
            ]}
          >
            <Input
              data-testid="job-title-input"
              maxLength={JOB_FIELD_LIMITS.title}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.company")} name="company">
            <Input
              data-testid="job-company-input"
              maxLength={JOB_FIELD_LIMITS.company}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.location")} name="location">
            <Input
              data-testid="job-location-input"
              maxLength={JOB_FIELD_LIMITS.location}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.salary")} name="salary">
            <Input
              data-testid="job-salary-input"
              maxLength={JOB_FIELD_LIMITS.salary}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.jobType")} name="job_type">
            <Select
              data-testid="job-type-select"
              options={jobTypeOptions(t, currentValues?.job_type)}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.status")} name="status">
            <Select
              data-testid="job-status-select"
              options={jobStatusOptions(t, currentValues?.status)}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.recognitionSource")} name="recognition_source">
            <Select
              data-testid="job-recognition-source-select"
              options={jobRecognitionOptions(t, currentValues?.recognition_source)}
              style={{ width: "100%" }}
            />
          </Form.Item>
          <Form.Item label={t("browserJobs.form.originSource")} name="origin_source">
            <Input
              data-testid="job-origin-source-input"
              maxLength={JOB_FIELD_LIMITS.origin_source}
              autoComplete="off"
            />
          </Form.Item>
          <Form.Item className="bp-full" label={t("browserJobs.form.sourceUrl")} name="source_url">
            <Input
              data-testid="job-source-url-input"
              maxLength={JOB_FIELD_LIMITS.source_url}
              autoComplete="off"
              inputMode="url"
            />
          </Form.Item>
          <Form.Item
            className="bp-full"
            label={t("browserJobs.form.favorite")}
            name="favorite"
            valuePropName="checked"
          >
            <Switch data-testid="job-favorite-switch" />
          </Form.Item>
          <Form.Item
            className="bp-full"
            label={t("browserJobs.form.description")}
            name="description"
          >
            <Input.TextArea
              data-testid="job-description-input"
              rows={6}
              maxLength={JOB_FIELD_LIMITS.description}
              showCount
            />
          </Form.Item>
          <Form.Item
            className="bp-full"
            label={t("browserJobs.form.requirements")}
            name="requirements"
          >
            <Input.TextArea
              data-testid="job-requirements-input"
              rows={4}
              maxLength={JOB_FIELD_LIMITS.requirements}
              showCount
            />
          </Form.Item>
          <Form.Item
            className="bp-full"
            label={t("browserJobs.form.additionalInfo")}
            name="additional_info"
          >
            <Input.TextArea
              data-testid="job-additional-info-input"
              rows={3}
              maxLength={JOB_FIELD_LIMITS.additional_info}
              showCount
            />
          </Form.Item>
          <Form.Item className="bp-full" label={t("browserJobs.form.note")} name="note">
            <Input.TextArea
              data-testid="job-note-input"
              rows={3}
              maxLength={JOB_FIELD_LIMITS.note}
              showCount
            />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
