// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Modal form to create/edit an interview experience record (interview_experience). */
import { Alert, Button, Input, Modal, Select } from "antd";
import { useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { INTERVIEW_DIFFICULTIES } from "../../../../types/interview";
import { EXPERIENCE_ROUND_TYPES } from "../../../../types/interviewExperience";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  createExperienceRecord,
  updateExperienceRecord,
} from "../../../features/interview/repository";
import type { ExperienceRecord, JobOption } from "../../../features/interview/types";
import { parseTags, splitLines } from "../../../features/interview/helpers";
import { formatJobLabel } from "../../../features/interview/labels";
import { todayLocalStamp } from "../../../features/tracker/trackerUtils";

export interface RecordPrefill {
  title?: string;
  company?: string;
  position?: string;
  jobId?: number | null;
}

interface Props {
  record: ExperienceRecord | null;
  prefill: RecordPrefill | null;
  jobs: readonly JobOption[];
  onClose: () => void;
  onSaved: (text: string) => void;
}

export default function RecordFormModal({ record, prefill, jobs, onClose, onSaved }: Props) {
  const db = useBrowserPlatform().db;
  const { t } = useI18n();
  const [title, setTitle] = useState(record?.title ?? prefill?.title ?? "");
  const [company, setCompany] = useState(record?.company ?? prefill?.company ?? "");
  const [position, setPosition] = useState(record?.position ?? prefill?.position ?? "");
  const [jobId, setJobId] = useState<number | null>(record?.job_id ?? prefill?.jobId ?? null);
  const [interviewDate, setInterviewDate] = useState(record?.interview_date || todayLocalStamp());
  const [roundType, setRoundType] = useState(record?.round_type ?? "");
  const [difficulty, setDifficulty] = useState(record?.difficulty ?? "");
  const [tags, setTags] = useState((record?.tags ?? []).join(", "));
  const [questions, setQuestions] = useState((record?.questions ?? []).join("\n"));
  const [content, setContent] = useState(record?.content ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const jobOptions = jobs.map((job) => ({ value: job.id, label: formatJobLabel(job) }));
  if (jobId !== null && !jobs.some((job) => job.id === jobId)) {
    jobOptions.unshift({ value: jobId, label: V3.t_388c84b4(jobId) });
  }
  const roundOptions = EXPERIENCE_ROUND_TYPES.map((value) => ({ value, label: value }));
  const difficultyOptions = INTERVIEW_DIFFICULTIES.map((value) => ({ value, label: value }));

  const pickJob = (value?: number) => {
    setJobId(value ?? null);
    const job = value == null ? undefined : jobs.find((item) => item.id === value);
    if (job) {
      setTitle(job.title);
      setCompany(job.company);
    }
  };

  const submit = async () => {
    if (saving) return;
    if (!title.trim()) {
      setError(V3.s_0eeb5d89);
      return;
    }
    setError("");
    setSaving(true);
    try {
      const input = {
        title: title.trim(),
        company: company.trim(),
        position: position.trim(),
        job_id: jobId,
        content: content.trim(),
        questions: splitLines(questions),
        tags: parseTags(tags),
        difficulty,
        round_type: roundType,
        interview_date: interviewDate.trim(),
      };
      if (record) await updateExperienceRecord(db, record.id, input);
      else await createExperienceRecord(db, input);
      onSaved(record ? V3.s_8af23505 : V3.s_11943798);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={record ? V3.s_6dc42042 : V3.s_eb2875d2}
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
            <span>{V3.s_aff85917}</span>
            <Input
              value={title}
              placeholder={V3.s_a398197b}
              aria-label={V3.s_748d7dc7}
              onChange={(event) => setTitle(event.target.value)}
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
          <label className="v3-field">
            <span>{V3.s_f0f3e908}</span>
            <Input
              value={position}
              placeholder={V3.s_bf0935c0}
              aria-label={V3.s_f0f3e908}
              onChange={(event) => setPosition(event.target.value)}
            />
          </label>
          <label className="v3-field">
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
          <label className="v3-field">
            <span>{V3.s_b01bd26d}</span>
            <Input
              type="date"
              aria-label={V3.s_b01bd26d}
              value={interviewDate}
              onChange={(event) => setInterviewDate(event.target.value)}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_3d6450af}</span>
            <Select
              aria-label={V3.s_3d6450af}
              allowClear
              placeholder={V3.s_cc5ccba6}
              value={roundType || undefined}
              options={roundOptions}
              onChange={(value?: string) => setRoundType(value ?? "")}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_205aff99}</span>
            <Select
              aria-label={V3.s_205aff99}
              allowClear
              placeholder={V3.s_17ba6ee0}
              value={difficulty || undefined}
              options={difficultyOptions}
              onChange={(value?: string) => setDifficulty(value ?? "")}
            />
          </label>
          <label className="v3-field">
            <span>{V3.s_7836a339}</span>
            <Input
              value={tags}
              placeholder={V3.s_466d133c}
              aria-label={V3.s_ae0a7afe}
              onChange={(event) => setTags(event.target.value)}
            />
          </label>
        </div>
        <label className="v3-field">
          <span>{V3.s_4ba60861}</span>
          <Input.TextArea
            autoSize={{ minRows: 3, maxRows: 8 }}
            aria-label={V3.s_10aef57a}
            placeholder={V3.s_b0538e17}
            value={questions}
            onChange={(event) => setQuestions(event.target.value)}
          />
        </label>
        <label className="v3-field">
          <span>{V3.s_49b3cac5}</span>
          <Input.TextArea
            autoSize={{ minRows: 5, maxRows: 12 }}
            aria-label={V3.s_49b3cac5}
            placeholder={V3.s_8d35aacc}
            value={content}
            onChange={(event) => setContent(event.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
}
