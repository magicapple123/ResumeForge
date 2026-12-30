// SPDX-License-Identifier: Apache-2.0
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
