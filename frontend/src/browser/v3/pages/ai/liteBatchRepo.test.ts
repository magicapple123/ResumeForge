// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import type { JobMatchResult } from "../../../core/ai/types";
import {
  batchNumberMap,
  estimateMatchScore,
  findReusableItem,
  formatBatchDate,
  maxBatchScore,
  rankItems,
  type BatchItem,
  type BatchRecord,
} from "./liteBatchRepo";

function result(matched: string[], gaps: string[], keywords: string[] = []): JobMatchResult {
  return { overall: "", matched, gaps, suggestions: [], keywords };
}

function item(jobId: number, status: BatchItem["status"], score?: number): BatchItem {
  return {
    job_id: jobId,
    job_title: `Job ${jobId}`,
    company: "Demo",
    location: "",
    salary: "",
    status,
    reference_score: score === undefined ? undefined : { score },
    result: status === "done" ? result(["a"], ["b"]) : undefined,
  };
}

describe("liteBatchRepo helpers", () => {
  it("estimates a bounded local reference score", () => {
    expect(estimateMatchScore(result(["a", "b"], ["c"]))).toBeGreaterThan(0);
    expect(estimateMatchScore(result(["a", "b"], ["c"]))).toBeLessThanOrEqual(100);
    expect(estimateMatchScore(result([], []))).toBe(0);
    const withKeywords = estimateMatchScore(result(["a"], ["b"], ["React"]));
    const withoutKeywords = estimateMatchScore(result(["a"], ["b"]));
    expect(withKeywords).toBeGreaterThan(withoutKeywords);
  });

  it("assigns descending reference ranks without mutating input order", () => {
    const ranked = rankItems([
      item(1, "failed"),
      item(2, "done", 70),
      item(3, "done", 90),
      item(4, "pending"),
    ]);
    expect(ranked.map((entry) => entry.job_id)).toEqual([1, 2, 3, 4]);
    expect(ranked.map((entry) => entry.rank)).toEqual([undefined, 2, 1, undefined]);
  });

  it("finds the newest reusable completed result for a job", () => {
    const batches: BatchRecord[] = [
      {
        id: 9,
        requested_count: 1,
        completed_count: 1,
        failed_count: 0,
        items: [item(5, "done", 88)],
        model: "manual",
        created_at: "2026-12-29 10:00:00",
        updated_at: "2026-12-29 10:00:00",
      },
      {
        id: 8,
        requested_count: 1,
        completed_count: 0,
        failed_count: 1,
        items: [item(5, "failed")],
        model: "manual",
        created_at: "2026-12-28 10:00:00",
        updated_at: "2026-12-28 10:00:00",
      },
    ];
    expect(findReusableItem(batches, 5)?.reference_score?.score).toBe(88);
    expect(findReusableItem(batches, 6)).toBeNull();
  });
});

function batchRecord(id: number, createdAt: string, items: BatchItem[]): BatchRecord {
  return {
    id,
    requested_count: items.length,
    completed_count: items.filter((entry) => entry.status === "done").length,
    failed_count: items.filter((entry) => entry.status === "failed").length,
    items,
    model: "manual",
    created_at: createdAt,
    updated_at: createdAt,
  };
}

describe("batch history helpers", () => {
  it("maxBatchScore takes the highest score among completed items", () => {
    const batch = batchRecord(1, "2026-12-01 10:00:00", [
      item(1, "done", 55),
      item(2, "done", 72),
      item(3, "failed"),
    ]);
    expect(maxBatchScore(batch)).toBe(72);
    expect(maxBatchScore(batchRecord(2, "2026-12-02 10:00:00", [item(9, "failed")]))).toBeNull();
  });

  it("batchNumberMap numbers the oldest batch as #1", () => {
    const oldest = batchRecord(1, "2026-11-16 20:18:00", [item(1, "done", 46)]);
    const newest = batchRecord(2, "2026-12-02 12:57:00", [item(2, "done", 55)]);
    const map = batchNumberMap([newest, oldest]);
    expect(map.get(oldest.id)).toBe(1);
    expect(map.get(newest.id)).toBe(2);
  });

  it("formatBatchDate normalises a SQL timestamp to YYYY-MM-DD HH:mm", () => {
    expect(formatBatchDate("2026-12-02 12:57:30")).toBe("2026-12-02 12:57");
  });
});
