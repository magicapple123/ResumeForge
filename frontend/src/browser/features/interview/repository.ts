// SPDX-License-Identifier: Apache-2.0
/** SQLite repository for browser interview records. Pages reach it through useBrowserPlatform().db. */
import type { BrowserDatabasePort } from "../../platform/contracts";
import {
  asText,
  normalizePrepGroups,
  parseAnalysis,
  parseStringArray,
  parseUnknownArray,
  toNullableId,
} from "./helpers";
import { nowSqlUtc } from "./labels";
import type {
  ExperienceRecord,
  ExperienceWriteInput,
  JobOption,
  PrepRecord,
  PrepWriteInput,
  ResumeOption,
  ReviewRecord,
  ReviewWriteInput,
} from "./types";

type RawRow = Record<string, unknown>;

function mapPrep(row: RawRow): PrepRecord {
  return {
    id: toNullableId(row.id) ?? 0,
    job_id: toNullableId(row.job_id),
    job_title: asText(row.job_title),
    company: asText(row.company),
    resume_id: toNullableId(row.resume_id),
    resume_title: asText(row.resume_title),
    groups: normalizePrepGroups(row.groups),
    model: asText(row.model),
    created_at: asText(row.created_at),
    updated_at: asText(row.updated_at),
  };
}

function mapExperience(row: RawRow): ExperienceRecord {
  return {
    id: toNullableId(row.id) ?? 0,
    title: asText(row.title),
    company: asText(row.company),
    position: asText(row.position),
    job_id: toNullableId(row.job_id),
    content: asText(row.content),
    questions: parseStringArray(row.questions),
    tags: parseStringArray(row.tags),
    source: asText(row.source) || "self",
    difficulty: asText(row.difficulty),
    round_type: asText(row.round_type),
    interview_date: asText(row.interview_date),
    created_at: asText(row.created_at),
    updated_at: asText(row.updated_at),
  };
}

function mapReview(row: RawRow): ReviewRecord {
  return {
    id: toNullableId(row.id) ?? 0,
    job_id: toNullableId(row.job_id),
    job_title: asText(row.job_title),
    company: asText(row.company),
    resume_id: toNullableId(row.resume_id),
    resume_title: asText(row.resume_title),
    questions: parseStringArray(row.questions),
    analysis: parseAnalysis(row.analysis),
    suggestions: parseUnknownArray(row.suggestions),
    model: asText(row.model),
    created_at: asText(row.created_at),
    updated_at: asText(row.updated_at),
  };
}

// ----- reference lists -----

export async function listJobOptions(db: BrowserDatabasePort): Promise<JobOption[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, title, company FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map((row) => ({
    id: toNullableId(row.id) ?? 0,
    title: asText(row.title),
    company: asText(row.company),
  }));
}

export async function listResumeOptions(db: BrowserDatabasePort): Promise<ResumeOption[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, title FROM resume_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map((row) => ({ id: toNullableId(row.id) ?? 0, title: asText(row.title) }));
}

// ----- question_bank_record (interview prep) -----

export async function listPrepRecords(db: BrowserDatabasePort): Promise<PrepRecord[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at FROM question_bank_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map(mapPrep);
}

export async function createPrepRecord(
  db: BrowserDatabasePort,
  input: PrepWriteInput,
): Promise<number> {
  const now = nowSqlUtc();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO question_bank_record (job_id, job_title, company, resume_id, resume_title, groups, model, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.groups),
        "manual",
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function updatePrepRecord(
  db: BrowserDatabasePort,
  id: number,
  input: PrepWriteInput,
): Promise<void> {
  const now = nowSqlUtc();
  const model = (input.model ?? "").trim() || "manual";
  await db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE question_bank_record SET job_id = ?, job_title = ?, company = ?, resume_id = ?, resume_title = ?, groups = ?, model = ?, updated_at = ?, deleted_at = NULL WHERE id = ? AND deleted_at IS NULL",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.groups),
        model,
        now,
        id,
      ],
    );
    if (result.changes === 0) throw new Error("question_bank_record_not_found");
  });
}

/** Permanent delete (no trash page in the browser edition); confirmation happens in the UI. */
export async function deletePrepRecord(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM question_bank_record WHERE id = ?", [id]);
  });
}

// ----- interview_experience (interview records) -----

export async function listExperienceRecords(db: BrowserDatabasePort): Promise<ExperienceRecord[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, title, company, position, job_id, content, questions, tags, source, difficulty, round_type, interview_date, created_at, updated_at FROM interview_experience WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map(mapExperience);
}

export async function createExperienceRecord(
  db: BrowserDatabasePort,
  input: ExperienceWriteInput,
): Promise<number> {
  const now = nowSqlUtc();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO interview_experience (title, company, position, job_id, content, questions, tags, source, difficulty, round_type, interview_date, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'self', ?, ?, ?, ?, ?, NULL)",
      [
        input.title,
        input.company,
        input.position,
        input.job_id,
        input.content,
        JSON.stringify(input.questions),
        JSON.stringify(input.tags),
        input.difficulty,
        input.round_type,
        input.interview_date,
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function updateExperienceRecord(
  db: BrowserDatabasePort,
  id: number,
  input: ExperienceWriteInput,
): Promise<void> {
  const now = nowSqlUtc();
  await db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE interview_experience SET title = ?, company = ?, position = ?, job_id = ?, content = ?, questions = ?, tags = ?, source = 'self', difficulty = ?, round_type = ?, interview_date = ?, updated_at = ?, deleted_at = NULL WHERE id = ?",
      [
        input.title,
        input.company,
        input.position,
        input.job_id,
        input.content,
        JSON.stringify(input.questions),
        JSON.stringify(input.tags),
        input.difficulty,
        input.round_type,
        input.interview_date,
        now,
        id,
      ],
    );
    if (result.changes === 0) throw new Error("interview_experience_not_found");
  });
}

/** Hard delete per the browser interview spec: `DELETE FROM interview_experience WHERE id = ?`. */
export async function deleteExperienceRecord(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM interview_experience WHERE id = ?", [id]);
  });
}

// ----- interview_review_record (interview reviews) -----

export async function listReviewRecords(db: BrowserDatabasePort): Promise<ReviewRecord[]> {
  const rows = await db.all<RawRow>(
    "SELECT id, job_id, job_title, company, resume_id, resume_title, questions, analysis, suggestions, model, created_at, updated_at FROM interview_review_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map(mapReview);
}

export async function createReviewRecord(
  db: BrowserDatabasePort,
  input: Omit<ReviewWriteInput, "suggestions">,
): Promise<number> {
  const now = nowSqlUtc();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO interview_review_record (job_id, job_title, company, resume_id, resume_title, questions, analysis, suggestions, model, created_at, updated_at, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?, NULL)",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.questions),
        JSON.stringify(input.analysis),
        JSON.stringify([]),
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function updateReviewRecord(
  db: BrowserDatabasePort,
  id: number,
  input: ReviewWriteInput,
): Promise<void> {
  const now = nowSqlUtc();
  await db.mutate(async (tx) => {
    const result = await tx.run(
      "UPDATE interview_review_record SET job_id = ?, job_title = ?, company = ?, resume_id = ?, resume_title = ?, questions = ?, analysis = ?, suggestions = ?, model = 'manual', updated_at = ?, deleted_at = NULL WHERE id = ?",
      [
        input.job_id,
        input.job_title,
        input.company,
        input.resume_id,
        input.resume_title,
        JSON.stringify(input.questions),
        JSON.stringify(input.analysis),
        JSON.stringify(input.suggestions ?? []),
        now,
        id,
      ],
    );
    if (result.changes === 0) throw new Error("interview_review_record_not_found");
  });
}

/** Hard delete per the browser interview spec: `DELETE FROM interview_review_record WHERE id = ?`. */
export async function deleteReviewRecord(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM interview_review_record WHERE id = ?", [id]);
  });
}
