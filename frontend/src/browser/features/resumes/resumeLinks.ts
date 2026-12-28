// SPDX-License-Identifier: Apache-2.0
/** Navigation targets for the AI collaboration workspace. */

/** `/ai?workflow=resume_generate` with an optional preselected job. */
export function resumeAiGeneratePath(jobId?: number | null): string {
  const params = new URLSearchParams();
  params.set("workflow", "resume_generate");
  if (jobId !== null && jobId !== undefined && Number.isFinite(jobId)) {
    params.set("jobId", String(jobId));
  }
  return `/ai?${params.toString()}`;
}

/** `/ai?workflow=resume_polish&resumeId=<id>`. */
export function resumeAiPolishPath(resumeId: number): string {
  const params = new URLSearchParams();
  params.set("workflow", "resume_polish");
  params.set("resumeId", String(resumeId));
  return `/ai?${params.toString()}`;
}

export const RESUMES_PATH = "/resumes";
export const RESUMES_TRASH_VIEW = "trash";
