// SPDX-License-Identifier: Apache-2.0
/** Job batch comparison setup form: resume, reuse mode and job selection. */
import { Alert, Button, Checkbox, Segmented, Select } from "antd";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { LiteJob, LiteResume } from "../interview/liteRepoShared";

interface Props {
  jobs: LiteJob[];
  resumes: LiteResume[];
  resumeKey: string;
  setResumeKey: (value: string) => void;
  runMode: "reuse" | "force";
  setRunMode: (value: "reuse" | "force") => void;
  selectedIds: number[];
  toggleJob: (id: number, checked: boolean) => void;
  onStart: () => void;
}

export default function LiteBatchSetup({
  jobs,
  resumes,
  resumeKey,
  setResumeKey,
  runMode,
  setRunMode,
  selectedIds,
  toggleJob,
  onStart,
}: Props) {
  return (
    <>
      <div className="row between wrap">
        <b>{V3.lite_ai_task_setup_title}</b>
        <Segmented
          options={[
            { label: V3.lite_ai_batch_reuse, value: "reuse" },
            { label: V3.lite_ai_batch_force, value: "force" },
          ]}
          value={runMode}
          onChange={(value) => setRunMode(value as "reuse" | "force")}
        />
      </div>
      <label>
        {V3.lite_ai_batch_resume}
        <Select
          style={{ width: "100%" }}
          value={resumeKey}
          onChange={(value: string) => setResumeKey(value)}
          options={[
            { value: "none", label: V3.lite_ai_none },
            ...resumes.map((resume) => ({
              value: String(resume.id),
              label: `${resume.title} · #${resume.id}`,
            })),
          ]}
        />
      </label>
      {resumes.length === 0 ? (
        <Alert type="warning" showIcon title={V3.lite_ai_resume_required} />
      ) : null}
      <b>{V3.lite_ai_batch_select_jobs}</b>
      {jobs.length === 0 ? (
        <Alert type="info" showIcon title={V3.lite_ai_batch_no_jobs} />
      ) : (
        <div className="stack compact">
          {jobs.map((job) => (
            <Checkbox
              key={job.id}
              checked={selectedIds.includes(job.id)}
              onChange={(event) => toggleJob(job.id, event.target.checked)}
            >
              {job.title} {V3.lite_dot} {job.company}
            </Checkbox>
          ))}
        </div>
      )}
      <div className="row wrap">
        <Button type="primary" onClick={onStart}>
          {V3.lite_ai_task_start}
        </Button>
      </div>
    </>
  );
}
