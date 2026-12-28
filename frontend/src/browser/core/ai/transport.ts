// SPDX-License-Identifier: Apache-2.0
/**
 * Direct browser-to-provider transport (OpenAI Chat Completions and Anthropic Messages).
 *
 * No request/response logging happens here, and error details are always redacted and
 * truncated before they leave this module. API keys live only in request headers.
 */
import type { AiConfig, AiProtocol } from "./types";
import {
  ANTHROPIC_DIRECT_BROWSER_HEADER,
  ANTHROPIC_VERSION,
  chatEndpoint,
  clampMaxTokens,
  clampTemperature,
} from "./config";

export const DEFAULT_TIMEOUT_MS = 60_000;
const TEST_MAX_TOKENS = 8;
const MAX_DETAIL_CHARS = 240;
/** Minimal prompt for connection checks; carries no user data. */
export const TEST_CONNECTION_PROMPT = "Reply with OK.";

export interface AiTransportError {
  errorCode: string;
  params?: Record<string, string | number>;
  detail?: string;
  status?: number;
}

export type AiCompletionResult =
  { ok: true; text: string } | { ok: false; error: AiTransportError };

export interface ChatRequestParams {
  system?: string;
  user: string;
  minimal?: boolean;
}

export interface BuiltChatRequest {
  endpoint: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function buildChatRequest(
  config: AiConfig,
  apiKey: string,
  params: ChatRequestParams,
): BuiltChatRequest {
  const endpoint = chatEndpoint(config);
  const minimal = params.minimal === true;
  const maxTokens = minimal ? TEST_MAX_TOKENS : clampMaxTokens(config.maxTokens);
  if (config.protocol === "anthropic") {
    const temperature = minimal ? 0 : Math.min(1, clampTemperature(config.temperature));
    const body: Record<string, unknown> = {
      model: config.model,
      max_tokens: maxTokens,
      temperature,
      messages: [{ role: "user", content: params.user }],
    };
    if (params.system) body.system = params.system;
    return {
      endpoint,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
        [ANTHROPIC_DIRECT_BROWSER_HEADER]: "true",
      },
      body,
    };
  }
  const temperature = minimal ? 0 : clampTemperature(config.temperature);
  const messages = params.system
    ? [
        { role: "system", content: params.system },
        { role: "user", content: params.user },
      ]
    : [{ role: "user", content: params.user }];
  return {
    endpoint,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: {
      model: config.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    },
  };
}

export interface ExtractedText {
  recognized: boolean;
  text: string;
}

/** Pull assistant text out of an OpenAI or Anthropic response payload. */
export function extractCompletionText(protocol: AiProtocol, payload: unknown): ExtractedText {
  if (!isRecord(payload)) return { recognized: false, text: "" };
  if (protocol === "anthropic") {
    if (Array.isArray(payload.content)) {
      const parts: string[] = [];
      for (const block of payload.content) {
        if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
          parts.push(block.text);
        }
      }
      return { recognized: true, text: parts.join("\n") };
    }
    if (typeof payload.completion === "string")
      return { recognized: true, text: payload.completion };
    return { recognized: false, text: "" };
  }
  const choices = payload.choices;
  if (!Array.isArray(choices) || choices.length === 0) return { recognized: false, text: "" };
  const first = choices[0];
  if (!isRecord(first)) return { recognized: false, text: "" };
  if (isRecord(first.message)) {
    const content = first.message.content;
    if (typeof content === "string") return { recognized: true, text: content };
    if (content === null || content === undefined) return { recognized: true, text: "" };
    if (Array.isArray(content)) {
      const parts: string[] = [];
      for (const part of content) {
        if (typeof part === "string") parts.push(part);
        else if (isRecord(part) && typeof part.text === "string") parts.push(part.text);
      }
      return { recognized: true, text: parts.join("") };
    }
  }
  if (typeof first.text === "string") return { recognized: true, text: first.text };
  return { recognized: false, text: "" };
}

/** Replace ASCII control characters without a control-character regex literal. */
function withoutControlChars(text: string): string {
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    out += code <= 0x1f || code === 0x7f ? " " : text[index];
  }
  return out;
}

/** Remove a known secret, common key shapes and control characters, then truncate. */
export function sanitizeErrorText(input: string, apiKey: string): string {
  let text = typeof input === "string" ? input : "";
  if (apiKey) text = text.split(apiKey).join("***");
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer ***");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "sk-***");
  text = withoutControlChars(text).replace(/\s+/g, " ").trim();
  if (text.length > MAX_DETAIL_CHARS) text = `${text.slice(0, MAX_DETAIL_CHARS)}...`;
  return text;
}

function errorMessageFromBody(bodyText: string, apiKey: string): string | undefined {
  const trimmed = bodyText.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isRecord(parsed)) {
      const candidates: unknown[] = [];
      const nested = parsed.error;
      if (typeof nested === "string") candidates.push(nested);
      else if (isRecord(nested)) candidates.push(nested.message, nested.code, nested.type);
      candidates.push(parsed.message, parsed.detail, parsed.msg);
      for (const candidate of candidates) {
        if (typeof candidate === "string" && candidate.trim()) {
          const safe = sanitizeErrorText(candidate, apiKey);
          if (safe) return safe;
        }
      }
    }
  } catch {
    // Not JSON: fall back to the raw response text.
  }
  const safe = sanitizeErrorText(trimmed, apiKey);
  return safe || undefined;
}

function mapHttpError(status: number, bodyText: string, apiKey: string): AiTransportError {
  const errorCode =
    status === 401 || status === 403 ? "ai.auth" : status === 429 ? "ai.rateLimit" : "ai.http";
  const error: AiTransportError = { errorCode, status, params: { status } };
  const detail = errorMessageFromBody(bodyText, apiKey);
  if (detail) error.detail = detail;
  return error;
}

interface FetchFailureFlags {
  timedOut: boolean;
  aborted: boolean;
  apiKey: string;
}

function mapFetchFailure(error: unknown, flags: FetchFailureFlags): AiTransportError {
  if (flags.aborted) return { errorCode: "ai.cancelled" };
  if (flags.timedOut) return { errorCode: "ai.timeout" };
  const name =
    error && typeof error === "object" ? String((error as { name?: unknown }).name ?? "") : "";
  const rawMessage =
    error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (name === "AbortError" || name === "TimeoutError") return { errorCode: "ai.timeout" };
  const safe = sanitizeErrorText(rawMessage, flags.apiKey);
  if (name === "TypeError" || error instanceof TypeError) {
    const corsLike = /cors|cross-origin|blocked by/i.test(rawMessage);
    return {
      errorCode: corsLike ? "ai.cors" : "ai.network",
      detail: safe || "typeerror",
      params: { likely: corsLike ? "cors" : "cors-or-network" },
    };
  }
  return { errorCode: "ai.network", detail: safe || "network_error" };
}

export interface FetchCompletionOptions {
  config: AiConfig;
  apiKey: string;
  system?: string;
  user: string;
  minimal?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl: typeof fetch;
}

/** Send one completion request with timeout + external cancellation support. */
export async function fetchCompletion(
  options: FetchCompletionOptions,
): Promise<AiCompletionResult> {
  const { config, apiKey, signal } = options;
  if (signal?.aborted) return { ok: false, error: { errorCode: "ai.cancelled" } };
  const request = buildChatRequest(config, apiKey, {
    system: options.system,
    user: options.user,
    minimal: options.minimal,
  });
  if (!request.endpoint) {
    return {
      ok: false,
      error: { errorCode: "ai.configMissing", params: { field: "baseUrl" }, detail: "baseUrl" },
    };
  }
  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = Math.max(1, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const response = await options.fetchImpl(request.endpoint, {
      method: "POST",
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
    });
    if (!response.ok) {
      let bodyText = "";
      try {
        bodyText = await response.text();
      } catch {
        // An unreadable error body must not hide the HTTP status.
      }
      return { ok: false, error: mapHttpError(response.status, bodyText, apiKey) };
    }
    let payloadText = "";
    try {
      payloadText = await response.text();
    } catch (error) {
      return {
        ok: false,
        error: mapFetchFailure(error, { timedOut, aborted: Boolean(signal?.aborted), apiKey }),
      };
    }
    let payload: unknown;
    try {
      payload = JSON.parse(payloadText) as unknown;
    } catch {
      return { ok: false, error: { errorCode: "ai.invalidResponse", detail: "response_not_json" } };
    }
    const extracted = extractCompletionText(config.protocol, payload);
    if (!extracted.recognized) {
      return { ok: false, error: { errorCode: "ai.invalidResponse", detail: "response_shape" } };
    }
    if (options.minimal !== true && extracted.text.trim() === "") {
      return { ok: false, error: { errorCode: "ai.invalidResponse", detail: "empty_text" } };
    }
    return { ok: true, text: extracted.text };
  } catch (error) {
    return {
      ok: false,
      error: mapFetchFailure(error, { timedOut, aborted: Boolean(signal?.aborted), apiKey }),
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
