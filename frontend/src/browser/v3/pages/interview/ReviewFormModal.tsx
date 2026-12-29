// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Modal form to create/edit an interview review (interview_review_record). */
import { Alert, Button, Input, Modal, Select } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { createReviewRecord, updateReviewRecord } from "../../../features/interview/repository";
import type { JobOption, ReviewRecord } from "../../../features/interview/types";
import { analysisFormValues, mergeAnalysis, splitLines } from "../../../features/interview/helpers";
import { formatJobLabel } from "../../../features/interview/labels";

interface Props {
  record: ReviewRecord | null;
  jobs: readonly JobOption[];
  onClose: () => void;
  onSaved: (text: string) => void;
}

export default function ReviewFormModal({ record, jobs, onClose, onSaved }: Props) {
  const db = useBrowserPlatform().db;
  const { t } = useI18n();
  const [jobTitle, setJobTitle] = useState(record?.job_title ?? "");
  const [company, setCompany] = useState(record?.company ?? "");
  const [jobId, setJobId] = useState<number | null>(record?.job_id ?? null);
  const [questions, setQuestions] = useState((record?.questions ?? []).join("\n"));
  const [analysis] = useState(() => analysisFormValues(record?.analysis ?? {}));
  const [question, setQuestion] = useState(analysis.question);
  const [framework, setFramework] = useState(analysis.framework);
  const [keyPoints, setKeyPoints] = useState(analysis.keyPoints);
  const [followUp, setFollowUp] = useState(analysis.followUp);
  const [pitfalls, setPitfalls] = useState(analysis.pitfalls);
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
    if (!jobTitle.trim() && !company.trim()) {
      setError(V3.s_68d6df42);
      return;
    }
    setError("");
    setSaving(true);
    try {
      const merged = mergeAnalysis(record?.analysis ?? {}, {
        question,
        framework,
        keyPoints,
        followUp,
        pitfalls,
      });
      const base = {
        job_id: jobId,
        job_title: jobTitle.trim(),
        company: company.trim(),
        resume_id: record?.resume_id ?? null,
        resume_title: record?.resume_title ?? "",
        questions: splitLines(questions),
        analysis: merged,
      };
      if (record)
        await updateReviewRecord(db, record.id, { ...base, suggestions: record.suggestions });
      else await createReviewRecord(db, base);
      onSaved(record ? V3.s_15a05313 : V3.s_e1d8279f);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={record ? V3.s_7df8862a : V3.s_70d35549}
      width={660}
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
            <span>{V3.s_5d80806d}</span>
            <Input
              value={company}
              placeholder={V3.s_da8723b7}
              aria-label={V3.s_5d80806d}
              onChange={(event) => setCompany(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_f0f3e908}</span>
            <Input
              value={jobTitle}
              placeholder={V3.s_bf0935c0}
              aria-label={V3.s_f0f3e908}
              onChange={(event) => setJobTitle(event.target.value)}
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
        <label className="v3-field">
          <span>{V3.s_dfa98d72}</span>
          <Input.TextArea
            autoSize={{ minRows: 3, maxRows: 8 }}
            aria-label={V3.s_ccd1c055}
            placeholder={V3.s_ebd2a76b}
            value={questions}
            onChange={(event) => setQuestions(event.target.value)}
          />
        </label>
        <label className="v3-field">
          <span>{V3.s_f6be2300}</span>
          <Input
            value={question}
            placeholder={V3.s_580738e8}
            aria-label={V3.s_f6be2300}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        <label className="v3-field">
          <span>{V3.s_92363284}</span>
          <Input.TextArea
            autoSize={{ minRows: 2, maxRows: 6 }}
            aria-label={V3.s_92363284}
            placeholder={V3.s_677736df}
            value={framework}
            onChange={(event) => setFramework(event.target.value)}
          />
        </label>
        <div className="v3-grid2">
          <label className="v3-field">
            <span>{V3.s_804e7081}</span>
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 8 }}
              aria-label={V3.s_04e17768}
              value={keyPoints}
              onChange={(event) => setKeyPoints(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_9de3a899}</span>
            <Input.TextArea
              autoSize={{ minRows: 3, maxRows: 8 }}
              aria-label={V3.s_083553f1}
              value={followUp}
              onChange={(event) => setFollowUp(event.target.value)}
            />
          </label>
          <label className="v3-field whole">
            <span>{V3.s_d5c2ff46}</span>
            <Input.TextArea
              autoSize={{ minRows: 2, maxRows: 6 }}
              aria-label={V3.s_4576c31d}
              value={pitfalls}
              onChange={(event) => setPitfalls(event.target.value)}
            />
          </label>
        </div>
      </div>
    </Modal>
  );
}
