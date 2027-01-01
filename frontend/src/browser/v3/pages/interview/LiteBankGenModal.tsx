// SPDX-License-Identifier: Apache-2.0
/** Form modal collecting parameters before running AI question-bank generation. */
import { Alert, Button, Input, Modal, Segmented, Select } from "antd";
import { useMemo, useState } from "react";
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
import type { AiWorkflowInput } from "../../../core/ai/types";
import { resumeAiTextFromContent } from "../../../domain/resumeDocument";
import { LinkBtn, Pick } from "../../ui/primitives";
import { useV3 } from "../../ui/context";
import {
  bankDisplayTitle,
  GENERIC_JOB_VALUE,
  jobSelectOptions,
  NO_RESUME_VALUE,
  resumeSelectOptions,
} from "./liteBankRepo";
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
  initialJobId?: number | null;
}

const COUNTS = ["3", "5", "8"];

export default function LiteBankGenModal({
  bank,
  jobs,
  resumes,
  onClose,
  onRun,
  onManual,
  initialJobId,
}: Props) {
  const { message } = useV3();
  // Appending keeps the bank's own job / resume binding: only a bank being created may link.
  const appending = bank !== null;
  const [jobKey, setJobKey] = useState(() => {
    if (bank) return bank.job_id === null ? GENERIC_JOB_VALUE : String(bank.job_id);
    const linked = initialJobId != null ? jobs.find((job) => job.id === initialJobId) : null;
    if (linked) return String(linked.id);
    return jobs[0] ? String(jobs[0].id) : GENERIC_JOB_VALUE;
  });
  const [typeLabel, setTypeLabel] = useState(V3.lite_iv_bank_type_base);
  const [count, setCount] = useState("5");
  const [custom, setCustom] = useState("");
  const [way, setWay] = useState(V3.lite_ai_manual);
  const [aiText, setAiText] = useState("");
  const [resumeKey, setResumeKey] = useState(() =>
    bank && bank.resume_id !== null ? String(bank.resume_id) : NO_RESUME_VALUE,
  );

  // Job options are keyed by job id; the trailing option means "no linked job" and is the
  // only way to build a temporary material bank (job_id stays NULL).
  const jobOptions = useMemo(() => {
    const options = jobSelectOptions(jobs, V3.lite_iv_bank_no_job);
    // The linked job may already be gone; keep its snapshot selectable instead of rebinding.
    if (bank && bank.job_id !== null && !jobs.some((item) => item.id === bank.job_id)) {
      options.unshift({
        value: String(bank.job_id),
        label: bankDisplayTitle(bank, `#${bank.job_id}`),
      });
    }
    return options;
  }, [bank, jobs]);
  const resumeOptions = useMemo(() => {
    const options = resumeSelectOptions(resumes, V3.lite_iv_no_resume);
    if (bank && bank.resume_id !== null && !resumes.some((item) => item.id === bank.resume_id)) {
      options.push({
        value: String(bank.resume_id),
        label: bank.resume_title || `#${bank.resume_id}`,
      });
    }
    return options;
  }, [bank, resumes]);

  const job = jobs.find((item) => String(item.id) === jobKey) ?? null;
  const resume = resumes.find((item) => String(item.id) === resumeKey) ?? null;
  const jobTitle = job?.title || (bank ? bank.job_title : "");
  const company = job?.company || (bank ? bank.company : "");
  const jobValue = job
    ? String(job.id)
    : appending && bank.job_id !== null
      ? String(bank.job_id)
      : GENERIC_JOB_VALUE;
  const resumeValue = resume
    ? String(resume.id)
    : appending && bank.resume_id !== null
      ? String(bank.resume_id)
      : NO_RESUME_VALUE;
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
        ? {
            id: bank.job_id,
            title: bank.job_title,
            company: bank.company,
            description: custom.trim(),
          }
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
      // Creating links the picked job by id; appending never rebinds the stored job.
      jobId: bank ? bank.job_id : (job?.id ?? null),
      jobTitle: jobTitle || V3.lite_iv_generic,
      company,
      resumeId: bank ? bank.resume_id : (resume?.id ?? null),
      resumeTitle: bank ? bank.resume_title : (resume?.title ?? ""),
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

  // A temporary material bank (no linked job) needs material text to generate anything.
  const saveOff = !bank && job === null && !custom.trim();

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
        <Select
          aria-label={V3.lite_iv_job}
          value={jobValue}
          disabled={appending}
          options={jobOptions}
          popupMatchSelectWidth={false}
          onChange={(value: string) => setJobKey(value)}
        />
        <Select
          aria-label={V3.lite_iv_resume}
          value={resumeValue}
          disabled={appending}
          options={resumeOptions}
          popupMatchSelectWidth={false}
          onChange={(value: string) => {
            const found = resumes.find((item) => String(item.id) === value);
            setResumeKey(found ? String(found.id) : NO_RESUME_VALUE);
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
