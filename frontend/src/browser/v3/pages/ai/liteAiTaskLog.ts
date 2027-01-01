// SPDX-License-Identifier: Apache-2.0
/** Lightweight metadata-only log for failed or canceled AI tasks (no user data, no keys). */
import type { AiMode, AiWorkflowId } from "../../../core/ai/types";

export interface LiteAiTaskLog {
  id: string;
  createdAt: string;
  workflow: AiWorkflowId;
  title: string;
  jobId: number | null;
  resumeId: number | null;
  mode: AiMode;
  status: "failed" | "canceled";
  errorCode?: string;
}

const STORAGE_KEY = "rf.lite.ai.tasklog.v1";
const MAX_ENTRIES = 80;

export function listTaskLogs(): LiteAiTaskLog[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LiteAiTaskLog =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as LiteAiTaskLog).workflow === "string" &&
        typeof (item as LiteAiTaskLog).createdAt === "string",
    );
  } catch {
    return [];
  }
}

export function addTaskLog(entry: Omit<LiteAiTaskLog, "id" | "createdAt">): LiteAiTaskLog {
  const record: LiteAiTaskLog = {
    ...entry,
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  try {
    const next = [record, ...listTaskLogs()].slice(0, MAX_ENTRIES);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Logging is best-effort; never block the task flow on storage failures.
  }
  return record;
}

export function clearTaskLogs(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
