// SPDX-License-Identifier: Apache-2.0
/** Generic setup form for job AI tasks launched from the AI hub or job pages. */
import { Alert, Button, Input, Modal, Select } from "antd";
import { useState } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiMode, AiWorkflowId, AiWorkflowInput } from "../../../core/ai/types";
import { buildJobAiInput } from "../../../domain/aiContext";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { useV3 } from "../../ui/context";
import type { LiteJob, LiteResume } from "../interview/liteRepoShared";

export interface AiSetupRequest {
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  title: string;
  jobId: number | null;
  resumeId: number | null;
  mode: AiMode;
}

interface Props {
  workflow: "jd_analysis" | "job_match" | "job_extract";
  jobs: LiteJob[];
  resumes: LiteResume[];
  initialJobId?: number | null;
  mode: AiMode;
  onClose: () => void;
  onRun: (request: AiSetupRequest) => void;
}

export default function LiteAiTaskSetupModal({
  workflow,
  jobs,
  resumes,
  initialJobId,
  mode,
  onClose,
  onRun,
}: Props) {
  const { go, message } = useV3();
  const initialJob = jobs.find((item) => item.id === initialJobId) ?? jobs[0] ?? null;
  const [jobKey, setJobKey] = useState(initialJob ? String(initialJob.id) : "");
  const [resumeKey, setResumeKey] = useState(resumes[0] ? String(resumes[0].id) : "none");
  const [instructions, setInstructions] = useState("");
  const [material, setMaterial] = useState("");

  const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
  const resume = resumes.find((item) => String(item.id) === resumeKey) ?? null;
  const needsJob = workflow === "jd_analysis" || workflow === "job_match";
  const needsResume = workflow === "job_match";
  const canRun =
    workflow === "job_extract"
      ? material.trim().length > 0
      : Boolean(job) && (!needsResume || Boolean(resume));

  const submit = () => {
    if (workflow === "job_extract") {
      if (!material.trim()) {
        message.warning(V3.lite_job_import_need_content);
        return;
      }
      onRun({
        workflow,
        input: { materialText: material.trim(), instructions: instructions.trim() },
        title: V3.lite_ai_task_job_extract,
        jobId: null,
        resumeId: null,
        mode,
      });
      return;
    }
    if (!job) {
      message.warning(V3.lite_ai_need_job);
      return;
    }
    if (needsResume && !resume) {
      message.warning(V3.lite_ai_batch_need_resume);
      return;
    }
    const input: AiWorkflowInput = {
      job: buildJobAiInput(job),
      resume: resume
        ? {
            id: resume.id,
            title: resume.title,
            text: resumeAiTextFromContent(resume.content),
          }
        : undefined,
      instructions: instructions.trim() || undefined,
    };
    onRun({
      workflow,
      input,
      title: workflow === "jd_analysis" ? V3.lite_ai_task_job_analyze : V3.lite_ai_task_job_match,
      jobId: job.id,
      resumeId: resume?.id ?? null,
      mode,
    });
  };

  return (
    <Modal
      open
      title={V3.lite_ai_task_setup_title}
      mask={{ closable: false }}
      onCancel={onClose}
      width={640}
      footer={[
        <Button key="cancel" onClick={onClose}>
          {V3.lite_cancel}
        </Button>,
        <Button key="run" type="primary" disabled={!canRun} onClick={submit}>
          {V3.lite_ai_task_start}
        </Button>,
      ]}
    >
      <div className="stack">
        {workflow === "job_extract" ? (
          <label>
            {V3.lite_ai_task_job_extract}
            <Input.TextArea
              value={material}
              onChange={(event) => setMaterial(event.target.value)}
              placeholder={V3.lite_job_import_paste}
              autoSize={{ minRows: 6, maxRows: 12 }}
              aria-label={V3.lite_job_import_paste}
            />
          </label>
        ) : (
          <>
            <label>
              {V3.lite_iv_job}
              <Select
                style={{ width: "100%" }}
                value={jobKey}
                onChange={(value: string) => setJobKey(value)}
                options={[
                  { value: "", label: V3.lite_ai_none },
                  ...jobs.map((item) => ({
                    value: String(item.id),
                    label: item.company ? `${item.title} · ${item.company}` : item.title,
                  })),
                ]}
              />
            </label>
            {needsResume ? (
              <>
                {resumes.length === 0 ? (
                  <Alert
                    type="warning"
                    showIcon
                    title={V3.lite_ai_resume_required}
                    action={
                      <Button size="small" onClick={() => go("/resumes?new=1")}>
                        {V3.lite_ai_go_resumes}
                      </Button>
                    }
                  />
                ) : null}
                <label>
                  {V3.lite_ai_pick_resume}
                  <Select
                    style={{ width: "100%" }}
                    value={resumeKey}
                    onChange={(value: string) => setResumeKey(value)}
                    options={[
                      { value: "none", label: V3.lite_ai_none },
                      ...resumes.map((item) => ({
                        value: String(item.id),
                        label: `${item.title} · #${item.id}`,
                      })),
                    ]}
                  />
                </label>
              </>
            ) : null}
            {needsJob && jobs.length === 0 ? (
              <Alert type="warning" showIcon title={V3.lite_ai_batch_no_jobs} />
            ) : null}
            <label>
              {V3.lite_ai_task_instructions}
              <Input.TextArea
                value={instructions}
                onChange={(event) => setInstructions(event.target.value)}
                placeholder={V3.lite_ai_task_instructions}
                autoSize={{ minRows: 2, maxRows: 5 }}
                aria-label={V3.lite_ai_task_instructions}
              />
            </label>
          </>
        )}
      </div>
    </Modal>
  );
}
