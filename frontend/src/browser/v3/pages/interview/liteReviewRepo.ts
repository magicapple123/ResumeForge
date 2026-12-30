// SPDX-License-Identifier: Apache-2.0
import type {
  AiJobInput,
  AiResumeInput,
  AiWorkflowInput,
  InterviewReviewResult,
} from "../../../core/ai/types";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import {
  arr,
  num,
  obj,
  sqlNow,
  str,
  type Json,
  type Raw,
  type RawRow,
  type ReviewRecord,
} from "./liteRepoShared";

function mapReview(row: RawRow): ReviewRecord {
  const extra: Json = {};
  for (const key of Object.keys(row)) {
    if (
      ![
        "id",
        "job_id",
        "job_title",
        "company",
        "resume_id",
        "resume_title",
        "questions",
        "analysis",
        "suggestions",
        "model",
        "created_at",
        "updated_at",
        "deleted_at",
      ].includes(key)
    ) {
      extra[key] = row[key];
    }
  }
  const analysis = obj(row.analysis);
  return {
    ...extra,
    id: num(row.id) ?? 0,
    job_id: num(row.job_id),
    job_title: str(row.job_title),
    company: str(row.company),
    resume_id: num(row.resume_id),
    resume_title: str(row.resume_title),
    questions: arr(row.questions)
      .map((item) => str(item))
      .filter((item) => item !== ""),
    analysis,
    suggestions: arr(row.suggestions)
      .map((item) => str(item))
      .filter((item) => item !== ""),
    model: str(row.model),
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
    title: str(analysis.title) || str(row.job_title),
    material: str(analysis.material),
  };
}

export async function listReviews(db: BrowserDatabasePort): Promise<ReviewRecord[]> {
  const rows = await db.all<Raw>(
    "SELECT * FROM interview_review_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map(mapReview);
}

export async function getReview(db: BrowserDatabasePort, id: number): Promise<ReviewRecord | null> {
  const rows = await db.all<Raw>(
    "SELECT * FROM interview_review_record WHERE id = ? AND deleted_at IS NULL",
    [id],
  );
  return rows.length ? mapReview(rows[0]) : null;
}

export async function createReview(
  db: BrowserDatabasePort,
  input: {
    job_id: number | null;
    job_title: string;
    company: string;
    resume_id: number | null;
    resume_title: string;
    questions: string[];
    analysis: Json;
    suggestions: string[];
    model?: string;
  },
): Promise<number> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO interview_review_record (job_id, job_title, company, resume_id, resume_title, questions, analysis, suggestions, model, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.questions),
        JSON.stringify(input.analysis),
        JSON.stringify(input.suggestions),
        input.model || "manual",
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function updateReview(
  db: BrowserDatabasePort,
  id: number,
  input: {
    job_id: number | null;
    job_title: string;
    company: string;
    resume_id: number | null;
    resume_title: string;
    questions: string[];
    analysis: Json;
    suggestions: string[];
    model?: string;
  },
): Promise<void> {
  const now = sqlNow();
  await db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE interview_review_record SET job_id = ?, job_title = ?, company = ?, resume_id = ?, resume_title = ?, questions = ?, analysis = ?, suggestions = ?, model = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.questions),
        JSON.stringify(input.analysis),
        JSON.stringify(input.suggestions),
        input.model || "manual",
        now,
        id,
      ],
    );
    if (result.changes === 0) throw new Error("interview_review_not_found");
  });
}

export async function deleteReview(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM interview_review_record WHERE id = ?", [id]);
  });
}

/** Split a textarea of one-question-per-line input into trimmed, non-empty questions. */
export function reviewQuestionList(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export interface ReviewAiDraft {
  job?: AiJobInput;
  resume?: AiResumeInput;
  transcript?: string;
  material?: string;
  questions?: readonly string[];
}

/** Material block sent to the model: session transcript, questions and the user's own notes. */
export function buildReviewMaterialText(draft: ReviewAiDraft): string {
  const blocks: string[] = [];
  const transcript = draft.transcript?.trim() ?? "";
  if (transcript) blocks.push(`【对话记录】\n${transcript}`); // i18n-ok: material label fed to the model
  const questions = (draft.questions ?? []).map((item) => item.trim()).filter(Boolean);
  if (questions.length > 0) {
    // i18n-ok: material label fed to the model
    blocks.push(
      `【面试问题】\n${questions.map((item, index) => `${index + 1}. ${item}`).join("\n")}`, // i18n-ok: 发送给模型的提示词标签
    );
  }
  const material = draft.material?.trim() ?? "";
  if (material) blocks.push(`【复盘记录】\n${material}`); // i18n-ok: material label fed to the model
  return blocks.join("\n\n");
}

/** Direct / manual input for the `interview_review` workflow built from the selected materials. */
export function buildReviewAiInput(draft: ReviewAiDraft): AiWorkflowInput {
  return {
    job: draft.job,
    resume: draft.resume,
    materialText: buildReviewMaterialText(draft),
  };
}

export type ReviewScopeKey = "job" | "resume" | "session" | "text";

export interface ReviewScopeItem {
  key: ReviewScopeKey;
  present: boolean;
  detail: string;
}

/** Which materials actually exist for this review (shown before sending anything). */
export function reviewScopeSummary(
  input: AiWorkflowInput,
  extras: { transcript: string; material: string; questions: readonly string[] },
): ReviewScopeItem[] {
  const job = input.job;
  const jobDetail = [job?.title?.trim(), job?.company?.trim()].filter(Boolean).join(" · ");
  const jobPresent = Boolean(
    job && (jobDetail || job.description?.trim() || job.requirements?.trim()),
  );
  const resume = input.resume;
  const resumeDetail = resume?.title?.trim() ?? "";
  const resumePresent = Boolean(resume && (resumeDetail || resume.text?.trim()));
  const textPresent =
    extras.material.trim() !== "" || extras.questions.some((item) => item.trim() !== "");
  return [
    { key: "job", present: jobPresent, detail: jobDetail },
    { key: "resume", present: resumePresent, detail: resumeDetail },
    { key: "session", present: extras.transcript.trim() !== "", detail: "" },
    { key: "text", present: textPresent, detail: "" },
  ];
}

export interface ReviewResultContext {
  title: string;
  jobId: number | null;
  jobTitle: string;
  company: string;
  resumeId: number | null;
  resumeTitle: string;
  sessionId: number | null;
  material: string;
  questions: readonly string[];
  model: string;
}

export interface ReviewRecordPayload {
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  questions: string[];
  analysis: Json;
  suggestions: string[];
  model: string;
}

/** Map a parsed `interview_review` result plus the form snapshot into a review history record. */
export function reviewRecordFromResult(
  result: InterviewReviewResult,
  ctx: ReviewResultContext,
): ReviewRecordPayload {
  const asked = ctx.questions.map((item) => item.trim()).filter(Boolean);
  const questions = result.questions.length > 0 ? result.questions : asked;
  const notes = ctx.material.trim();
  const analysis: Json = {
    title: ctx.title,
    material: notes,
    notes,
    summary: result.summary.trim(),
    score: result.score,
    strengths: result.strengths.join("\n"),
    gaps: result.weaknesses.join("\n"),
    intent: questions.join("\n"),
    session_id: ctx.sessionId ?? undefined,
    updated_by: "lite",
  };
  return {
    job_id: ctx.jobId,
    job_title: ctx.jobTitle,
    company: ctx.company,
    resume_id: ctx.resumeId,
    resume_title: ctx.resumeTitle,
    questions,
    analysis,
    suggestions: result.suggestions,
    model: ctx.model || "manual",
  };
}
