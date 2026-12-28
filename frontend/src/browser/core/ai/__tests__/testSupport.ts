// SPDX-License-Identifier: Apache-2.0
/** Shared in-memory doubles for core AI tests (no browser storage, no network). */
import { vi } from "vitest";
import type { BrowserDatabasePort, DbSession, PrefsPort } from "../../../platform/contracts";
import type { DatasetStore, SecretRecord } from "../../datasetStore";
import type { SqlParam } from "../../sqlite";
import { createAiService, type AiSecretStore, type AiServiceDeps } from "../service";
import type { AiService } from "../types";

export class MemoryPrefs implements PrefsPort {
  private values = new Map<string, unknown>();
  async get<T>(key: string, fallback: T): Promise<T> {
    if (!this.values.has(key)) return fallback;
    return structuredClone(this.values.get(key)) as T;
  }
  async set<T>(key: string, value: T): Promise<void> {
    this.values.set(key, structuredClone(value));
  }
  async remove(key: string): Promise<void> {
    this.values.delete(key);
  }
  raw(key: string): unknown {
    return this.values.get(key);
  }
  keys(): string[] {
    return [...this.values.keys()];
  }
}

export class MemorySecrets {
  records = new Map<string, SecretRecord>();
  updatedAt = "2026-01-02T03:04:05.000Z";
  async getSecret(key: string): Promise<SecretRecord | undefined> {
    return this.records.get(key);
  }
  async setSecret(key: string, value: string): Promise<void> {
    this.records.set(key, { key, value, updatedAt: this.updatedAt });
  }
  async deleteSecret(key: string): Promise<void> {
    this.records.delete(key);
  }
  asStore(): AiSecretStore {
    return this as unknown as Pick<DatasetStore, "getSecret" | "setSecret" | "deleteSecret">;
  }
}

/** Minimal app_setting double: only the key/value row used by AI history. */
export class MemorySettingsDb {
  rows = new Map<string, string>();
  reads = 0;
  writes = 0;
  async get<T>(_sql: string, params: SqlParam[] = []): Promise<T | undefined> {
    this.reads += 1;
    const value = this.rows.get(String(params[0]));
    return value === undefined ? undefined : ({ value } as T);
  }
  async mutate<T>(work: (tx: DbSession) => Promise<T> | T): Promise<T> {
    const draft = new Map(this.rows);
    const tx: DbSession = {
      all: async <R>() => [] as R[],
      get: async <R>(_sql: string, params: SqlParam[] = []) => {
        const value = draft.get(String(params[0]));
        return value === undefined ? undefined : ({ value } as R);
      },
      run: async (_sql: string, params: SqlParam[] = []) => {
        draft.set(String(params[0]), String(params[1] ?? ""));
        return { changes: 1, lastInsertRowid: 0 };
      },
      exec: async () => undefined,
    };
    const result = await work(tx);
    this.rows = draft;
    this.writes += 1;
    return result;
  }
  asDb(): BrowserDatabasePort {
    return this as unknown as BrowserDatabasePort;
  }
}

export interface TestContext {
  service: AiService;
  prefs: MemoryPrefs;
  secrets: MemorySecrets;
  db: MemorySettingsDb;
  fetchImpl: ReturnType<typeof vi.fn>;
  now: () => Date;
}

export interface TestContextOptions {
  db?: boolean;
  now?: () => Date;
  timeoutMs?: number;
  fetchImpl?: ReturnType<typeof vi.fn>;
}

export function createTestContext(options: TestContextOptions = {}): TestContext {
  const prefs = new MemoryPrefs();
  const secrets = new MemorySecrets();
  const db = new MemorySettingsDb();
  const now = options.now ?? (() => new Date("2026-01-02T03:04:05.000Z"));
  const fetchImpl = options.fetchImpl ?? vi.fn();
  const deps: AiServiceDeps = {
    store: secrets.asStore(),
    prefs,
    now,
    timeoutMs: options.timeoutMs ?? 50,
    fetchImpl: fetchImpl as unknown as typeof fetch,
  };
  if (options.db) deps.db = db.asDb();
  return { service: createAiService(deps), prefs, secrets, db, fetchImpl, now };
}

function mockResponse(status: number, text: string): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  } as unknown as Response;
}

export function jsonResponse(status: number, payload: unknown): Response {
  return mockResponse(status, JSON.stringify(payload));
}

export function textResponse(status: number, text: string): Response {
  return mockResponse(status, text);
}

export function openAiText(text: string): Response {
  return jsonResponse(200, { choices: [{ message: { role: "assistant", content: text } }] });
}

export function anthropicText(text: string): Response {
  return jsonResponse(200, { content: [{ type: "text", text }] });
}

/** Hanging fetch that rejects with AbortError once its signal is aborted. */
export function hangingFetch(): ReturnType<typeof vi.fn> {
  return vi.fn((_input: unknown, init?: RequestInit) => {
    return new Promise<Response>((_resolve, reject) => {
      const fail = () => {
        const error = new Error("test.aborted");
        error.name = "AbortError";
        reject(error);
      };
      if (init?.signal?.aborted) fail();
      else init?.signal?.addEventListener("abort", fail, { once: true });
    });
  });
}

export function setNavigatorOnline(online: boolean): void {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
}

export function readFetchBody(fetchImpl: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const call = fetchImpl.mock.calls[0] as [string, RequestInit];
  return JSON.parse(String(call[1].body)) as Record<string, unknown>;
}

export function readFetchInit(fetchImpl: ReturnType<typeof vi.fn>): {
  url: string;
  init: RequestInit;
} {
  const call = fetchImpl.mock.calls[0] as [string, RequestInit];
  return { url: call[0], init: call[1] };
}
