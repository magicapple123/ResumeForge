// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from "vitest";
import { configFromPreset, defaultAiConfig, normalizeAiConfig, presetForProvider } from "../config";
import {
  TEST_CONNECTION_PROMPT,
  buildChatRequest,
  extractCompletionText,
  fetchCompletion,
  sanitizeErrorText,
} from "../transport";
import { hangingFetch, jsonResponse, openAiText, textResponse } from "./testSupport";

const API_KEY = "sk-test-secret-123456";

function asFetch(mock: ReturnType<typeof vi.fn>): typeof fetch {
  return mock as unknown as typeof fetch;
}

function completionWith(response: Response, overrides: Record<string, unknown> = {}) {
  const fetchImpl = vi.fn(async () => response);
  return {
    fetchImpl,
    result: fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(fetchImpl),
      timeoutMs: 500,
      ...overrides,
    }),
  };
}

describe("request building", () => {
  it("builds an OpenAI Chat Completions request", () => {
    const config = defaultAiConfig();
    const request = buildChatRequest(config, API_KEY, { system: "SYS", user: "USER" });
    expect(request.endpoint).toBe("https://api.deepseek.com/chat/completions");
    expect(request.headers).toEqual({
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`,
    });
    expect(request.body).toEqual({
      model: "deepseek-flash",
      messages: [
        { role: "system", content: "SYS" },
        { role: "user", content: "USER" },
      ],
      temperature: 0.2,
      max_tokens: 2048,
      stream: false,
    });
    expect(JSON.stringify(request.body)).not.toContain(API_KEY);
  });

  it("builds a minimal connection request with no user data", () => {
    const request = buildChatRequest(defaultAiConfig(), API_KEY, {
      user: TEST_CONNECTION_PROMPT,
      minimal: true,
    });
    const body = request.body as {
      messages: { role: string; content: string }[];
      max_tokens: number;
      temperature: number;
    };
    expect(body.messages).toEqual([{ role: "user", content: TEST_CONNECTION_PROMPT }]);
    expect(body.max_tokens).toBe(8);
    expect(body.temperature).toBe(0);
    expect(JSON.stringify(body)).not.toContain("JOB_DESC_SENTINEL");
  });

  it("does not duplicate an endpoint already present in the base URL", () => {
    const chat = normalizeAiConfig({ baseUrl: "https://gateway.test/v1/chat/completions" });
    expect(buildChatRequest(chat, API_KEY, { user: "x" }).endpoint).toBe(
      "https://gateway.test/v1/chat/completions",
    );
    const messages = normalizeAiConfig({
      protocol: "anthropic",
      provider: "anthropic",
      baseUrl: "https://gateway.test/v1/messages",
    });
    expect(buildChatRequest(messages, API_KEY, { user: "x" }).endpoint).toBe(
      "https://gateway.test/v1/messages",
    );
  });

  it("builds an Anthropic Messages request with the direct-browser headers", () => {
    const preset = presetForProvider("anthropic");
    expect(preset).toBeDefined();
    const config = { ...configFromPreset(preset!), temperature: 1.5 };
    const request = buildChatRequest(config, API_KEY, { system: "SYS", user: "USER" });
    expect(request.endpoint).toBe("https://api.anthropic.com/v1/messages");
    expect(request.headers).toEqual({
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    });
    expect(request.headers.Authorization).toBeUndefined();
    expect(request.body).toMatchObject({
      system: "SYS",
      messages: [{ role: "user", content: "USER" }],
      max_tokens: 2048,
      temperature: 1,
    });
  });

  it("uses the preset Anthropic-compatible base URL for DeepSeek", () => {
    const config = normalizeAiConfig({ provider: "deepseek", protocol: "anthropic" });
    expect(config.baseUrl).toBe("https://api.deepseek.com/anthropic/v1");
    expect(buildChatRequest(config, API_KEY, { user: "x" }).endpoint).toBe(
      "https://api.deepseek.com/anthropic/v1/messages",
    );
  });
});

describe("response text extraction", () => {
  it("extracts OpenAI string and array content", () => {
    expect(extractCompletionText("openai", { choices: [{ message: { content: "A" } }] })).toEqual({
      recognized: true,
      text: "A",
    });
    expect(
      extractCompletionText("openai", {
        choices: [
          {
            message: {
              content: [
                { type: "text", text: "A" },
                { type: "text", text: "B" },
              ],
            },
          },
        ],
      }),
    ).toEqual({ recognized: true, text: "AB" });
    expect(extractCompletionText("openai", { choices: [{ text: "legacy" }] })).toEqual({
      recognized: true,
      text: "legacy",
    });
  });

  it("extracts only text blocks from Anthropic responses", () => {
    expect(
      extractCompletionText("anthropic", {
        content: [
          { type: "thinking", thinking: "hidden" },
          { type: "text", text: "A" },
          { type: "text", text: "B" },
        ],
      }),
    ).toEqual({ recognized: true, text: "A\nB" });
    expect(extractCompletionText("anthropic", { completion: "legacy" })).toEqual({
      recognized: true,
      text: "legacy",
    });
  });

  it("reports unrecognized payloads", () => {
    expect(extractCompletionText("openai", { foo: 1 }).recognized).toBe(false);
    expect(extractCompletionText("openai", { choices: [] }).recognized).toBe(false);
    expect(extractCompletionText("anthropic", { foo: 1 }).recognized).toBe(false);
    expect(extractCompletionText("anthropic", { content: [] })).toEqual({
      recognized: true,
      text: "",
    });
  });
});

describe("HTTP and network error mapping", () => {
  it("maps 401/403 to ai.auth and 429 to ai.rateLimit without leaking the key", async () => {
    for (const status of [401, 403]) {
      const { result } = completionWith(
        jsonResponse(status, { error: { message: `Invalid key ${API_KEY} Bearer ${API_KEY}` } }),
      );
      const outcome = await result;
      expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.auth", status } });
      if (!outcome.ok) {
        expect(outcome.error.detail).not.toContain(API_KEY);
        expect(outcome.error.detail).toContain("***");
        expect(JSON.stringify(outcome)).not.toContain(API_KEY);
      }
    }
    const rate = await completionWith(
      jsonResponse(429, { error: { message: "Too many requests" } }),
    ).result;
    expect(rate).toMatchObject({ ok: false, error: { errorCode: "ai.rateLimit", status: 429 } });
  });

  it("maps other HTTP statuses to ai.http with a sanitized, truncated detail", async () => {
    const longBody = "<html>Internal error " + API_KEY + " " + "detail ".repeat(120) + "</html>";
    const { result } = completionWith(textResponse(500, longBody));
    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.http", status: 500 } });
    if (!outcome.ok) {
      const detail = outcome.error.detail ?? "";
      expect(detail).not.toContain(API_KEY);
      expect(detail).not.toContain("<html>");
      expect(detail.length).toBeLessThanOrEqual(243);
      expect(detail).toContain("***");
    }
    const badRequest = await completionWith(jsonResponse(400, { detail: "bad model" })).result;
    expect(badRequest).toMatchObject({
      ok: false,
      error: { errorCode: "ai.http", status: 400, detail: "bad model" },
    });
  });

  it("maps fetch TypeError to ai.network and explicit CORS messages to ai.cors", async () => {
    const network = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    const first = await fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(network),
    });
    expect(first).toMatchObject({ ok: false, error: { errorCode: "ai.network" } });
    if (!first.ok) {
      expect(first.error.detail).toBe("Failed to fetch");
      expect(first.error.params).toMatchObject({ likely: "cors-or-network" });
    }
    const cors = vi.fn(async () => {
      throw new TypeError(`Blocked by CORS policy for ${API_KEY}`);
    });
    const second = await fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(cors),
    });
    expect(second).toMatchObject({ ok: false, error: { errorCode: "ai.cors" } });
    if (!second.ok) expect(JSON.stringify(second)).not.toContain(API_KEY);
  });

  it("maps unknown network errors safely", async () => {
    const failing = vi.fn(async () => {
      throw new Error(`socket closed while using ${API_KEY}`);
    });
    const outcome = await fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(failing),
    });
    expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.network" } });
    if (!outcome.ok) {
      expect(outcome.error.detail).not.toContain(API_KEY);
      expect(outcome.error.detail).toContain("socket closed");
    }
  });

  it("maps invalid JSON, wrong shape and empty content to ai.invalidResponse", async () => {
    expect(await completionWith(textResponse(200, "not json")).result).toMatchObject({
      ok: false,
      error: { errorCode: "ai.invalidResponse", detail: "response_not_json" },
    });
    expect(await completionWith(jsonResponse(200, { foo: 1 })).result).toMatchObject({
      ok: false,
      error: { errorCode: "ai.invalidResponse", detail: "response_shape" },
    });
    expect(
      await completionWith(jsonResponse(200, { choices: [{ message: { content: "  " } }] })).result,
    ).toMatchObject({
      ok: false,
      error: { errorCode: "ai.invalidResponse", detail: "empty_text" },
    });
    const minimalEmpty = await completionWith(
      jsonResponse(200, { choices: [{ message: { content: "" } }] }),
      {
        minimal: true,
        user: TEST_CONNECTION_PROMPT,
      },
    ).result;
    expect(minimalEmpty).toEqual({ ok: true, text: "" });
  });

  it("returns model text on success and sends credentials only in headers", async () => {
    const { fetchImpl, result } = completionWith(openAiText("  model output  "));
    const outcome = await result;
    expect(outcome).toEqual({ ok: true, text: "  model output  " });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe("https://api.deepseek.com/chat/completions");
    expect(call[1]).toMatchObject({ method: "POST", credentials: "omit" });
    expect((call[1].headers as Record<string, string>).Authorization).toBe(`Bearer ${API_KEY}`);
    expect(String(call[1].body)).not.toContain(API_KEY);
  });
});

describe("timeouts and cancellation", () => {
  it("maps an expired timeout to ai.timeout", async () => {
    const fetchImpl = hangingFetch();
    const outcome = await fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(fetchImpl),
      timeoutMs: 20,
    });
    expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.timeout" } });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("maps an external abort to ai.cancelled", async () => {
    const fetchImpl = hangingFetch();
    const controller = new AbortController();
    const promise = fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(fetchImpl),
      signal: controller.signal,
      timeoutMs: 5000,
    });
    setTimeout(() => controller.abort(), 10);
    const outcome = await promise;
    expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.cancelled" } });
  });

  it("does not start a fetch when already aborted", async () => {
    const fetchImpl = vi.fn();
    const controller = new AbortController();
    controller.abort();
    const outcome = await fetchCompletion({
      config: defaultAiConfig(),
      apiKey: API_KEY,
      user: "hello",
      fetchImpl: asFetch(fetchImpl),
      signal: controller.signal,
    });
    expect(outcome).toMatchObject({ ok: false, error: { errorCode: "ai.cancelled" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("error detail sanitization", () => {
  it("redacts the exact key, bearer tokens and sk- patterns, then truncates", () => {
    const text = `x ${API_KEY} Bearer abc.def sk-abcdefghij ${"y".repeat(400)}`;
    const safe = sanitizeErrorText(text, API_KEY);
    expect(safe).not.toContain(API_KEY);
    expect(safe).not.toContain("Bearer abc");
    expect(safe).not.toContain("sk-abcdefghij");
    expect(safe.length).toBeLessThanOrEqual(243);
  });
});
