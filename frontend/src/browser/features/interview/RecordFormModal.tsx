// SPDX-License-Identifier: Apache-2.0
/** Create/edit modal for an interview record; source is fixed to "self" in the repository. */
import { App, Button, Form, Input, Modal, Select, Space, AutoComplete } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserDatabasePort } from "../../platform/contracts";
import ErrorAlert from "./ErrorAlert";
import { recordFormInitial } from "./forms";
import { isValidDateOnly, parseTags, splitLines } from "./helpers";
import {
  DIFFICULTY_OPTIONS,
  ROUND_TYPE_OPTIONS,
  formatJobLabel,
  jobOptionsWithSnapshot,
} from "./labels";
import { createExperienceRecord, updateExperienceRecord } from "./repository";
import type { ExperienceRecord, JobOption, RecordFormValues } from "./types";

interface Props {
  db: BrowserDatabasePort;
  open: boolean;
  record: ExperienceRecord | null;
  jobs: readonly JobOption[];
  onCancel: () => void;
  onSaved: () => void;
}

export default function RecordFormModal({ db, open, record, jobs, onCancel, onSaved }: Props) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const [form] = Form.useForm<RecordFormValues>();
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const jobOptions = jobOptionsWithSnapshot(jobs, record);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(recordFormInitial(record));
  }, [open, record, form]);

  // Selecting a job snapshots company/position only when those fields are still empty.
  const handleJobChange = (value: number | null | undefined) => {
    const selected = value == null ? undefined : jobOptions.find((job) => job.id === value);
    if (!selected) return;
    const current = form.getFieldsValue();
    const patch: Partial<RecordFormValues> = {};
    if (!(current.company ?? "").trim()) patch.company = selected.company;
    if (!(current.position ?? "").trim()) patch.position = selected.title;
    if (Object.keys(patch).length > 0) form.setFieldsValue(patch);
  };

  const handleFinish = async (values: RecordFormValues) => {
    if (saving) return;
    const payload = {
      title: (values.title ?? "").trim(),
      company: (values.company ?? "").trim(),
      position: (values.position ?? "").trim(),
      job_id: values.job_id ?? null,
      content: values.content ?? "",
      questions: splitLines(values.questions),
      tags: parseTags(values.tags),
      difficulty: (values.difficulty ?? "").trim(),
      round_type: (values.round_type ?? "").trim(),
      interview_date: (values.interview_date ?? "").trim(),
    };
    setSaving(true);
    setSubmitError(null);
    try {
      if (record) await updateExperienceRecord(db, record.id, payload);
      else await createExperienceRecord(db, payload);
      message.success(t("browserInterview.record.saved"));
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
          ? t("browserInterview.record.form.editTitle")
          : t("browserInterview.record.form.createTitle")
      }
      width={720}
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
            data-testid="record-save-button"
          >
            {t("browserInterview.record.save")}
          </Button>
        </Space>
      }
    >
      <div data-testid="record-form-modal">
        {submitError ? (
          <ErrorAlert
            error={submitError}
            onRetry={() => form.submit()}
            description={t("browserInterview.form.errorHelp")}
            style={{ marginBottom: 12 }}
          />
        ) : null}
        <Form
          form={form}
          key={record?.id ?? "new"}
          initialValues={recordFormInitial(record)}
          layout="vertical"
          onFinish={(values) => void handleFinish(values)}
          onValuesChange={() => {
            if (submitError) setSubmitError(null);
          }}
        >
          <Form.Item
            label={t("browserInterview.record.field.title")}
            name="title"
            rules={[
              {
                required: true,
                whitespace: true,
                message: t("browserInterview.form.titleRequired"),
              },
            ]}
          >
            <Input
              maxLength={200}
              placeholder={t("browserInterview.record.placeholder.title")}
              data-testid="record-title-input"
            />
          </Form.Item>
          <Form.Item label={t("browserInterview.record.field.job")} name="job_id">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={t("browserInterview.record.placeholder.job")}
              options={jobOptions.map((job) => ({ value: job.id, label: formatJobLabel(job) }))}
              notFoundContent={t("browserInterview.common.noOptions")}
              onChange={(value) => handleJobChange(value)}
              data-testid="record-job-select"
            />
          </Form.Item>
          <div className="bp-form-grid">
            <Form.Item label={t("browserInterview.record.field.company")} name="company">
              <Input
                maxLength={128}
                placeholder={t("browserInterview.record.placeholder.company")}
                data-testid="record-company-input"
              />
            </Form.Item>
            <Form.Item label={t("browserInterview.record.field.position")} name="position">
              <Input
                maxLength={128}
                placeholder={t("browserInterview.record.placeholder.position")}
                data-testid="record-position-input"
              />
            </Form.Item>
          </div>
          <div className="bp-form-grid">
            <Form.Item
              label={t("browserInterview.record.field.date")}
              name="interview_date"
              rules={[
                {
                  validator: (_rule, value: string | undefined) => {
                    const text = (value ?? "").trim();
                    if (!text || isValidDateOnly(text)) return Promise.resolve();
                    return Promise.reject(new Error(t("browserInterview.form.invalidDate")));
                  },
                },
              ]}
            >
              <Input
                maxLength={10}
                placeholder={t("browserInterview.record.placeholder.date")}
                data-testid="record-date-input"
              />
            </Form.Item>
            <Form.Item
              label={t("browserInterview.record.field.round")}
              name="round_type"
              extra={t("browserInterview.record.hint.round")}
            >
              <AutoComplete
                allowClear
                options={ROUND_TYPE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
                placeholder={t("browserInterview.record.placeholder.round")}
                data-testid="record-round-input"
              />
            </Form.Item>
            <Form.Item label={t("browserInterview.record.field.difficulty")} name="difficulty">
              <AutoComplete
                allowClear
                options={DIFFICULTY_OPTIONS.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
                placeholder={t("browserInterview.record.placeholder.difficulty")}
                data-testid="record-difficulty-input"
              />
            </Form.Item>
          </div>
          <Form.Item
            label={t("browserInterview.record.field.tags")}
            name="tags"
            extra={t("browserInterview.record.hint.tags")}
          >
            <Input
              placeholder={t("browserInterview.record.placeholder.tags")}
              data-testid="record-tags-input"
            />
          </Form.Item>
          <Form.Item
            label={t("browserInterview.record.field.questions")}
            name="questions"
            extra={t("browserInterview.record.hint.questions")}
          >
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 8 }}
              placeholder={t("browserInterview.record.placeholder.questions")}
              data-testid="record-questions-input"
            />
          </Form.Item>
          <Form.Item label={t("browserInterview.record.field.content")} name="content">
            <Input.TextArea
              autoSize={{ minRows: 4, maxRows: 10 }}
              placeholder={t("browserInterview.record.placeholder.content")}
              data-testid="record-content-input"
            />
          </Form.Item>
        </Form>
      </div>
    </Modal>
  );
}
