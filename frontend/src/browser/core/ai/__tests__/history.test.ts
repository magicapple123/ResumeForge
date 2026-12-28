// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from "vitest";
import { AI_HISTORY_SETTING_KEY } from "../config";
import { createAiHistoryStore, type AiHistoryEntryInput } from "../history";
import type { AiHistoryEntry } from "../types";
import { MemoryPrefs, MemorySettingsDb, createTestContext } from "./testSupport";

const RESULT = {
  summary: "S",
  responsibilities: [],
  requirements: [],
  keywords: [],
  risks: [],
  questions: [],
};

const BASE: AiHistoryEntryInput = {
  workflow: "jd_analysis",
  mode: "direct",
  provider: "deepseek",
  model: "deepseek-flash",
  title: "History title",
  jobId: 7,
  resumeId: null,
  promptText: "PROMPT_TEXT",
  rawText: "RAW_TEXT",
  result: RESULT,
};

const ENTRY_KEYS = [
  "createdAt",
  "id",
  "jobId",
  "mode",
  "model",
  "promptText",
  "provider",
  "rawText",
  "result",
  "resumeId",
  "title",
  "workflow",
].sort();

function prefsStore() {
  const prefs = new MemoryPrefs();
  let tick = 0;
  const now = () => new Date(Date.parse("2026-01-02T03:04:05.000Z") + tick++ * 1000);
  return { store: createAiHistoryStore({ prefs, now }), prefs, now };
}

function dbStore() {
  const prefs = new MemoryPrefs();
  const db = new MemorySettingsDb();
  let tick = 0;
  const now = () => new Date(Date.parse("2026-01-02T03:04:05.000Z") + tick++ * 1000);
  return { store: createAiHistoryStore({ prefs, db: db.asDb(), now }), prefs, db, now };
}

describe("history in prefs fallback", () => {
  it("saves and lists an entry under browser.ai.history", async () => {
    const { store, prefs } = prefsStore();
    const saved = await store.save(BASE);
    expect(saved.id).toMatch(/^ai-/);
    expect(saved.createdAt).toBe("2026-01-02T03:04:05.000Z");
    expect(Object.keys(saved).sort()).toEqual(ENTRY_KEYS);
    expect(saved).toMatchObject({
      workflow: "jd_analysis",
      mode: "direct",
      provider: "deepseek",
      model: "deepseek-flash",
      title: "History title",
      jobId: 7,
      resumeId: null,
      promptText: "PROMPT_TEXT",
      rawText: "RAW_TEXT",
      result: RESULT,
    });
    expect(await store.list()).toEqual([saved]);
    expect(prefs.raw(AI_HISTORY_SETTING_KEY)).toEqual([saved]);
  });

  it("drops extra runtime fields and never stores a remembered API key", async () => {
    const ctx = createTestContext();
    const secret = "sk-history-secret-123456";
    await ctx.service.rememberKey(secret);
    const dirty = {
      ...BASE,
      apiKey: "LEAK_API_KEY",
      key: "LEAK_KEY",
    } as unknown as AiHistoryEntryInput;
    const saved = await ctx.service.saveHistory(dirty);
    expect(saved).not.toHaveProperty("apiKey");
    expect(saved).not.toHaveProperty("key");
    const raw = JSON.stringify(ctx.prefs.raw(AI_HISTORY_SETTING_KEY));
    expect(raw).not.toContain(secret);
    expect(raw).not.toContain("LEAK");
    expect(JSON.stringify(await ctx.service.listHistory())).not.toContain(secret);
  });

  it("normalises title, mode, ids, provider and model", async () => {
    const { store } = prefsStore();
    const saved = await store.save({
      ...BASE,
      title: "   ",
      mode: "weird" as unknown as AiHistoryEntryInput["mode"],
      jobId: "9" as unknown as number,
      resumeId: 4.9,
      provider: "  deepseek  ",
      model: "  m  ",
    });
    expect(saved.title).toBe("jd_analysis");
    expect(saved.mode).toBe("direct");
    expect(saved.jobId).toBeNull();
    expect(saved.resumeId).toBe(4);
    expect(saved.provider).toBe("deepseek");
    expect(saved.model).toBe("m");
    const manual = await store.save({ ...BASE, mode: "manual", title: "Manual" });
    expect(manual.mode).toBe("manual");
  });

  it("sorts newest first and updates an existing id in place", async () => {
    const { store } = prefsStore();
    const first = await store.save({
      ...BASE,
      id: "ai-a",
      title: "A",
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const third = await store.save({
      ...BASE,
      id: "ai-c",
      title: "C",
      createdAt: "2026-01-03T00:00:00.000Z",
    });
    const second = await store.save({
      ...BASE,
      id: "ai-b",
      title: "B",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    expect((await store.list()).map((entry) => entry.id)).toEqual([third.id, second.id, first.id]);
    const updated = await store.save({ ...BASE, id: "ai-b", title: "B updated" });
    expect(updated.id).toBe("ai-b");
    expect(updated.createdAt).toBe("2026-01-02T00:00:00.000Z");
    const list = await store.list();
    expect(list).toHaveLength(3);
    expect(list[1]).toMatchObject({
      id: "ai-b",
      title: "B updated",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    const inserted = await store.save({ ...BASE, id: "ai-new", createdAt: "" });
    expect(inserted.createdAt).toBe("2026-01-02T03:04:05.000Z");
    expect(await store.list()).toHaveLength(4);
    expect((await store.list()).map((entry) => entry.id)).toEqual([
      "ai-c",
      "ai-new",
      "ai-b",
      "ai-a",
    ]);
  });

  it("never auto-trims history", async () => {
    const { store, prefs } = prefsStore();
    for (let index = 0; index < 60; index += 1) {
      await store.save({ ...BASE, title: `Entry ${index}` });
    }
    const list = await store.list();
    expect(list).toHaveLength(60);
    expect(new Set(list.map((entry) => entry.title)).size).toBe(60);
    expect((prefs.raw(AI_HISTORY_SETTING_KEY) as unknown[]).length).toBe(60);
  });

  it("deletes one entry and clears all entries", async () => {
    const { store, prefs } = prefsStore();
    const a = await store.save({ ...BASE, id: "ai-a", title: "A" });
    await store.save({ ...BASE, id: "ai-b", title: "B" });
    await store.delete("ai-a");
    expect((await store.list()).map((entry) => entry.id)).toEqual(["ai-b"]);
    await store.delete("ai-a");
    await store.delete(a.id);
    expect(await store.list()).toHaveLength(1);
    await store.clear();
    expect(await store.list()).toEqual([]);
    expect(prefs.raw(AI_HISTORY_SETTING_KEY)).toEqual([]);
  });

  it("tolerates corrupt stored data and drops invalid entries", async () => {
    const { store, prefs } = prefsStore();
    await prefs.set(AI_HISTORY_SETTING_KEY, "{not json");
    expect(await store.list()).toEqual([]);
    await prefs.set(AI_HISTORY_SETTING_KEY, { not: "an array" });
    expect(await store.list()).toEqual([]);
    const valid = {
      id: "ok-1",
      createdAt: "2026-01-01T00:00:00.000Z",
      ...BASE,
    };
    await prefs.set(AI_HISTORY_SETTING_KEY, [
      valid,
      { id: "no-result", workflow: "jd_analysis" },
      { ...valid },
      null,
      { ...valid, id: "bad-workflow", workflow: "bogus" },
      { ...valid, id: "ok-2", title: "Second" },
    ]);
    const list = await store.list();
    expect(list.map((entry) => entry.id).sort()).toEqual(["ok-1", "ok-2"]);
    expect(list.find((entry) => entry.id === "ok-1")?.title).toBe("History title");
  });
});

describe("history in app_setting (db path)", () => {
  it("writes the JSON array to app_setting and leaves prefs untouched", async () => {
    const { store, prefs, db } = dbStore();
    const saved = await store.save(BASE);
    const raw = db.rows.get(AI_HISTORY_SETTING_KEY);
    expect(typeof raw).toBe("string");
    expect(JSON.parse(raw as string)).toEqual([saved]);
    expect(prefs.raw(AI_HISTORY_SETTING_KEY)).toBeUndefined();
    expect(await store.list()).toEqual([saved]);
    expect(db.reads).toBeGreaterThan(0);
    expect(db.writes).toBeGreaterThan(0);
  });

  it("keeps concurrent saves and never trims", async () => {
    const { store, db } = dbStore();
    await Promise.all(
      [0, 1, 2, 3, 4].map((index) => store.save({ ...BASE, title: `Concurrent ${index}` })),
    );
    expect((await store.list()).map((entry) => entry.title).sort()).toEqual([
      "Concurrent 0",
      "Concurrent 1",
      "Concurrent 2",
      "Concurrent 3",
      "Concurrent 4",
    ]);
    for (let index = 0; index < 12; index += 1) {
      await store.save({ ...BASE, title: `Bulk ${index}` });
    }
    expect(await store.list()).toHaveLength(17);
    expect(JSON.parse(db.rows.get(AI_HISTORY_SETTING_KEY) as string)).toHaveLength(17);
  });

  it("deletes, clears and tolerates corrupt rows", async () => {
    const { store, db } = dbStore();
    await store.save({ ...BASE, id: "ai-a", title: "A" });
    await store.save({ ...BASE, id: "ai-b", title: "B" });
    await store.delete("ai-a");
    expect((await store.list()).map((entry) => entry.id)).toEqual(["ai-b"]);
    await store.clear();
    expect(await store.list()).toEqual([]);
    expect(db.rows.get(AI_HISTORY_SETTING_KEY)).toBe("[]");
    db.rows.set(AI_HISTORY_SETTING_KEY, "{broken");
    expect(await store.list()).toEqual([]);
    const listed = await store.save({ ...BASE, id: "ai-c" });
    expect((await store.list()).map((entry) => entry.id)).toEqual([listed.id]);
  });

  it("service history APIs use app_setting when db is supplied", async () => {
    const ctx = createTestContext({ db: true });
    const saved = await ctx.service.saveHistory({ ...BASE, title: "Via service" });
    expect((await ctx.service.listHistory()).map((entry: AiHistoryEntry) => entry.id)).toEqual([
      saved.id,
    ]);
    expect(ctx.db.rows.has(AI_HISTORY_SETTING_KEY)).toBe(true);
    await ctx.service.deleteHistory(saved.id);
    expect(await ctx.service.listHistory()).toEqual([]);
    const second = await ctx.service.saveHistory({ ...BASE, title: "Second" });
    await ctx.service.clearHistory();
    expect(await ctx.service.listHistory()).toEqual([]);
    expect(second.id).toMatch(/^ai-/);
    expect(ctx.db.rows.get(AI_HISTORY_SETTING_KEY)).toBe("[]");
  });
});
