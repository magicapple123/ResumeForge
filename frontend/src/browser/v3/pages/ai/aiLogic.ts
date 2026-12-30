// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Pure helpers for the v3 AI workspace: tab mapping, samples, note text and draft inserts. */
import type {
  AiMode,
  AiWorkflowId,
  InterviewPrepResult,
  JdAnalysisResult,
  JobMatchResult,
  ResumeGenerationResult,
} from "../../../core/ai/types";
import type { BrowserResumeDocument } from "../../../domain/resumeDocument";
import type { BrowserDatabasePort } from "../../../platform/contracts";

/** Task directory order (desktop subnav / mobile picker). */
export const AI_TABS = [
  V3.s_21e2f965,
  V3.s_acdc7f95,
  V3.s_328e47a5,
  V3.s_417f9fb6,
  V3.s_538e0348,
] as const;
export type AiTab = (typeof AI_TABS)[number];

export const MODE_TEXT: Record<AiMode, string> = { manual: V3.s_dd408055, direct: V3.s_6e24c2cc };

const TAB_OF_WORKFLOW: Record<AiWorkflowId, AiTab> = {
  jd_analysis: V3.s_21e2f965,
  job_match: V3.s_acdc7f95,
  resume_generate: V3.s_328e47a5,
  resume_polish: V3.s_417f9fb6,
  interview_prep: V3.s_538e0348,
  job_extract: V3.s_21e2f965,
  interview_turn: V3.s_21e2f965,
  answer_grade: V3.s_21e2f965,
  interview_review: V3.s_21e2f965,
};

export function tabOf(workflow: AiWorkflowId): AiTab {
  return TAB_OF_WORKFLOW[workflow];
}

export function workflowOfTab(tab: string): AiWorkflowId | null {
  const keys = Object.keys(TAB_OF_WORKFLOW) as AiWorkflowId[];
  return keys.find((key) => TAB_OF_WORKFLOW[key] === tab) ?? null;
}

/** Workflows whose real prompt needs a reference resume (job match, polish source, interview prep). */
export function needsResume(workflow: AiWorkflowId): boolean {
  return workflow === "job_match" || workflow === "resume_polish" || workflow === "interview_prep";
}

export function cleanLines(lines: readonly string[]): string[] {
  return lines.map((line) => line.trim()).filter((line) => line !== "");
}

/** Model text edited in the preview: drop blank questions / empty bullet arrays before saving. */
export function cleanGenerated(result: ResumeGenerationResult): ResumeGenerationResult {
  return {
    title: result.title.trim(),
    summary: result.summary.trim(),
    experience: result.experience
      .map((item) => ({
        company: item.company.trim(),
        role: item.role.trim(),
        bullets: cleanLines(item.bullets),
      }))
      .filter((item) => item.company !== "" && item.bullets.length > 0),
    projects: result.projects
      .map((item) => ({ name: item.name.trim(), bullets: cleanLines(item.bullets) }))
      .filter((item) => item.name !== "" && item.bullets.length > 0),
    skills: cleanLines(result.skills),
  };
}

export function cleanPrep(result: InterviewPrepResult): InterviewPrepResult {
  const groups = result.groups
    .map((group) => ({
      type: group.type,
      questions: group.questions
        .map((question) => ({
          question: question.question.trim(),
          purpose: question.purpose.trim(),
          answerHint: question.answerHint.trim(),
        }))
        .filter((question) => question.question !== ""),
    }))
    .filter((group) => group.questions.length > 0);
  return { groups, checklist: cleanLines(result.checklist) };
}

function pushList(lines: string[], title: string, items: readonly string[], inline: boolean): void {
  const clean = cleanLines(items);
  if (clean.length === 0) return;
  lines.push(V3.t_6e9d9188(title));
  if (inline) {
    lines.push(clean.join(V3.s_611e057f));
    return;
  }
  for (const item of clean) lines.push(`· ${item}`);
}

/** Plain-text note appended to the selected job (jd_analysis / job_match results). */
export function jobNoteText(workflow: AiWorkflowId, value: unknown): string {
  const lines: string[] = [];
  if (workflow === "jd_analysis") {
    const result = value as JdAnalysisResult;
    lines.push(V3.t_2354933e(result.summary.trim()));
    pushList(lines, V3.s_88fa8927, result.responsibilities, false);
    pushList(lines, V3.s_11f21ef6, result.requirements, false);
    pushList(lines, V3.s_cc1b21e8, result.keywords, true);
    pushList(lines, V3.s_4ee950f8, result.risks, false);
    pushList(lines, V3.s_ccd1c055, result.questions, false);
    return lines.join("\n");
  }
  const result = value as JobMatchResult;
  lines.push(V3.t_06539542(result.overall.trim()));
  pushList(lines, V3.s_eab85bb8, result.matched, false);
  pushList(lines, V3.s_7b6128ac, result.gaps, false);
  pushList(lines, V3.s_c5134eb1, result.suggestions, false);
  pushList(lines, V3.s_cc1b21e8, result.keywords, true);
  return lines.join("\n");
}

export function historyTitle(
  workflow: AiWorkflowId,
  value: unknown,
  jobTitle: string,
  resumeTitle: string,
  polishLabel: string,
): string {
  const base = TAB_OF_WORKFLOW[workflow];
  if (workflow === "resume_generate") {
    const generated = value as ResumeGenerationResult;
    const title = generated.title.trim();
    if (title) return title;
    return V3.t_5c0e9fae(jobTitle || V3.s_d8ee1960);
  }
  if (workflow === "resume_polish") {
    const target = polishLabel || resumeTitle;
    return target ? `${base} · ${target}` : base;
  }
  return jobTitle ? `${base} · ${jobTitle}` : base;
}

/** SQLite naive UTC timestamp, byte-identical to the other browser repositories. */
export function sqlUtcNow(now: Date = new Date()): string {
  return now.toISOString().slice(0, 19).replace("T", " ");
}

/** Clearly-labelled samples for manual mode demo parsing; never pre-filled automatically. */
export function sampleAnswer(workflow: AiWorkflowId): string {
  const bodies: Record<AiWorkflowId, string> = {
    jd_analysis: JSON.stringify({
      summary: V3.s_008e7a84,
      responsibilities: [V3.s_f0cc1f5d, V3.s_e88448a1],
      requirements: [V3.s_87ee0685, V3.s_6d88ed11],
      keywords: [V3.s_515cdecd, V3.s_95f60216, V3.s_e2e51da5],
      risks: [V3.s_fc3363a3],
      questions: [V3.s_3df0cfe5],
    }),
    job_match: JSON.stringify({
      overall: V3.s_dde2fbba,
      matched: [V3.s_ad037d96, V3.s_fb0ac591],
      gaps: [V3.s_6b40bb8a],
      suggestions: [V3.s_efd7142f, V3.s_2e7be225],
      keywords: [V3.s_95f60216, V3.s_83af3726],
    }),
    resume_generate: JSON.stringify({
      title: V3.s_f0b8460e,
      summary: V3.s_57386a22,
      experience: [
        {
          company: V3.s_4b005d8a,
          role: V3.s_710070ca,
          bullets: [V3.s_1d31e274, V3.s_228bd627],
        },
      ],
      projects: [{ name: V3.s_ebd51ca8, bullets: [V3.s_8db0d79f, V3.s_79b60350] }],
      skills: [V3.s_e2e51da5, V3.s_515cdecd, V3.s_95f60216],
    }),
    resume_polish: JSON.stringify({
      polished: V3.s_12d4d995,
      notes: [V3.s_30fe5df9, V3.s_c5373113],
    }),
    job_extract: JSON.stringify({
      title: V3.s_21e2f965,
      company: V3.s_d9c32a4c,
      location: V3.s_d9c32a4c,
      salary: V3.s_d9c32a4c,
      job_type: V3.s_d9c32a4c,
      description: V3.s_d9c32a4c,
      requirements: V3.s_d9c32a4c,
      tags: [V3.s_d9c32a4c],
    }),
    interview_turn: JSON.stringify({
      reply: V3.s_d9c32a4c,
      question: V3.s_d9c32a4c,
      follow_up: false,
      done: false,
    }),
    answer_grade: JSON.stringify({
      score: 60,
      strengths: [V3.s_d9c32a4c],
      weaknesses: [V3.s_d9c32a4c],
      suggestion: V3.s_d9c32a4c,
      improved_answer: V3.s_d9c32a4c,
    }),
    interview_review: JSON.stringify({
      summary: V3.s_d9c32a4c,
      strengths: [V3.s_d9c32a4c],
      weaknesses: [V3.s_d9c32a4c],
      suggestions: [V3.s_d9c32a4c],
      questions: [V3.s_d9c32a4c],
    }),
    interview_prep: JSON.stringify({
      groups: [
        {
          type: V3.s_987aea17,
          questions: [
            {
              question: V3.s_2ed83e6f,
              purpose: V3.s_3cd9895b,
              answerHint: V3.s_853f8039,
            },
          ],
        },
        {
          type: V3.s_2fa6de97,
          questions: [
            {
              question: V3.s_f6712034,
              purpose: V3.s_7300a09b,
              answerHint: V3.s_e2116f41,
            },
          ],
        },
      ],
      checklist: [V3.s_c13d8eb9, V3.s_a2e3b500],
    }),
  };
  return V3.t_c3b98f38(bodies[workflow]);
}

export interface ResumeDraftInput {
  title: string;
  jobId: number | null;
  document: BrowserResumeDocument;
  model: string;
  language: "zh-CN" | "en-US";
  note: string;
  instructions?: string;
}

/**
 * Insert a制作台草稿 (draft = 1: hidden from简历中心 until saved in the workbench) with a v2 document.
 * Mirrors `createGeneratedResume` but keeps the record as a draft and stores an explanatory note.
 */
export async function insertResumeDraft(
  db: Pick<BrowserDatabasePort, "mutate">,
  input: ResumeDraftInput,
): Promise<{ id: number; title: string }> {
  const title = input.title.trim().slice(0, 256) || V3.s_044e9c23;
  const now = sqlUtcNow();
  const documentJson = JSON.stringify(input.document);
  const model = input.model.trim().slice(0, 64) || "manual";
  const custom = (input.instructions ?? "").trim();
  const note = input.note.trim().slice(0, 2000);
  return db.mutate(async (tx) => {
    let jobId: number | null = null;
    let jobTitle = "";
    let company = "";
    if (input.jobId !== null) {
      const job = await tx.get<{ id: number; title: string | null; company: string | null }>(
        "SELECT id, title, company FROM job WHERE id = ? AND deleted_at IS NULL",
        [input.jobId],
      );
      if (job) {
        jobId = Number(job.id) || null;
        jobTitle = String(job.title ?? "").slice(0, 128);
        company = String(job.company ?? "").slice(0, 128);
      }
    }
    const created = await tx.run(
      "INSERT INTO resume_record (title, job_id, job_title, company, content, warnings, source, favorite, favorited_at, favorited_at_estimated, draft, revision, document_mode, document_version, model, tone, enhancement_enabled, enhancement_level, template, format_name, format_config, page_limit, font_scale, language, custom_instruction, note, parse_error, coverage_notes, fact_annotations, rationale, created_at, updated_at, deleted_at, parent_revision_id, context_snapshot) VALUES (?, ?, ?, ?, ?, '[]', 'ai', 0, NULL, 0, ?, 0, 'resume', 2, ?, 'standard', 0, 'balanced', 'classic', '', '{}', 1, 'standard', ?, ?, ?, '', '[]', '[]', '', ?, ?, NULL, NULL, NULL)",
      [
        title,
        jobId,
        jobTitle,
        company,
        documentJson,
        1,
        model,
        input.language,
        custom,
        note,
        now,
        now,
      ],
    );
    return { id: Number(created.lastInsertRowid), title };
  });
}

/** Append text to job.note without touching any other column; false when the job is gone. */
export async function appendJobNote(
  db: Pick<BrowserDatabasePort, "mutate">,
  jobId: number,
  text: string,
): Promise<boolean> {
  const appended = text.trim();
  if (appended === "") return false;
  const now = sqlUtcNow();
  return db.mutate(async (tx) => {
    const row = await tx.get<{ note: string | null }>(
      "SELECT note FROM job WHERE id = ? AND deleted_at IS NULL",
      [jobId],
    );
    if (!row) return false;
    const existing = String(row.note ?? "").trim();
    const next = existing ? `${existing}\n\n${appended}` : appended;
    const updated = await tx.run("UPDATE job SET note = ?, updated_at = ? WHERE id = ?", [
      next,
      now,
      jobId,
    ]);
    return updated.changes > 0;
  });
}
