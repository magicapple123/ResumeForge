// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Manual add / edit job form (S09): real validation, double-submit guard and failure recovery. */
import { Button, Form, Input, Modal, Select } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { jobStatusOptions } from "../../../features/jobs/jobFields";
import { createJob, updateJob, type JobRecord } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";
import {
  jobFormLimits,
  jobInputFromForm,
  parseTagNames,
  toJobFormValues,
  type JobFormValues,
} from "./jobFormValues";

export interface JobFormModalProps {
  open: boolean;
  /** `null` adds a new job; an existing record is edited in place. */
  job: JobRecord | null;
  onClose: () => void;
  onSaved?: (job: JobRecord) => void;
}

const LIMITS = jobFormLimits();

export default function JobFormModal({ open, job, onClose, onSaved }: JobFormModalProps) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message } = useV3();
  const [form] = Form.useForm<JobFormValues>();
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const title = Form.useWatch("title", form);
  const company = Form.useWatch("company", form);
  const canSave = Boolean((title ?? "").trim() && (company ?? "").trim());

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(toJobFormValues(job));
    setDirty(false);
    setConfirming(false);
  }, [open, job, form]);

  const requestClose = () => {
    if (saving) return;
    if (!dirty) {
      onClose();
      return;
    }
    setConfirming(true);
  };

  const writeTags = async (id: number, raw: string | undefined) => {
    await platform.db.run("UPDATE job SET keywords = ? WHERE id = ?", [
      JSON.stringify(parseTagNames(raw)),
      id,
    ]);
  };

  const handleFinish = async (values: JobFormValues) => {
    if (saving) return;
    setSaving(true);
    try {
      // Untouched columns (requirements, source links, recognition source…) stay on the record.
      const input = jobInputFromForm(job, values);
      if (job) {
        const updated = await updateJob(platform.db, job.id, input);
        if (!updated) {
          message.error(V3.s_f0167141);
          refresh();
          onClose();
          return;
        }
        await writeTags(job.id, values.tags);
        message.success(V3.s_c9bc571c);
        setDirty(false);
        onSaved?.(updated);
      } else {
        const created = await createJob(platform.db, input);
        if (!created) {
          message.error(V3.s_34e2058b);
          return;
        }
        await writeTags(created.id, values.tags);
        message.success(V3.s_d2741ba2);
        setDirty(false);
        onSaved?.(created);
      }
      refresh();
      onClose();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={job ? V3.s_2f458441 : V3.lite_add_job}
      onCancel={requestClose}
      mask={{ closable: false }}
      width={680}
      destroyOnHidden
      footer={
        <Button
          type="primary"
          htmlType="submit"
          form="job-form"
          loading={saving || undefined}
          disabled={!canSave || undefined}
        >
          {V3.lite_job_save}
        </Button>
      }
    >
      {confirming ? (
        <div className="row between wrap">
          <span>
            {V3.s_a858e8aa}
            {V3.t_colon}
            {V3.s_cf91c791}
          </span>
          <div className="row">
            <Button onClick={() => setConfirming(false)}>{V3.s_3a481bc7}</Button>
            <Button danger onClick={onClose}>
              {V3.s_1cead06d}
            </Button>
          </div>
        </div>
      ) : null}
      <Form
        id="job-form"
        form={form}
        layout="vertical"
        initialValues={toJobFormValues(job)}
        onFinish={(values) => void handleFinish(values)}
        onValuesChange={() => setDirty(true)}
      >
        <div className="stack compact">
          <div className="formgrid">
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_f7e2b452} name="title">
              <Input maxLength={LIMITS.title} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_company_label} name="company">
              <Input maxLength={LIMITS.company} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_590157b8} name="location">
              <Input maxLength={LIMITS.location} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_6822b55e} name="salary">
              <Input maxLength={LIMITS.salary} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_type_label} name="job_type">
              <Input maxLength={LIMITS.job_type} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_62e951a6} name="status">
              <Select
                options={jobStatusOptions(t, job?.status || undefined)}
                placeholder={V3.s_62e951a6}
              />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_tags_label} name="tags">
              <Input maxLength={LIMITS.tags} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_bfc2924a} name="source_url">
              <Input maxLength={LIMITS.source_url} />
            </Form.Item>
          </div>
          <Form.Item style={{ marginBottom: 0 }} label={V3.s_80802bc1} name="description">
            <Input.TextArea rows={4} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }} label={V3.s_1b54982f} name="requirements">
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }} label={V3.s_af0bee42} name="additional_info">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_note} name="note">
            <Input.TextArea rows={2} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
