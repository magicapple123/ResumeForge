// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Modal form to create/edit an interview prep set (question_bank_record). */
import { Alert, Button, Input, Modal, Select } from "antd";
import { useState } from "react";
import { QUESTION_BANK_TYPES, type QuestionBankGroup } from "../../../../types/interview";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { createPrepRecord, updatePrepRecord } from "../../../features/interview/repository";
import type { JobOption, PrepRecord } from "../../../features/interview/types";
import { formatJobLabel } from "../../../features/interview/labels";

interface Props {
  record: PrepRecord | null;
  jobs: readonly JobOption[];
  onClose: () => void;
  onSaved: (text: string) => void;
}

type GroupText = Record<string, string>;

function initialText(record: PrepRecord | null): GroupText {
  const text: GroupText = {};
  for (const type of QUESTION_BANK_TYPES) {
    const group = record?.groups.find((item) => item.type === type);
    text[type] = (group?.questions ?? [])
      .map((item) => item.question.trim())
      .filter(Boolean)
      .join("\n");
  }
  return text;
}

function buildGroups(record: PrepRecord | null, text: GroupText): QuestionBankGroup[] {
  const hints = new Map<string, { purpose: string; answer_hint: string }>();
  for (const group of record?.groups ?? []) {
    for (const item of group.questions) {
      hints.set(`${group.type}\u0000${item.question}`, {
        purpose: item.purpose ?? "",
        answer_hint: item.answer_hint ?? "",
      });
    }
  }
  return QUESTION_BANK_TYPES.map((type) => ({
    type,
    questions: (text[type] ?? "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((question) => ({
        question,
        ...(hints.get(`${type}\u0000${question}`) ?? { purpose: "", answer_hint: "" }),
      })),
  }));
}

export default function PrepFormModal({ record, jobs, onClose, onSaved }: Props) {
  const db = useBrowserPlatform().db;
  const { t } = useI18n();
  const [jobTitle, setJobTitle] = useState(record?.job_title ?? "");
  const [company, setCompany] = useState(record?.company ?? "");
  const [jobId, setJobId] = useState<number | null>(record?.job_id ?? null);
  const [text, setText] = useState<GroupText>(() => initialText(record));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const jobOptions = jobs.map((job) => ({ value: job.id, label: formatJobLabel(job) }));
  if (jobId !== null && !jobs.some((job) => job.id === jobId)) {
    jobOptions.unshift({ value: jobId, label: V3.t_388c84b4(jobId) });
  }

  const pickJob = (value?: number) => {
    setJobId(value ?? null);
    const job = value == null ? undefined : jobs.find((item) => item.id === value);
    if (job) {
      setJobTitle(job.title);
      setCompany(job.company);
    }
  };

  const submit = async () => {
    if (saving) return;
    if (!jobTitle.trim()) {
      setError(V3.s_9b994618);
      return;
    }
    const groups = buildGroups(record, text);
    const total = groups.reduce((sum, group) => sum + group.questions.length, 0);
    if (total === 0) {
      setError(V3.s_0592d369);
      return;
    }
    setError("");
    setSaving(true);
    try {
      const input = {
        job_id: jobId,
        job_title: jobTitle.trim(),
        company: company.trim(),
        resume_id: record?.resume_id ?? null,
        resume_title: record?.resume_title ?? "",
        groups,
        model: record?.model,
      };
      if (record) await updatePrepRecord(db, record.id, input);
      else await createPrepRecord(db, input);
      onSaved(record ? V3.s_b9c63781 : V3.s_7c81e0bd);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={record ? V3.s_5ce05f9a : V3.s_d0f0fd5f}
      width={620}
      destroyOnHidden
      mask={{ closable: false }}
      onCancel={() => {
        if (!saving) onClose();
      }}
      footer={
        <div className="row end">
          <Button onClick={onClose} disabled={saving}>
            {V3.s_37be2581}
          </Button>
          <Button type="primary" loading={saving} onClick={() => void submit()}>
            {V3.s_a48ea550}
          </Button>
        </div>
      }
    >
      <div className="drawerform">
        {error ? <Alert type="warning" showIcon title={error} /> : null}
        <div className="v3-grid2">
          <label className="v3-field">
            <span>{V3.s_4b7e9344}</span>
            <Input
              value={jobTitle}
              placeholder={V3.s_85eaf063}
              aria-label={V3.s_f7e2b452}
              onChange={(event) => setJobTitle(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_5d80806d}</span>
            <Input
              value={company}
              placeholder={V3.s_da8723b7}
              aria-label={V3.s_5d80806d}
              onChange={(event) => setCompany(event.target.value)}
            />
          </label>
          <label className="v3-field whole">
            <span>{V3.s_c153baf4}</span>
            <Select
              aria-label={V3.s_02f968d9}
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder={V3.s_f214da95}
              value={jobId ?? undefined}
              options={jobOptions}
              onChange={pickJob}
            />
          </label>
        </div>
        {QUESTION_BANK_TYPES.map((type) => (
          <label className="v3-field" key={type}>
            <span>
              {type}
              {V3.s_2079ed6e}
            </span>
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 8 }}
              aria-label={type}
              placeholder={V3.t_65b8247d(type)}
              value={text[type] ?? ""}
              onChange={(event) => setText((prev) => ({ ...prev, [type]: event.target.value }))}
            />
          </label>
        ))}
      </div>
    </Modal>
  );
}
