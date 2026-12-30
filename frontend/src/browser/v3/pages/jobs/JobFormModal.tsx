// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Manual add / edit job form (S09): real validation, double-submit guard and failure recovery. */
import { Button, Form, Input, Modal, Select } from "antd";
import { useEffect, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import {
  emptyJobInput,
  jobStatusOptions,
  jobToInput,
  jobTypeOptions,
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
  status: string;
  description: string;
  requirements: string;
  note: string;
}

function toValues(job: JobRecord | null): FormValues {
  const base = job ? jobToInput(job) : emptyJobInput();
  return {
    title: base.title,
    company: base.company,
    location: base.location,
    salary: base.salary,
    job_type: base.job_type,
    status: base.status,
    description: base.description,
    requirements: base.requirements,
    note: base.note,
  };
}

export default function JobFormModal({ open, job, onClose, onSaved }: JobFormModalProps) {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { refresh, message } = useV3();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);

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
        status: values.status ?? "",
        description: values.description ?? "",
        requirements: values.requirements ?? "",
        note: values.note ?? "",
      });
      if (job) {
        const updated = await updateJob(platform.db, job.id, input);
        if (!updated) {
          message.error(V3.s_f0167141);
          refresh();
          onClose();
          return;
        }
        message.success(V3.s_c9bc571c);
        setDirty(false);
        onSaved?.(updated);
      } else {
        const created = await createJob(platform.db, input);
        if (!created) {
          message.error(V3.s_34e2058b);
          return;
        }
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
      title={job ? V3.s_2f458441 : V3.s_0766b68e}
      onCancel={requestClose}
      mask={{ closable: false }}
      width={580}
      destroyOnHidden
      footer={
        <div className="row end">
          <Button type="primary" htmlType="submit" form="job-form" loading={saving || undefined}>
            {V3.s_a48ea550}
          </Button>
        </div>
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
        <div className="fields double">
          <Form.Item
            className="whole"
            label={V3.s_f7e2b452}
            name="title"
            rules={[{ required: true, whitespace: true, message: V3.s_9b994618 }]}
          >
            <Input maxLength={128} placeholder={V3.s_85eaf063} />
          </Form.Item>
          <Form.Item label={V3.s_5d80806d} name="company">
            <Input maxLength={128} placeholder={V3.s_da8723b7} />
          </Form.Item>
          <Form.Item label={V3.s_590157b8} name="location">
            <Input maxLength={64} placeholder={V3.s_8398c5b6} />
          </Form.Item>
          <Form.Item label={V3.s_e4e46c72} name="job_type">
            <Select options={jobTypeOptions(t, job?.job_type)} />
          </Form.Item>
          <Form.Item label={V3.s_6822b55e} name="salary">
            <Input maxLength={64} placeholder={V3.s_93ecb591} />
          </Form.Item>
          <Form.Item label={V3.s_62e951a6} name="status">
            <Select options={jobStatusOptions(t, job?.status)} />
          </Form.Item>
          <Form.Item className="whole" label={V3.s_80802bc1} name="description">
            <Input.TextArea rows={4} placeholder={V3.s_af4fb837} />
          </Form.Item>
          <Form.Item className="whole" label={V3.s_1b54982f} name="requirements">
            <Input.TextArea rows={4} />
          </Form.Item>
          <Form.Item className="whole" label={V3.s_e0361480} name="note">
            <Input.TextArea rows={3} placeholder={V3.s_c6485879} />
          </Form.Item>
        </div>
      </Form>
    </Modal>
  );
}
