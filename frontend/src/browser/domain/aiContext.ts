// SPDX-License-Identifier: Apache-2.0
/** Build privacy-minimised AI workflow inputs from local records. */
import type { AiJobInput, AiWorkflowId, AiWorkflowInput } from "../core/ai/types";
import { buildProfileAiText, type ProfileEntryRow } from "./profileEntries";
import { resumeAiTextFromContent } from "./resumeDocument";

export interface JobContextSource {
  id?: number | null;
  title?: string | null;
  company?: string | null;
  description?: string | null;
  requirements?: string | null;
  additional_info?: string | null;
}

export interface ResumeContextSource {
  id?: number | null;
  title?: string | null;
  content: unknown;
}

export function buildJobAiInput(job: JobContextSource): AiJobInput {
  return {
    id: job.id ?? null,
    title: (job.title ?? "").trim(),
    company: (job.company ?? "").trim(),
    description: (job.description ?? "").trim(),
    requirements: (job.requirements ?? "").trim(),
    additionalInfo: (job.additional_info ?? "").trim(),
  };
}

export interface BuildAiInputParams {
  workflow: AiWorkflowId;
  job?: JobContextSource | null;
  resume?: ResumeContextSource | null;
  profileRows?: ProfileEntryRow[];
  selectionText?: string;
  includeJobContext?: boolean;
  instructions?: string;
  /** Hidden profile field ids (`profile_field_preference.hidden = 1`) — never sent. */
  hiddenProfileFields?: ReadonlySet<string>;
}

/** Only gather the data needed for the chosen workflow; identity/contact data is stripped. */
export function buildAiWorkflowInput(params: BuildAiInputParams): AiWorkflowInput {
  const input: AiWorkflowInput = {};
  const wantsJob =
    params.workflow === "jd_analysis" ||
    params.workflow === "job_match" ||
    params.workflow === "resume_generate" ||
    params.workflow === "interview_prep" ||
    (params.workflow === "resume_polish" && Boolean(params.includeJobContext));
  if (wantsJob && params.job) input.job = buildJobAiInput(params.job);
  if ((params.workflow === "job_match" || params.workflow === "interview_prep") && params.resume) {
    input.resume = {
      id: params.resume.id ?? null,
      title: (params.resume.title ?? "").trim(),
      text: resumeAiTextFromContent(params.resume.content),
    };
  }
  if (params.workflow === "resume_generate") {
    input.profileText = buildProfileAiText(params.profileRows ?? [], params.hiddenProfileFields);
  }
  if (params.workflow === "resume_polish") {
    input.selectionText = (params.selectionText ?? "").trim();
    input.includeJobContext = Boolean(params.includeJobContext);
  }
  if (params.instructions?.trim()) input.instructions = params.instructions.trim();
  return input;
}

/** True when the workflow's required local input is present. */
export function isAiInputReady(workflow: AiWorkflowId, input: AiWorkflowInput): boolean {
  const hasJob = Boolean(
    input.job && (input.job.description || input.job.requirements || input.job.title),
  );
  const hasResume = Boolean(input.resume?.text.trim());
  const hasSelection = Boolean(input.selectionText?.trim());
  if (workflow === "jd_analysis") return hasJob;
  if (workflow === "job_match") return hasJob && hasResume;
  if (workflow === "resume_generate") return hasJob && Boolean(input.profileText?.trim());
  if (workflow === "resume_polish") return hasSelection && (!input.includeJobContext || hasJob);
  return hasJob && hasResume;
}
