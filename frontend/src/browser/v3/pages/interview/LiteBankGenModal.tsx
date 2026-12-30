// SPDX-License-Identifier: Apache-2.0
/** Form modal collecting parameters before running AI question-bank generation. */
import { Button, Checkbox, Input, Modal } from "antd";
import { useState } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput } from "../../../core/ai/types";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import type { BankRecord, LiteJob, LiteResume } from "./liteRepoShared";

export interface BankDraft {
  bankId: number | null;
  jobId: number | null;
  jobTitle: string;
  company: string;
  resumeId: number | null;
  resumeTitle: string;
  job: AiWorkflowInput["job"];
  input: AiWorkflowInput;
}

interface Props {
  bank: BankRecord | null;
  jobs: LiteJob[];
  resumes: LiteResume[];
  onClose: () => void;
  onRun: (draft: BankDraft) => void;
}

const TYPE_CODES = ["base", "deep", "hr"] as const;

export default function LiteBankGenModal({ bank, jobs, resumes, onClose, onRun }: Props) {
  const [jobKey, setJobKey] = useState(bank?.job_id ? String(bank.job_id) : "");
  const [resumeKey, setResumeKey] = useState(bank?.resume_id ? String(bank.resume_id) : "none");
  const [types, setTypes] = useState<string[]>(["base", "deep"]);
  const [count, setCount] = useState("5");
  const [difficulty, setDifficulty] = useState(V3.lite_iv_diff_medium);
  const [custom, setCustom] = useState("");

  const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
  const resume = resumes.find((item) => String(item.id) === resumeKey) ?? null;
  const jobTitle = job?.title || bank?.job_title || V3.lite_iv_generic;
  const company = job?.company || bank?.company || "";
  const typeLabel = (code: string) =>
    code === "base"
      ? V3.lite_iv_bank_type_base
      : code === "deep"
        ? V3.lite_iv_bank_type_deep
        : V3.lite_iv_bank_type_hr;

  const run = () => {
    const jobInput = job
      ? {
          id: job.id,
          title: job.title,
          company: job.company,
          description: [job.description, job.requirements, job.additional_info]
            .filter((item) => item.trim() !== "")
            .join("\n\n"),
        }
      : bank
        ? { id: bank.job_id, title: bank.job_title, company: bank.company, description: "" }
        : undefined;
    const resumeInput = resume
      ? { id: resume.id, title: resume.title, text: resumeAiTextFromContent(resume.content) }
      : undefined;
    const typeText = types.map(typeLabel).join(",");
    const input: AiWorkflowInput = {
      job: jobInput,
      resume: resumeInput,
      instructions: `count=${Number(count) || 5}; difficulty=${difficulty}; types=${typeText}; custom=${custom.trim()}; append=${bank ? "true" : "false"}`,
    };
    onRun({
      bankId: bank?.id ?? null,
      jobId: job?.id ?? bank?.job_id ?? null,
      jobTitle,
      company,
      resumeId: resume?.id ?? bank?.resume_id ?? null,
      resumeTitle: resume?.title ?? bank?.resume_title ?? "",
      job: jobInput,
      input,
    });
  };

  return (
    <Modal
      open
      title={bank ? V3.lite_iv_bank_append : V3.lite_iv_bank_generate}
      mask={{ closable: false }}
      onCancel={onClose}
      footer={
        <div className="row end">
          <Button onClick={onClose}>{V3.lite_cancel}</Button>
          <Button type="primary" onClick={run}>
            {bank ? V3.lite_iv_bank_append_run : V3.lite_iv_bank_run}
          </Button>
        </div>
      }
    >
      <div className="stack">
        <label>
          {V3.lite_iv_job}
          <select
            className="wide"
            value={jobKey}
            onChange={(event) => setJobKey(event.target.value)}
            disabled={Boolean(bank)}
          >
            <option value="">{V3.lite_iv_generic}</option>
            {jobs.map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          {V3.lite_iv_resume}
          <select
            className="wide"
            value={resumeKey}
            onChange={(event) => setResumeKey(event.target.value)}
          >
            <option value="none">{V3.lite_iv_no_resume}</option>
            {resumes.map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.title}
              </option>
            ))}
          </select>
        </label>
        <div>
          <div>{V3.lite_iv_bank_types}</div>
          <Checkbox.Group
            value={types}
            onChange={(values) => setTypes(values.map(String))}
            options={TYPE_CODES.map((code) => ({ label: typeLabel(code), value: code }))}
          />
        </div>
        <div className="formgrid">
          <label>
            {V3.lite_iv_bank_count}
            <select
              className="wide"
              value={count}
              onChange={(event) => setCount(event.target.value)}
            >
              {["3", "5", "8", "10", "15"].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label>
            {V3.lite_iv_bank_difficulty}
            <select
              className="wide"
              value={difficulty}
              onChange={(event) => setDifficulty(event.target.value)}
            >
              {[V3.lite_iv_diff_easy, V3.lite_iv_diff_medium, V3.lite_iv_diff_hard].map((label) => (
                <option key={label} value={label}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Input.TextArea
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          placeholder={V3.lite_iv_bank_custom}
          autoSize={{ minRows: 3, maxRows: 6 }}
          aria-label={V3.lite_iv_bank_custom}
        />
      </div>
    </Modal>
  );
}
