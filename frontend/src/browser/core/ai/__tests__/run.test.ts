// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from "vitest";
import { AI_CONSENTS_PREF_KEY, AI_SECRET_KEY } from "../config";
import type { AiConfig, AiRunOutcome } from "../types";
import {
  anthropicText,
  createTestContext,
  hangingFetch,
  jsonResponse,
  openAiText,
  readFetchBody,
  readFetchInit,
  setNavigatorOnline,
  type TestContext,
} from "./testSupport";

const SECRET = "sk-run-secret-123456";

const BASE_CONFIG: AiConfig = {
  provider: "deepseek",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  protocol: "openai",
  temperature: 0.2,
  maxTokens: 2048,
};

const ANTHROPIC_CONFIG: AiConfig = {
  provider: "anthropic",
  baseUrl: "https://api.anthropic.com/v1",
  model: "claude-test",
  protocol: "anthropic",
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

const JD_RAW = JSON.stringify({
  summary: "Solid role",
  responsibilities: ["Build"],
  requirements: ["SQL"],
  keywords: ["TypeScript"],
  risks: ["Scope"],
  questions: ["Next steps?"],
});

async function ready(ctx: TestContext, config: AiConfig = BASE_CONFIG): Promise<void> {
  await ctx.service.saveConfig(config);
  await ctx.service.rememberKey(SECRET);
  await ctx.service.grantConsent("jd_analysis", JOB_INPUT);
}

afterEach(() => setNavigatorOnline(true));

describe("runDirect guards", () => {
  it("returns ai.offline without fetching while offline", async () => {
    const ctx = createTestContext({ db: true });
    await ready(ctx);
    setNavigatorOnline(false);
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toEqual({ ok: false, workflow: "jd_analysis", errorCode: "ai.offline" });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
    expect(ctx.db.rows.size).toBe(0);
  });

  it("re-checks consent at run time and returns ai.consentRequired without fetching", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig(BASE_CONFIG);
    await ctx.service.rememberKey(SECRET);
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({
      ok: false,
      workflow: "jd_analysis",
      errorCode: "ai.consentRequired",
    });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("re-asks when the scope expands between granting and running", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig(BASE_CONFIG);
    await ctx.service.rememberKey(SECRET);
    const base = { selectionText: "SELECTION", includeJobContext: false, job: JOB_INPUT.job };
    await ctx.service.grantConsent("resume_polish", base);
    const outcome = await ctx.service.runDirect({
      workflow: "resume_polish",
      input: { ...base, includeJobContext: true },
    });
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.consentRequired" });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("re-asks when the provider base URL changes after consent", async () => {
    const ctx = createTestContext();
    await ready(ctx);
    await ctx.service.saveConfig({ ...BASE_CONFIG, baseUrl: "https://other.example.com/v1" });
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.consentRequired" });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("reports invalid config and missing keys without fetching", async () => {
    const ctx = createTestContext();
    await ctx.service.saveConfig({ ...BASE_CONFIG, baseUrl: "not a url" });
    expect(
      await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT }),
    ).toMatchObject({
      ok: false,
      errorCode: "ai.configMissing",
      params: { field: "baseUrl" },
    });
    await ready(ctx);
    await ctx.service.deleteRememberedKey();
    expect(
      await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT }),
    ).toMatchObject({
      ok: false,
      errorCode: "ai.configMissing",
      params: { field: "apiKey" },
    });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });
});

describe("runDirect OpenAI flow", () => {
  it("sends the prompt, returns the parsed result and does not auto-save history", async () => {
    const ctx = createTestContext({ db: true });
    await ready(ctx);
    ctx.fetchImpl.mockResolvedValue(openAiText(JD_RAW));
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({
      ok: true,
      workflow: "jd_analysis",
      rawText: JD_RAW,
      providerKey: "openai|deepseek|https://api.deepseek.com",
      model: "deepseek-flash",
    });
    if (outcome.ok) {
      const result = outcome.result as { summary: string; keywords: string[] };
      expect(result.summary).toBe("Solid role");
      expect(result.keywords).toEqual(["TypeScript"]);
    }
    expect(JSON.stringify(outcome)).not.toContain(SECRET);
    expect(ctx.fetchImpl).toHaveBeenCalledTimes(1);
    const { url, init } = readFetchInit(ctx.fetchImpl);
    expect(url).toBe("https://api.deepseek.com/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${SECRET}`);
    const body = readFetchBody(ctx.fetchImpl) as {
      messages: { role: string; content: string }[];
      model: string;
    };
    expect(body.model).toBe("deepseek-flash");
    expect(body.messages[0].role).toBe("system");
    const userPrompt = body.messages[1].content;
    expect(userPrompt).toContain("JOB_DESC_SENTINEL");
    expect(userPrompt).toContain("JOB_REQ_SENTINEL");
    expect(userPrompt).not.toContain(SECRET);
    expect(JSON.stringify(body)).not.toContain(SECRET);
    expect(await ctx.service.listHistory()).toEqual([]);
    expect(ctx.db.rows.size).toBe(0);
    expect(ctx.prefs.raw(AI_CONSENTS_PREF_KEY)).toHaveLength(1);
  });

  it("uses a transient key without remembering it and prefers it over a remembered key", async () => {
    const ctx = createTestContext();
    await ready(ctx);
    ctx.fetchImpl.mockResolvedValue(openAiText(JD_RAW));
    const first = await ctx.service.runDirect({
      workflow: "jd_analysis",
      input: JOB_INPUT,
      transientKey: "sk-transient-one",
    });
    expect(first.ok).toBe(true);
    let headers = readFetchInit(ctx.fetchImpl).init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-transient-one");
    expect(ctx.secrets.records.get(AI_SECRET_KEY)?.value).toBe(SECRET);
    ctx.fetchImpl.mockClear();
    ctx.fetchImpl.mockResolvedValue(openAiText(JD_RAW));
    await ctx.service.deleteRememberedKey();
    const second = await ctx.service.runDirect({
      workflow: "jd_analysis",
      input: JOB_INPUT,
      transientKey: "sk-transient-two",
    });
    expect(second.ok).toBe(true);
    headers = readFetchInit(ctx.fetchImpl).init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk-transient-two");
    expect(await ctx.service.getKeyStatus()).toEqual({ remembered: false });
  });

  it("keeps rawText when the model output is not valid JSON", async () => {
    const ctx = createTestContext();
    await ready(ctx);
    ctx.fetchImpl.mockResolvedValue(openAiText("I could not do that."));
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({
      ok: false,
      workflow: "jd_analysis",
      errorCode: "ai.parseError",
      rawText: "I could not do that.",
      detail: "invalid_json",
    });
    expect(outcome).not.toHaveProperty("result");
  });

  it("maps HTTP failures to typed outcomes without leaking the key", async () => {
    const ctx = createTestContext();
    await ready(ctx);
    ctx.fetchImpl.mockResolvedValue(jsonResponse(401, { error: { message: `bad key ${SECRET}` } }));
    const outcome: AiRunOutcome = await ctx.service.runDirect({
      workflow: "jd_analysis",
      input: JOB_INPUT,
    });
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.auth", status: 401 });
    expect(JSON.stringify(outcome)).not.toContain(SECRET);
    if (outcome.ok === false) {
      expect(outcome.detail).toContain("***");
      expect(outcome.rawText).toBeUndefined();
    }
  });
});

describe("runDirect Anthropic flow", () => {
  it("uses the Messages endpoint, headers and top-level system prompt", async () => {
    const ctx = createTestContext();
    await ready(ctx, ANTHROPIC_CONFIG);
    ctx.fetchImpl.mockResolvedValue(anthropicText(JD_RAW));
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({
      ok: true,
      rawText: JD_RAW,
      providerKey: "anthropic|anthropic|https://api.anthropic.com/v1",
      model: "claude-test",
    });
    const { url, init } = readFetchInit(ctx.fetchImpl);
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    const headers = init.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe(SECRET);
    expect(headers["anthropic-dangerous-direct-browser-access"]).toBe("true");
    expect(headers.Authorization).toBeUndefined();
    const body = readFetchBody(ctx.fetchImpl) as {
      system: string;
      messages: { role: string; content: string }[];
      max_tokens: number;
    };
    expect(body.system.length).toBeGreaterThan(20);
    expect(body.messages).toHaveLength(1);
    expect(body.messages[0].role).toBe("user");
    expect(body.messages[0].content).toContain("JOB_DESC_SENTINEL");
    expect(body.max_tokens).toBe(2048);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });
});

describe("runDirect timeout and cancellation", () => {
  it("maps a timeout to ai.timeout", async () => {
    const ctx = createTestContext({ timeoutMs: 20, fetchImpl: hangingFetch() });
    await ready(ctx);
    const outcome = await ctx.service.runDirect({ workflow: "jd_analysis", input: JOB_INPUT });
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.timeout" });
    expect(ctx.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("returns ai.cancelled for an already-aborted signal without fetching", async () => {
    const ctx = createTestContext();
    await ready(ctx);
    const controller = new AbortController();
    controller.abort();
    const outcome = await ctx.service.runDirect({
      workflow: "jd_analysis",
      input: JOB_INPUT,
      signal: controller.signal,
    });
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.cancelled" });
    expect(ctx.fetchImpl).not.toHaveBeenCalled();
  });

  it("returns ai.cancelled when aborted during the request", async () => {
    const ctx = createTestContext({ fetchImpl: hangingFetch(), timeoutMs: 5000 });
    await ready(ctx);
    const controller = new AbortController();
    const promise = ctx.service.runDirect({
      workflow: "jd_analysis",
      input: JOB_INPUT,
      signal: controller.signal,
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ctx.fetchImpl).toHaveBeenCalledTimes(1);
    controller.abort();
    const outcome = await promise;
    expect(outcome).toMatchObject({ ok: false, errorCode: "ai.cancelled" });
  });
});
