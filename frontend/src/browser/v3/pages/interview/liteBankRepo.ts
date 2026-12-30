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
  type InterviewSession,
  type Json,
  type LiteJob,
  type LiteResume,
  type Raw,
  type RawRow,
} from "./liteRepoShared";
import { BUILTIN_QUESTION_BANKS } from "./liteBuiltinQuestions";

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

/** Option value of the "no specific job" choice (generic practice / temp material bank). */
export const GENERIC_JOB_VALUE = "generic";
/** Option value shared by every "nothing selected" choice. */
export const NO_SELECTION_VALUE = "none";
/** Option value of the "do not link a resume" choice. */
export const NO_RESUME_VALUE = NO_SELECTION_VALUE;

export interface PickedOption {
  value: string;
  label: string;
}

/** Read a database id back out of a select value; "nothing selected" sentinels yield null. */
export function idFromOptionValue(value: string): number | null {
  return /^\d+$/.test(value) ? Number(value) : null;
}

/** Fixed round choices: 3–12 rounds (default "6") per the product requirement. */
export const ROUND_VALUES = Array.from({ length: 10 }, (_, index) => String(index + 3));

/** Select value of the "auto" round mode (AI closes between rounds_min and rounds). */
export const ROUND_AUTO_VALUE = "auto";
/** Auto mode: earliest answered round at which the model may close the interview. */
export const AUTO_MIN_ROUNDS = 8;
/** Auto mode: hard cap on answered rounds. */
export const AUTO_MAX_ROUNDS = 12;

/** Round count actually run: never more than the questions available in the plan. */
export function effectiveRounds(requested: number, available: number): number {
  if (available <= 0) return 0;
  const wanted = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : available;
  return Math.max(1, Math.min(wanted, available));
}

/**
 * Built-in practice questions of an interview type. Each type has its own bank of at
 * least 12 distinct questions; unknown types fall back to 综合面. Duplicates are dropped
 * defensively so a 12-round practice always asks 12 different questions.
 */
export function builtinQuestions(interviewType = "comprehensive"): string[] {
  const raw = BUILTIN_QUESTION_BANKS[interviewType] ?? BUILTIN_QUESTION_BANKS.comprehensive;
  const seen = new Set<string>();
  return raw.filter((item) => {
    const key = dedupeKey(item);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Distinct, non-empty question texts of a bank (or any group list), preserving order. */
export function uniqueQuestions(groups: readonly BankGroup[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of flattenQuestions([...groups])) {
    const text = item.question.trim();
    const key = dedupeKey(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push(text);
  }
  return list;
}

export interface RoundOption {
  value: string;
  label: string;
}

/**
 * Round choices that can actually be completed with `available` questions.
 * `available === null` (AI-generated plans) offers every fixed value; otherwise rounds
 * above the bank size are not offered at all, and tiny banks (1–2 questions) offer their
 * real count instead of pretending 6 rounds are possible. The auto option mirrors the
 * offline rule: fixed to min(12, available) for built-in / bank sources.
 */
export function roundOptions(available: number | null, autoLabel: string): RoundOption[] {
  const fixed = ROUND_VALUES.map(Number);
  let values: number[];
  if (available === null) {
    values = fixed;
  } else {
    const cap = Math.max(0, Math.min(AUTO_MAX_ROUNDS, Math.floor(available)));
    const allowed = fixed.filter((value) => value <= cap);
    values = allowed.length > 0 ? allowed : cap > 0 ? [cap] : [];
  }
  return [
    ...values.map((value) => ({ value: String(value), label: String(value) })),
    { value: ROUND_AUTO_VALUE, label: autoLabel },
  ];
}

/** The round select value to show: keep the selection when possible, else clamp honestly. */
export function roundValueFor(selected: string, available: number | null): string {
  if (selected === ROUND_AUTO_VALUE) return selected;
  const values = roundOptions(available, "")
    .map((item) => item.value)
    .filter((value) => value !== ROUND_AUTO_VALUE);
  if (values.includes(selected)) return selected;
  if (available === null || available <= 0) return "6";
  const preferred = String(Math.min(6, Math.floor(available)));
  return values.includes(preferred) ? preferred : values[values.length - 1];
}

export interface RoundPlan {
  /** Rounds stored on the session: hard cap for AI turns, exact plan length offline. */
  rounds: number;
  /** Earliest round the model may close (`rounds_min`); null for fixed-round practice. */
  roundsMin: number | null;
  auto: boolean;
}

/**
 * Resolve a round select value into what will really run:
 * - AI auto: rounds = 12 (cap), rounds_min = 8 (earliest close);
 * - built-in / bank auto: fixed to min(12, available);
 * - fixed rounds: min(selected, available) so nothing is silently reduced after start.
 */
export function resolveRounds(value: string, available: number | null): RoundPlan {
  if (value === ROUND_AUTO_VALUE) {
    if (available === null) {
      return { rounds: AUTO_MAX_ROUNDS, roundsMin: AUTO_MIN_ROUNDS, auto: true };
    }
    return { rounds: effectiveRounds(AUTO_MAX_ROUNDS, available), roundsMin: null, auto: true };
  }
  const requested = Number(value);
  if (available === null) {
    const wanted = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 6;
    return { rounds: Math.min(AUTO_MAX_ROUNDS, Math.max(3, wanted)), roundsMin: null, auto: false };
  }
  return { rounds: effectiveRounds(requested, available), roundsMin: null, auto: false };
}

/** Display label for a job: `title · company`, so same-titled jobs stay tellable apart. */
export function jobOptionLabel(job: Pick<LiteJob, "id" | "title" | "company">): string {
  const parts = [job.title.trim(), job.company.trim()].filter((part) => part !== "");
  return parts.join(" · ") || `#${job.id}`;
}

/** Display label for a resume snapshot; falls back to its stable id when untitled. */
export function resumeOptionLabel(resume: Pick<LiteResume, "id" | "title">): string {
  return resume.title.trim() || `#${resume.id}`;
}

/** Append `#id` to labels that would otherwise render identically (same title and company). */
function uniqueLabels(rows: { id: number; value: string; label: string }[]): PickedOption[] {
  const seen = new Map<string, number>();
  for (const row of rows) seen.set(row.label, (seen.get(row.label) ?? 0) + 1);
  return rows.map((row) => ({
    value: row.value,
    label: (seen.get(row.label) ?? 0) > 1 ? `${row.label} · #${row.id}` : row.label,
  }));
}

/** Job selector options keyed by `job.id`; the last option means "no specific job". */
export function jobSelectOptions(jobs: readonly LiteJob[], genericLabel: string): PickedOption[] {
  const rows = jobs.map((job) => ({
    id: job.id,
    value: String(job.id),
    label: jobOptionLabel(job),
  }));
  return [...uniqueLabels(rows), { value: GENERIC_JOB_VALUE, label: genericLabel }];
}

/** Resume selector options keyed by `resume.id`; the first option means "no resume". */
export function resumeSelectOptions(
  resumes: readonly LiteResume[],
  noResumeLabel: string,
): PickedOption[] {
  const rows = resumes.map((resume) => ({
    id: resume.id,
    value: String(resume.id),
    label: resumeOptionLabel(resume),
  }));
  return [{ value: NO_RESUME_VALUE, label: noResumeLabel }, ...uniqueLabels(rows)];
}

/** Display label for an interview session: title plus the stored company snapshot. */
export function sessionOptionLabel(
  session: Pick<InterviewSession, "title" | "job_title" | "company">,
  fallback: string,
): string {
  const base = session.title.trim() || session.job_title.trim() || fallback;
  const company = session.company.trim();
  if (!company || base.includes(company)) return base;
  return `${base} · ${company}`;
}

/** Session selector options keyed by `session.id`; the first option means "no session". */
export function sessionSelectOptions(
  sessions: readonly InterviewSession[],
  noneLabel: string,
  fallbackLabel: string,
): PickedOption[] {
  const rows = sessions.map((session) => ({
    id: session.id,
    value: String(session.id),
    label: sessionOptionLabel(session, fallbackLabel),
  }));
  return [{ value: NO_SELECTION_VALUE, label: noneLabel }, ...uniqueLabels(rows)];
}

/**
 * Bank linked to a job. Only an identical `job_id` links: a bank whose snapshot title matches
 * another job's title stays unlinked. `jobId === null` (generic practice) links nothing.
 */
export function bankForJob(banks: readonly BankRecord[], jobId: number | null): BankRecord | null {
  if (jobId === null) return null;
  const linked = banks.filter((bank) => bank.job_id === jobId);
  if (linked.length === 0) return null;
  return linked.reduce((best, item) => {
    if (item.updated_at !== best.updated_at) return item.updated_at > best.updated_at ? item : best;
    return item.id > best.id ? item : best;
  });
}

/** Bank headline built from the stored snapshot; survives the linked job being deleted. */
export function bankDisplayTitle(
  bank: Pick<BankRecord, "job_title" | "company">,
  fallback: string,
): string {
  const parts = [bank.job_title.trim(), bank.company.trim()].filter((part) => part !== "");
  return parts.join(" · ") || fallback;
}

/** Copy question groups (and their questions) so edits never mutate loaded rows. */
export function cloneGroups(groups: readonly BankGroup[]): BankGroup[] {
  return groups.map((group) => ({
    ...group,
    questions: group.questions.map((question) => ({ ...question })),
  }));
}

/**
 * Append freshly generated groups to a bank: existing questions keep their ids, answers,
 * reviews and unknown extension fields untouched, only genuinely new questions are added.
 */
export function appendBankGroups(
  existing: readonly BankGroup[],
  incoming: readonly BankGroup[],
): { added: BankGroup[]; groups: BankGroup[] } {
  const added = dedupeGroups([...incoming], [...existing]);
  return { added, groups: [...cloneGroups(existing), ...added] };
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
