// SPDX-License-Identifier: Apache-2.0
/** Storage and local ranking helpers for job_match_batch snapshots. */
import type { JobMatchResult } from "../../../core/ai/types";
import type { BrowserDatabasePort } from "../../../platform/contracts";
import { arr, num, obj, sqlNow, str, type Json, type Raw } from "../interview/liteRepoShared";

export interface BatchItem extends Json {
  job_id: number;
  job_title: string;
  company: string;
  location: string;
  salary: string;
  status: "pending" | "running" | "done" | "failed";
  error?: string;
  result?: JobMatchResult;
  reference_score?: { score: number };
  rank?: number;
  reused?: boolean;
  model?: string;
}

export interface BatchRecord {
  id: number;
  requested_count: number;
  completed_count: number;
  failed_count: number;
  items: BatchItem[];
  model: string;
  created_at: string;
  updated_at: string;
}

function parseResult(value: unknown): JobMatchResult | undefined {
  const record = obj(value);
  if (Object.keys(record).length === 0) return undefined;
  return {
    overall: str(record.overall),
    matched: arr(record.matched).map(String),
    gaps: arr(record.gaps).map(String),
    suggestions: arr(record.suggestions).map(String),
    keywords: arr(record.keywords).map(String),
  };
}

function mapBatch(row: Raw): BatchRecord {
  const items = arr(row.items).flatMap((raw) => {
    const item = obj(raw);
    const status = str(item.status) === "done" ? "done" : "failed";
    const jobId = num(item.job_id);
    if (jobId === null) return [];
    const scoreRecord = obj(item.reference_score);
    const score = num(scoreRecord.score);
    const mapped: BatchItem = {
      job_id: jobId,
      job_title: str(item.job_title),
      company: str(item.company),
      location: str(item.location),
      salary: str(item.salary),
      status,
      error: str(item.error),
      result: parseResult(item.result),
      reference_score: score === null ? undefined : { score },
      reused: Boolean(item.reused),
      model: str(item.model),
    };
    const rank = num(item.rank);
    if (rank !== null) mapped.rank = rank;
    return [mapped];
  });
  return {
    id: num(row.id) ?? 0,
    requested_count: num(row.requested_count) ?? 0,
    completed_count: num(row.completed_count) ?? 0,
    failed_count: num(row.failed_count) ?? 0,
    items,
    model: str(row.model),
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
  };
}

export async function listBatches(db: BrowserDatabasePort): Promise<BatchRecord[]> {
  const rows = await db.all<Raw>(
    "SELECT * FROM job_match_batch ORDER BY created_at DESC, id DESC LIMIT 30",
  );
  return rows.map(mapBatch);
}

export async function saveBatch(
  db: BrowserDatabasePort,
  input: {
    requested_count: number;
    completed_count: number;
    failed_count: number;
    items: BatchItem[];
    model: string;
  },
): Promise<number> {
  const now = sqlNow();
  return db.mutate(async (tx) => {
    const result = await tx.run(
      "INSERT INTO job_match_batch (requested_count, completed_count, failed_count, items, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        input.requested_count,
        input.completed_count,
        input.failed_count,
        JSON.stringify(input.items),
        input.model || "manual",
        now,
        now,
      ],
    );
    return Number(result.lastInsertRowid);
  });
}

export function estimateMatchScore(result: JobMatchResult): number {
  const matched = result.matched.length;
  const gaps = result.gaps.length;
  const total = matched + gaps;
  if (total === 0) return 0;
  const base = Math.round((matched / total) * 90);
  const coverage = result.keywords.length > 0 ? 10 : 0;
  return Math.max(0, Math.min(100, base + coverage));
}

export function rankItems(items: BatchItem[]): BatchItem[] {
  const done = items
    .filter((item) => item.status === "done")
    .slice()
    .sort(
      (left, right) => (right.reference_score?.score ?? 0) - (left.reference_score?.score ?? 0),
    );
  const rankById = new Map<number, number>();
  done.forEach((item, index) => rankById.set(item.job_id, index + 1));
  return items.map((item) => ({
    ...item,
    rank: rankById.get(item.job_id),
  }));
}

export function findReusableItem(batches: BatchRecord[], jobId: number): BatchItem | null {
  for (const batch of batches) {
    const found = batch.items.find((item) => item.job_id === jobId && item.status === "done");
    if (found?.result) return found;
  }
  return null;
}

/** Highest reference score among completed items; null when no completed scored item. */
export function maxBatchScore(batch: BatchRecord): number | null {
  let best: number | null = null;
  for (const item of batch.items) {
    if (item.status !== "done") continue;
    const score = item.reference_score?.score;
    if (score === undefined) continue;
    best = best === null ? score : Math.max(best, score);
  }
  return best;
}

/** Batch numbers oldest-first: the first created batch is #1. */
export function batchNumberMap(batches: BatchRecord[]): Map<number, number> {
  const asc = [...batches].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  return new Map(asc.map((batch, index) => [batch.id, index + 1]));
}

/** Normalise a SQL timestamp to "YYYY-MM-DD HH:mm" for the history rows. */
export function formatBatchDate(createdAt: string): string {
  return createdAt.slice(0, 16);
}
