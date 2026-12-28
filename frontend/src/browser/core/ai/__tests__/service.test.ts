// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from "vitest";
import { AI_CONFIG_PREF_KEY, AI_CONSENTS_PREF_KEY, AI_SECRET_KEY, providerKeyFor } from "../config";
import { TEST_CONNECTION_PROMPT } from "../transport";
import type { AiConfig } from "../types";
import { BrowserError } from "../../errors";
import {
  anthropicText,
  createTestContext,
  jsonResponse,
  openAiText,
  readFetchBody,
  readFetchInit,
  setNavigatorOnline,
} from "./testSupport";

const BASE_CONFIG: AiConfig = {
  provider: "deepseek",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  protocol: "openai",
  temperature: 0.2,
  maxTokens: 2048,
};

const JOB_INPUT = {
  job: {
    id: 1,
    title: "Backend Engineer",
    company: "Acme",
    description: "JOB_DESC_SENTINEL",
    requirements: "JOB_REQ_SENTINEL",
    additionalInfo: "JOB_ADD_SENTINEL",
  },
};

afterEach(() => setNavigatorOnline(true));

describe("configuration", () => {
  it("defaults to the DeepSeek preset", async () => {
    const ctx = createTestContext();
    expect(await ctx.service.getConfig()).toEqual(BASE_CONFIG);
    expect(await ctx.service.getConfig()).not.toHaveProperty("apiKey");
  });

  it("saves only the six config fields, clamps values and never stores a key", async () => {
    const ctx = createTestContext();
    const dirty = {
      ...BASE_CONFIG,
      baseUrl: "https://API.DeepSeek.com/",
      temperature: 9,
      maxTokens: 999999,
      apiKey: "LEAK_SENTINEL",
    } as AiConfig & { apiKey: string };
    await ctx.service.saveConfig(dirty);
    const saved = await ctx.service.getConfig();
    expect(saved).toEqual({
      ...BASE_CONFIG,
      baseUrl: "https://api.deepseek.com",
      temperature: 1,
      maxTokens: 8192,
    });
    expect(ctx.prefs.keys()).toEqual([AI_CONFIG_PREF_KEY]);
    expect(JSON.stringify(ctx.prefs.raw(AI_CONFIG_PREF_KEY))).not.toContain("LEAK_SENTINEL");
    expect(ctx.prefs.raw(AI_CONFIG_PREF_KEY)).not.toHaveProperty("apiKey");
    expect(ctx.secrets.records.size).toBe(0);
  });

  it("merges partial or malformed stored config over preset defaults", async () => {
    const ctx = createTestContext();
    await ctx.prefs.set(AI_CONFIG_PREF_KEY, { provider: "anthropic" });
    expect(await ctx.service.getConfig()).toMatchObject({
      provider: "anthropic",
      protocol: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-sonnet-5-5",
    });
    await ctx.prefs.set(AI_CONFIG_PREF_KEY, "garbage");
    expect(await ctx.service.getConfig()).toEqual(BASE_CONFIG);
    await ctx.prefs.set(AI_CONFIG_PREF_KEY, { baseUrl: "not a url", model: "" });
    const invalid = await ctx.service.getConfig();
    expect(invalid.baseUrl).toBe("not a url");
    expect(invalid.model).toBe("");
  });

  it("derives providerKey from protocol, provider and normalised baseUrl", async () => {
    const ctx = createTestContext();
    expect(providerKeyFor(BASE_CONFIG)).toBe("openai|deepseek|https://api.deepseek.com");
    expect(providerKeyFor({ ...BASE_CONFIG, baseUrl: "HTTPS://API.DEEPSEEK.COM///" })).toBe(
      "openai|deepseek|https://api.deepseek.com",
    );
    ctx.fetchImpl.mockResolvedValue(openAiText("{}"));
    const state = await ctx.service.getConsentState("jd_analysis", JOB_INPUT);
    expect(state.providerKey).toBe("openai|deepseek|https://api.deepseek.com");
  });
});

describe("key management", () => {
  it("remembers, masks, reports status and deletes the key", async () => {
    const ctx = createTestContext();
    const secret = "sk-key-secret-123456";
    expect(await ctx.service.getKeyStatus()).toEqual({ remembered: false });
    await ctx.service.rememberKey(`  ${secret}  `);
    expect(ctx.secrets.records.get(AI_SECRET_KEY)?.value).toBe(secret);
    const status = await ctx.service.getKeyStatus();
    expect(status).toEqual({ remembered: true, updatedAt: ctx.secrets.updatedAt });
    expect(Object.keys(status).sort()).toEqual(["remembered", "updatedAt"]);
    expect(JSON.stringify(status)).not.toContain(secret);
    expect(JSON.stringify(await ctx.service.getConfig())).not.toContain(secret);
    await ctx.service.deleteRememberedKey();
    expect(await ctx.service.getKeyStatus()).toEqual({ remembered: false });
    expect(ctx.secrets.records.has(AI_SECRET_KEY)).toBe(false);
    await ctx.service.deleteRememberedKey();
    expect(await ctx.service.getKeyStatus()).toEqual({ remembered: false });
  });

  it("rejects an empty key without touching stored secrets", async () => {
    const ctx = createTestContext();
    await ctx.service.rememberKey("sk-existing-secret");
    let caught: unknown;
    try {
      await ctx.service.rememberKey("   ");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BrowserError);
    expect((caught as BrowserError).code).toBe("ai.configMissing");
    expect((caught as BrowserError).message).not.toContain("sk-existing-secret");
    expect(ctx.secrets.records.get(AI_SECRET_KEY)?.value).toBe("sk-existing-secret");
  });
});

describe("consent", () => {
  it("requires and records consent for a workflow/provider/scope set", async () => {
    const ctx = createTestContext();
    const before = await ctx.service.getConsentState("jd_analysis", JOB_INPUT);
    expect(before).toEqual({
      required: true,
      granted: false,
      providerKey: "openai|deepseek|https://api.deepseek.com",
      scopes: ["job"],
      dataTypes: ["job"],
    });
    await ctx.service.grantConsent("jd_analysis", JOB_INPUT);
    expect(await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).toMatchObject({
      required: false,
      granted: true,
      scopes: ["job"],
    });
    const records = ctx.prefs.raw(AI_CONSENTS_PREF_KEY) as Record<string, unknown>[];
    expect(records).toEqual([
      {
        workflow: "jd_analysis",
        providerKey: "openai|deepseek|https://api.deepseek.com",
        scopes: ["job"],
        grantedAt: "2026-01-02T03:04:05.000Z",
      },
    ]);
    expect(JSON.stringify(records)).not.toContain("apiKey");
  });

  it("requires a fresh consent when instructions add a scope, and again when they disappear", async () => {
    const ctx = createTestContext();
    const plain = { job: JOB_INPUT.job };
    const withInstructions = { ...plain, instructions: "Focus on backend" };
    await ctx.service.grantConsent("jd_analysis", plain);
    expect(await ctx.service.getConsentState("jd_analysis", withInstructions)).toMatchObject({
      granted: false,
      required: true,
      scopes: ["job", "instructions"],
    });
    await ctx.service.grantConsent("jd_analysis", withInstructions);
    expect(await ctx.service.getConsentState("jd_analysis", withInstructions)).toMatchObject({
      granted: true,
      scopes: ["job", "instructions"],
    });
    expect(await ctx.service.getConsentState("jd_analysis", plain)).toMatchObject({
      granted: false,
      scopes: ["job"],
    });
    const records = ctx.prefs.raw(AI_CONSENTS_PREF_KEY) as unknown[];
    expect(records).toHaveLength(1);
  });

  it("re-asks when resume_polish expands to include the job context", async () => {
    const ctx = createTestContext();
    const base = { selectionText: "SELECTION", includeJobContext: false, job: JOB_INPUT.job };
    await ctx.service.grantConsent("resume_polish", base);
    expect(await ctx.service.getConsentState("resume_polish", base)).toMatchObject({
      granted: true,
    });
    const expanded = { ...base, includeJobContext: true };
    expect(await ctx.service.getConsentState("resume_polish", expanded)).toMatchObject({
      granted: false,
      scopes: ["job", "selection"],
    });
    await ctx.service.grantConsent("resume_polish", expanded);
    expect(await ctx.service.getConsentState("resume_polish", expanded)).toMatchObject({
      granted: true,
    });
    expect(await ctx.service.getConsentState("resume_polish", base)).toMatchObject({
      granted: false,
    });
  });

  it("re-asks after protocol/provider/baseUrl changes but not after model-only changes", async () => {
    const ctx = createTestContext();
    await ctx.service.grantConsent("jd_analysis", JOB_INPUT);
    await ctx.service.saveConfig({ ...BASE_CONFIG, model: "another-model" });
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(true);
    await ctx.service.saveConfig({ ...BASE_CONFIG, baseUrl: "https://gateway.example.com/v1" });
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(false);
    await ctx.service.saveConfig(BASE_CONFIG);
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(true);
    await ctx.service.saveConfig({
      ...BASE_CONFIG,
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
    });
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(false);
    await ctx.service.saveConfig({ ...BASE_CONFIG, protocol: "anthropic" });
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(false);
  });

  it("keeps workflows independent and revokes all consents", async () => {
    const ctx = createTestContext();
    await ctx.service.grantConsent("jd_analysis", JOB_INPUT);
    expect(
      (await ctx.service.getConsentState("job_match", { ...JOB_INPUT, resume: { text: "RESUME" } }))
        .granted,
    ).toBe(false);
    await ctx.service.revokeAllConsents();
    expect(ctx.prefs.raw(AI_CONSENTS_PREF_KEY)).toEqual([]);
    expect((await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).granted).toBe(false);
    await ctx.service.revokeAllConsents();
    expect(ctx.prefs.raw(AI_CONSENTS_PREF_KEY)).toEqual([]);
  });

  it("ignores malformed stored consent records", async () => {
    const ctx = createTestContext();
    await ctx.prefs.set(AI_CONSENTS_PREF_KEY, [
      null,
      { workflow: "unknown", providerKey: "x", scopes: ["job"] },
      { workflow: "jd_analysis", providerKey: 42, scopes: ["job"] },
      {
        workflow: "jd_analysis",
        providerKey: "openai|deepseek|https://api.deepseek.com",
        scopes: ["job", 3],
      },
    ]);
    expect(await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).toMatchObject({
      granted: true,
    });
    await ctx.prefs.set(AI_CONSENTS_PREF_KEY, "broken");
    expect(await ctx.service.getConsentState("jd_analysis", JOB_INPUT)).toMatchObject({
      granted: false,
    });
  });
});

describe("prompt and parse helpers", () => {
  it("prepares a prompt while offline without fetching or writing consent", async () => {
    const ctx = createTestContext();
    setNavigatorOnline(false);
    const bundle = await ctx.service.preparePrompt("jd_analysis", JOB_INPUT);
    expect(bundle.workflow).toBe("jd_analysis");
    expect(bundle.promptText).toContain("JOB_DESC_SENTINEL");
    expect(bundle.scopes).toEqual(["job"]);
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
    expect(ctx.prefs.keys()).toEqual([]);
  });

  it("parses results synchronously", () => {
    const ctx = createTestContext();
    const raw = JSON.stringify({
      summary: "S",
      responsibilities: [],
      requirements: [],
      keywords: [],
      risks: [],
      questions: [],
    });
    const parsed = ctx.service.parseResult("jd_analysis", raw);
    expect(parsed.ok).toBe(true);
    expect((parsed as { value: { summary: string } }).value.summary).toBe("S");
    expect(ctx.service.parseResult("jd_analysis", "oops")).toMatchObject({
      ok: false,
      errorCode: "ai.parseError",
      rawText: "oops",
    });
  });
});

describe("testConnection", () => {
  it("returns ai.offline without fetching while offline", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig(BASE_CONFIG);
    await ctx.service.rememberKey("sk-secret-key");
    setNavigatorOnline(false);
    expect(await ctx.service.testConnection()).toEqual({ ok: false, errorCode: "ai.offline" });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("reports missing config or key without fetching", async () => {
    const ctx = createTestContext();
    expect(await ctx.service.testConnection()).toMatchObject({
      ok: false,
      errorCode: "ai.configMissing",
      params: { field: "apiKey" },
    });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
    await ctx.service.rememberKey("sk-secret-key");
    await ctx.service.saveConfig({ ...BASE_CONFIG, baseUrl: "" });
    expect(await ctx.service.testConnection()).toMatchObject({
      ok: false,
      errorCode: "ai.configMissing",
      params: { field: "baseUrl" },
    });
    await ctx.service.saveConfig({ ...BASE_CONFIG, model: "" });
    expect(await ctx.service.testConnection()).toMatchObject({
      ok: false,
      errorCode: "ai.configMissing",
      params: { field: "model" },
    });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a minimal request with no user data and no consent or history writes", async () => {
    const ctx = createTestContext({ db: true });
    await ctx.service.saveConfig(BASE_CONFIG);
    await ctx.service.rememberKey("sk-secret-key");
    ctx.fetchImpl.mockResolvedValue(openAiText("OK"));
    const result = await ctx.service.testConnection();
    expect(result).toEqual({ ok: true, latencyMs: 0 });
    expect(ctx.fetchImpl).toHaveBeenCalledTimes(1);
    const { url, init } = readFetchInit(ctx.fetchImpl);
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-secret-key");
    const body = readFetchBody(ctx.fetchImpl) as {
      max_tokens: number;
      temperature: number;
      messages: unknown[];
    };
    expect(body.max_tokens).toBe(8);
    expect(body.temperature).toBe(0);
    expect(body.messages).toEqual([{ role: "user", content: TEST_CONNECTION_PROMPT }]);
    expect(JSON.stringify(body)).not.toContain("JOB_DESC_SENTINEL");
    expect(ctx.prefs.raw(AI_CONSENTS_PREF_KEY)).toBeUndefined();
    expect(ctx.prefs.keys()).toEqual([AI_CONFIG_PREF_KEY]);
    expect(ctx.db.rows.size).toBe(0);
    expect(ctx.db.writes).toBe(0);
    expect(await ctx.service.listHistory()).toEqual([]);
    expect((await ctx.service.getKeyStatus()).remembered).toBe(true);
  });

  it("uses a transient key for the test without remembering it", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig(BASE_CONFIG);
    ctx.fetchImpl.mockResolvedValue(openAiText("OK"));
    const result = await ctx.service.testConnection("sk-transient-only");
    expect(result.ok).toBe(true);
    const { init } = readFetchInit(ctx.fetchImpl);
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-transient-only");
    expect(await ctx.service.getKeyStatus()).toEqual({ remembered: false });
    expect(ctx.secrets.records.size).toBe(0);
  });

  it("uses the Anthropic Messages endpoint and headers for the connection test", async () => {
    const ctx = createTestContext();
    const config: AiConfig = {
      provider: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      model: "claude-test",
      protocol: "anthropic",
      temperature: 0.2,
      maxTokens: 2048,
    };
    await ctx.service.saveConfig(config);
    await ctx.service.rememberKey("sk-ant-secret");
    ctx.fetchImpl.mockResolvedValue(anthropicText("OK"));
    expect(await ctx.service.testConnection()).toEqual({ ok: true, latencyMs: 0 });
    const { url, init } = readFetchInit(ctx.fetchImpl);
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-secret");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(headers.Authorization).toBeUndefined();
  });

  it("surfaces HTTP errors from the connection test safely", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig(BASE_CONFIG);
    await ctx.service.rememberKey("sk-secret-key");
    ctx.fetchImpl.mockResolvedValue(
      jsonResponse(401, { error: { message: "bad key sk-secret-key" } }),
    );
    const result = await ctx.service.testConnection();
    expect(result).toMatchObject({ ok: false, errorCode: "ai.auth", status: 401 });
    expect(JSON.stringify(result)).not.toContain("sk-secret-key");
  });
});
