// SPDX-License-Identifier: Apache-2.0
import type { BrowserDatabasePort } from "../../../platform/contracts";
import {
  arr,
  num,
  obj,
  sqlNow,
  str,
  type BankGroup,
  type BankQuestion,
  type BankRecord,
  type Json,
  type LiteJob,
  type LiteResume,
  type Raw,
  type RawRow,
} from "./liteRepoShared";

export function normalizeGroups(value: unknown): BankGroup[] {
  return arr(value).flatMap((group) => {
    const g = obj(group);
    const type = str(g.type);
    const questions = arr(g.questions).flatMap((item) => {
      if (typeof item === "string") {
        return item.trim() ? [{ question: item.trim(), type }] : [];
      }
      const q = obj(item);
      const text = str(q.question).trim();
      if (!text) return [];
      return [{ ...q, question: text, type: str(q.type) || type }];
    });
    if (!type && questions.length === 0) return [];
    return [{ ...g, type: type || str(obj(questions[0]).type), questions }];
  });
}

function mapBank(row: RawRow): BankRecord {
  const extra: Json = {};
  const known = new Set([
    "id",
    "job_id",
    "job_title",
    "company",
    "resume_id",
    "resume_title",
    "groups",
    "model",
    "created_at",
    "updated_at",
    "deleted_at",
  ]);
  for (const key of Object.keys(row)) if (!known.has(key)) extra[key] = row[key];
  return {
    ...extra,
    id: num(row.id) ?? 0,
    job_id: num(row.job_id),
    job_title: str(row.job_title),
    company: str(row.company),
    resume_id: num(row.resume_id),
    resume_title: str(row.resume_title),
    groups: normalizeGroups(row.groups),
    model: str(row.model),
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
  };
}

export function flattenQuestions(groups: BankGroup[]): BankQuestion[] {
  return groups.flatMap((group) => group.questions);
}

export function dedupeKey(question: string): string {
  return question
    .replace(/\s+/g, " ")
    .replace(/[\uFF1F?\uFF01!\u3002.,\uFF0C\u3001;\uFF1B\uFF1A:]/g, "")
    .trim()
    .toLowerCase();
}

export function dedupeGroups(groups: BankGroup[], existing: BankGroup[]): BankGroup[] {
  const seen = new Set(flattenQuestions(existing).map((q) => dedupeKey(q.question)));
  return groups
    .map((group) => ({
      ...group,
      questions: group.questions.filter((q) => {
        const key = dedupeKey(q.question);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    }))
    .filter((group) => group.questions.length > 0);
}

export async function listLiteJobs(db: BrowserDatabasePort): Promise<LiteJob[]> {
  const rows = await db.all<Raw>(
    "SELECT * FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map((row) => ({
    id: num(row.id) ?? 0,
    title: str(row.title),
    company: str(row.company),
    location: str(row.location),
    salary: str(row.salary),
    job_type: str(row.job_type),
    description: str(row.description),
    requirements: str(row.requirements),
    additional_info: str(row.additional_info),
    tags: str(row.tags),
  }));
}

export async function listLiteResumes(db: BrowserDatabasePort): Promise<LiteResume[]> {
  const rows = await db.all<Raw>(
    "SELECT id, title, content FROM resume_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map((row) => ({
    id: num(row.id) ?? 0,
    title: str(row.title),
    content: row.content ?? "",
  }));
}

export async function listBanks(db: BrowserDatabasePort): Promise<BankRecord[]> {
  const rows = await db.all<Raw>(
    "SELECT * FROM question_bank_record WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
  return rows.map(mapBank);
}

export interface BankInput {
  job_id: number | null;
  job_title: string;
  company: string;
  resume_id: number | null;
  resume_title: string;
  groups: BankGroup[];
  model?: string;
}

export async function createBank(db: BrowserDatabasePort, input: BankInput): Promise<number> {
  const now = sqlNow();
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
        input.model || "manual",
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export async function saveBankGroups(
  db: BrowserDatabasePort,
  id: number,
  groups: BankGroup[],
  extra?: { model?: string; job_title?: string; company?: string; resume_title?: string },
): Promise<void> {
  const now = sqlNow();
  await db.mutate(async (tx) => {
    const current = await tx.all<Raw>(
      "SELECT job_title, company, resume_title, model FROM question_bank_record WHERE id = ? AND deleted_at IS NULL",
      [id],
    );
    if (current.length === 0) throw new Error("question_bank_record_not_found");
    const row = current[0];
    await tx.run(
      "UPDATE question_bank_record SET job_title = ?, company = ?, resume_title = ?, groups = ?, model = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [
        extra?.job_title ?? str(row.job_title),
        extra?.company ?? str(row.company),
        extra?.resume_title ?? str(row.resume_title),
        JSON.stringify(groups),
        extra?.model ?? str(row.model),
        now,
        id,
      ],
    );
  });
}

export async function deleteBank(db: BrowserDatabasePort, id: number): Promise<void> {
  await db.mutate(async (tx) => {
    await tx.run("DELETE FROM question_bank_record WHERE id = ?", [id]);
  });
}
