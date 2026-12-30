// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Manual add / edit job form (S09): real validation, double-submit guard and failure recovery. */
import { Button, Form, Input, Modal } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import {
  emptyJobInput,
  jobToInput,
  normalizeJobInput,
  type JobInput,
} from "../../../features/jobs/jobFields";
import { createJob, updateJob, type JobRecord } from "../../../features/jobs/repository";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { useV3 } from "../../ui/context";

export interface JobFormModalProps {
  open: boolean;
  /** `null` adds a new job; an existing record is edited in place. */
  job: JobRecord | null;
  onClose: () => void;
  onSaved?: (job: JobRecord) => void;
}

interface FormValues {
  title: string;
  company: string;
  location: string;
  salary: string;
  job_type: string;
  tags: string;
  description: string;
}

function toValues(job: JobRecord | null): FormValues {
  const base = job ? jobToInput(job) : emptyJobInput();
  return {
    title: base.title,
    company: base.company,
    location: base.location,
    salary: base.salary,
    // New jobs start blank like the prototype; normalizeJobInput fills the default on save.
    job_type: job ? base.job_type : "",
    tags: job ? job.keywords.map((keyword) => keyword.name).join(",") : "",
    description: base.description,
  };
}

function tagNames(raw: string | undefined): { name: string }[] {
  const names = String(raw ?? "")
    .split(/[,\uFF0C]/)
    .map((name) => name.trim())
    .filter(Boolean);
  return names.map((name) => ({ name }));
}

export default function JobFormModal({ open, job, onClose, onSaved }: JobFormModalProps) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message } = useV3();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const title = Form.useWatch("title", form);
  const company = Form.useWatch("company", form);
  const canSave = Boolean((title ?? "").trim() && (company ?? "").trim());

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue(toValues(job));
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
      JSON.stringify(tagNames(raw)),
      id,
    ]);
  };

  const handleFinish = async (values: FormValues) => {
    if (saving) return;
    setSaving(true);
    try {
      const base: JobInput = job ? jobToInput(job) : emptyJobInput();
      // Untouched columns (requirements, source links, recognition source) stay on the record.
      const input = normalizeJobInput({
        ...base,
        title: values.title ?? "",
        company: values.company ?? "",
        location: values.location ?? "",
        salary: values.salary ?? "",
        job_type: values.job_type ?? "",
        description: values.description ?? "",
      });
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
        initialValues={toValues(job)}
        onFinish={(values) => void handleFinish(values)}
        onValuesChange={() => setDirty(true)}
      >
        <div className="stack compact">
          <div className="formgrid">
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_f7e2b452} name="title">
              <Input maxLength={128} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_company_label} name="company">
              <Input maxLength={128} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_590157b8} name="location">
              <Input maxLength={64} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.s_6822b55e} name="salary">
              <Input maxLength={64} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_type_label} name="job_type">
              <Input maxLength={32} />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }} label={V3.lite_job_tags_label} name="tags">
              <Input maxLength={128} />
            </Form.Item>
          </div>
          <Form.Item style={{ marginBottom: 0 }} label={V3.s_80802bc1} name="description">
            <Input.TextArea rows={5} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
