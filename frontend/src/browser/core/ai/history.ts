// SPDX-License-Identifier: Apache-2.0
/**
 * AI result history. Stored as a JSON array in `app_setting` (`browser.ai.history`) through
 * the platform DB port; without a DB port it falls back to IDB prefs under the same key.
 * Entries are never auto-trimmed, and only whitelisted fields are persisted (never keys).
 */
import type { BrowserDatabasePort, PrefsPort } from "../../platform/contracts";
import { AI_HISTORY_SETTING_KEY } from "./config";
import type { AiHistoryEntry, AiMode, AiWorkflowResult } from "./types";
import { isAiWorkflowId } from "./workflows";

export type AiHistoryEntryInput = Omit<AiHistoryEntry, "id" | "createdAt"> & {
  id?: string;
  createdAt?: string;
};

export type AiHistoryDb = Pick<BrowserDatabasePort, "get" | "mutate">;

export interface AiHistoryStore {
  list(): Promise<AiHistoryEntry[]>;
  save(input: AiHistoryEntryInput): Promise<AiHistoryEntry>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AiHistoryStoreDeps {
  prefs: PrefsPort;
  db?: AiHistoryDb;
  now?: () => Date;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeId(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  return null;
}

function textField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function newHistoryId(): string {
  const cryptoApi = typeof globalThis.crypto !== "undefined" ? globalThis.crypto : undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function")
    return `ai-${cryptoApi.randomUUID()}`;
  return `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Rebuild a stored entry from whitelisted fields only; unknown fields are dropped. */
function normalizeStoredEntry(raw: unknown): AiHistoryEntry | null {
  if (!isRecord(raw)) return null;
  if (!isAiWorkflowId(raw.workflow)) return null;
  if (!isRecord(raw.result)) return null;
  const id = typeof raw.id === "string" ? raw.id.trim() : "";
  if (!id) return null;
  const mode: AiMode = raw.mode === "manual" ? "manual" : "direct";
  return {
    id,
    createdAt: textField(raw.createdAt),
    workflow: raw.workflow,
    mode,
    provider: textField(raw.provider),
    model: textField(raw.model),
    title: textField(raw.title),
    jobId: normalizeId(raw.jobId),
    resumeId: normalizeId(raw.resumeId),
    promptText: textField(raw.promptText),
    rawText: textField(raw.rawText),
    result: raw.result as unknown as AiWorkflowResult,
  };
}

function parseStoredEntries(raw: unknown): AiHistoryEntry[] {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const entries: AiHistoryEntry[] = [];
  for (const item of value) {
    const entry = normalizeStoredEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries;
}

function sortEntries(entries: readonly AiHistoryEntry[]): AiHistoryEntry[] {
  return [...entries].sort(
    (left, right) =>
      right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
  );
}

function buildEntry(
  input: AiHistoryEntryInput,
  now: () => Date,
  existing?: AiHistoryEntry,
): AiHistoryEntry {
  const requestedId = typeof input.id === "string" ? input.id.trim() : "";
  const id = requestedId || existing?.id || newHistoryId();
  const createdAt =
    typeof input.createdAt === "string" && input.createdAt.trim()
      ? input.createdAt
      : existing?.createdAt || now().toISOString();
  return {
    id,
    createdAt,
    workflow: input.workflow,
    mode: input.mode === "manual" ? "manual" : "direct",
    provider: typeof input.provider === "string" ? input.provider.trim() : "",
    model: typeof input.model === "string" ? input.model.trim() : "",
    title:
      typeof input.title === "string" && input.title.trim() ? input.title.trim() : input.workflow,
    jobId: normalizeId(input.jobId),
    resumeId: normalizeId(input.resumeId),
    promptText: typeof input.promptText === "string" ? input.promptText : "",
    rawText: typeof input.rawText === "string" ? input.rawText : "",
    result: input.result,
  };
}

export function createAiHistoryStore(deps: AiHistoryStoreDeps): AiHistoryStore {
  const now = deps.now ?? (() => new Date());
  const db = deps.db;
  let queue: Promise<void> = Promise.resolve();
  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const run = queue.then(work, work);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  const readWithDb = async (): Promise<AiHistoryEntry[]> => {
    const row = await db!.get<{ value?: unknown }>("SELECT value FROM app_setting WHERE key = ?", [
      AI_HISTORY_SETTING_KEY,
    ]);
    return row ? parseStoredEntries(row.value) : [];
  };

  const readWithPrefs = async (): Promise<AiHistoryEntry[]> => {
    return parseStoredEntries(await deps.prefs.get<unknown>(AI_HISTORY_SETTING_KEY, []));
  };

  const runMutation = <T>(
    work: (entries: AiHistoryEntry[]) => { next?: AiHistoryEntry[]; result: T },
  ): Promise<T> =>
    enqueue(async () => {
      if (db) {
        return db.mutate(async (tx) => {
          const row = await tx.get<{ value?: unknown }>(
            "SELECT value FROM app_setting WHERE key = ?",
            [AI_HISTORY_SETTING_KEY],
          );
          const entries = row ? parseStoredEntries(row.value) : [];
          const { next, result } = work(entries);
          if (next) {
            await tx.run("INSERT OR REPLACE INTO app_setting (key, value) VALUES (?, ?)", [
              AI_HISTORY_SETTING_KEY,
              JSON.stringify(next),
            ]);
          }
          return result;
        });
      }
      const entries = await readWithPrefs();
      const { next, result } = work(entries);
      if (next) await deps.prefs.set(AI_HISTORY_SETTING_KEY, next);
      return result;
    });

  return {
    list: () => enqueue(async () => sortEntries(db ? await readWithDb() : await readWithPrefs())),
    save: (input) =>
      runMutation((entries) => {
        const requestedId = typeof input.id === "string" ? input.id.trim() : "";
        const existingIndex = requestedId
          ? entries.findIndex((entry) => entry.id === requestedId)
          : -1;
        const existing = existingIndex >= 0 ? entries[existingIndex] : undefined;
        const entry = buildEntry(input, now, existing);
        const next =
          existingIndex >= 0
            ? entries.map((item, index) => (index === existingIndex ? entry : item))
            : [entry, ...entries];
        return { next, result: entry };
      }),
    delete: (id) =>
      runMutation<void>((entries) => {
        const next = entries.filter((entry) => entry.id !== id);
        return { next: next.length === entries.length ? undefined : next, result: undefined };
      }),
    clear: () => runMutation<void>(() => ({ next: [], result: undefined })),
  };
}
