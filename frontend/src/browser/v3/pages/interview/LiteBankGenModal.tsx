// SPDX-License-Identifier: Apache-2.0
/** Form modal collecting parameters before running AI question-bank generation. */
import { Alert, Button, Input, Modal, Segmented } from "antd";
import { useState } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput } from "../../../core/ai/types";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { LinkBtn, Pick } from "../../ui/primitives";
import { useV3 } from "../../ui/context";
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
  onManual?: (draft: BankDraft, typeLabel: string, lines: string[]) => void;
}

const COUNTS = ["3", "5", "8"];

export default function LiteBankGenModal({ bank, jobs, resumes, onClose, onRun, onManual }: Props) {
  const { message } = useV3();
  const [jobKey, setJobKey] = useState(
    bank?.job_id ? String(bank.job_id) : jobs[0] ? String(jobs[0].id) : "",
  );
  const [typeLabel, setTypeLabel] = useState(V3.lite_iv_bank_type_base);
  const [count, setCount] = useState("5");
  const [custom, setCustom] = useState("");
  const [way, setWay] = useState(V3.lite_ai_manual);
  const [aiText, setAiText] = useState("");
  const [resumeKey, setResumeKey] = useState(bank?.resume_id ? String(bank.resume_id) : "");

  const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
  const resume = resumes.find((item) => String(item.id) === resumeKey) ?? null;
  const jobTitle = job?.title || bank?.job_title || "";
  const company = job?.company || bank?.company || "";
  const prompt = `${V3.lite_iv_bank_prompt}${jobTitle || V3.lite_iv_generic}`;
  const manual = way === V3.lite_ai_manual;

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      message.success(V3.lite_ai_copied);
    } catch {
      message.error(V3.lite_duplicate_failed);
    }
  };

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
        : jobTitle
          ? { title: jobTitle, company, description: custom.trim() }
          : undefined;
    const resumeInput = resume
      ? { id: resume.id, title: resume.title, text: resumeAiTextFromContent(resume.content) }
      : undefined;
    const input: AiWorkflowInput = {
      job: jobInput,
      resume: resumeInput,
      instructions: `count=${Number(count) || 5}; difficulty=${V3.lite_iv_diff_medium}; types=${typeLabel}; custom=${custom.trim()}; append=${bank ? "true" : "false"}`,
    };
    const draft: BankDraft = {
      bankId: bank?.id ?? null,
      jobId: job?.id ?? bank?.job_id ?? null,
      jobTitle: jobTitle || V3.lite_iv_generic,
      company,
      resumeId: resume?.id ?? null,
      resumeTitle: resume?.title ?? "",
      job: jobInput,
      input,
    };
    const lines = aiText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (manual && lines.length > 0 && onManual) {
      onManual(draft, typeLabel, lines);
      return;
    }
    onRun(draft);
  };

  const saveOff = !bank && jobs.length === 0 && !custom.trim();

  return (
    <Modal
      open
      title={V3.lite_iv_bank_generate}
      mask={{ closable: false }}
      width={680}
      onCancel={onClose}
      footer={
        <Button type="primary" disabled={saveOff || undefined} onClick={run}>
          {V3.lite_iv_bank_save_run}
        </Button>
      }
    >
      <div className="stack compact">
        <Pick
          list={jobs.map((item) => item.title)}
          value={jobTitle || undefined}
          onChange={(title) => {
            const found = jobs.find((item) => item.title === title);
            if (found) setJobKey(String(found.id));
          }}
        />
        <Pick
          list={[V3.lite_iv_no_resume, ...resumes.map((item) => item.title)]}
          value={resume ? resume.title : V3.lite_iv_no_resume}
          onChange={(title) => {
            const found = resumes.find((item) => item.title === title);
            setResumeKey(found ? String(found.id) : "");
          }}
        />
        <Segmented
          options={[V3.lite_iv_bank_type_base, V3.lite_iv_bank_type_deep, V3.lite_iv_bank_type_hr]}
          value={typeLabel}
          onChange={(value) => setTypeLabel(String(value))}
        />
        <Pick list={COUNTS} value={count} onChange={setCount} />
        <Input.TextArea
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          placeholder={V3.lite_iv_bank_custom}
          aria-label={V3.lite_iv_bank_custom}
        />
        <Segmented
          options={[V3.lite_ai_manual, V3.lite_ai_direct]}
          value={way}
          onChange={(value) => setWay(String(value))}
        />
        {manual ? (
          <>
            <Input.TextArea readOnly value={prompt} aria-label={V3.lite_ai_prompt_label} />
            <div>
              <LinkBtn onClick={() => void copyPrompt()}>{V3.lite_ai_copy_prompt}</LinkBtn>
            </div>
            <Input.TextArea
              value={aiText}
              onChange={(event) => setAiText(event.target.value)}
              placeholder={V3.lite_iv_bank_result_ph}
              aria-label={V3.lite_iv_bank_result_ph}
            />
          </>
        ) : (
          <Alert type="info" showIcon title={V3.lite_compare_direct_note} />
        )}
      </div>
    </Modal>
  );
}
