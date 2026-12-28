// SPDX-License-Identifier: Apache-2.0
/** AI configuration defaults, presets and provider keys (never stores secrets). */
import { LLM_PRESETS, type LLMPreset } from "../../../config";
import type { AiConfig, AiProtocol } from "./types";

export const AI_CONFIG_PREF_KEY = "aiConfig";
export const AI_CONSENTS_PREF_KEY = "aiConsents";
export const AI_HISTORY_SETTING_KEY = "browser.ai.history";
export const AI_SECRET_KEY = "ai.apiKey";

export const DEFAULT_PROVIDER = "deepseek";
export const CUSTOM_PROVIDER = "custom";
export const DEFAULT_TEMPERATURE = 0.2;
export const MIN_TEMPERATURE = 0;
export const MAX_TEMPERATURE = 1;
export const DEFAULT_MAX_TOKENS = 2048;
export const MIN_MAX_TOKENS = 64;
export const MAX_MAX_TOKENS = 8192;
export const ANTHROPIC_VERSION = "2023-06-01";
export const ANTHROPIC_DIRECT_BROWSER_HEADER = "anthropic-dangerous-direct-browser-access";

export function presetForProvider(provider: string): LLMPreset | undefined {
  const id = provider.trim().toLowerCase();
  return LLM_PRESETS.find((preset) => preset.provider === id);
}

export function protocolForPreset(preset: LLMPreset | undefined): AiProtocol {
  return preset?.api_style === "anthropic" ? "anthropic" : "openai";
}

/** Base URL to use for a preset under the selected protocol (transport appends the path). */
export function baseUrlForPreset(preset: LLMPreset, protocol: AiProtocol): string {
  if (protocol === "anthropic") return preset.anthropic_base_url ?? preset.base_url;
  return preset.base_url;
}

export function configFromPreset(preset: LLMPreset): AiConfig {
  const protocol = protocolForPreset(preset);
  return {
    provider: preset.provider,
    baseUrl: baseUrlForPreset(preset, protocol),
    model: preset.model,
    protocol,
    temperature: DEFAULT_TEMPERATURE,
    maxTokens: DEFAULT_MAX_TOKENS,
  };
}

export function defaultAiConfig(): AiConfig {
  const preset = presetForProvider(DEFAULT_PROVIDER) ?? LLM_PRESETS[0];
  return configFromPreset(preset);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function clampTemperature(value: unknown, fallback = DEFAULT_TEMPERATURE): number {
  const raw = finiteNumber(value, fallback);
  return Math.min(MAX_TEMPERATURE, Math.max(MIN_TEMPERATURE, Math.round(raw * 100) / 100));
}

export function clampMaxTokens(value: unknown, fallback = DEFAULT_MAX_TOKENS): number {
  const raw = Math.round(finiteNumber(value, fallback));
  return Math.min(MAX_MAX_TOKENS, Math.max(MIN_MAX_TOKENS, raw));
}

/** Lower-case scheme/host, drop trailing slashes; keeps path case and query. */
export function normalizeBaseUrl(raw: string): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return "";
  const withoutTrailing = trimmed.replace(/\/+$/, "");
  try {
    const url = new URL(withoutTrailing);
    url.hash = "";
    return url.toString().replace(/\/+$/, "");
  } catch {
    return withoutTrailing.toLowerCase();
  }
}

export function isValidBaseUrl(raw: string): boolean {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Merge persisted/partial values over defaults. Output contains only the six config fields. */
export function normalizeAiConfig(raw: unknown): AiConfig {
  const fallback = defaultAiConfig();
  if (!isRecord(raw)) return fallback;
  const provider =
    typeof raw.provider === "string" && raw.provider.trim()
      ? raw.provider.trim().toLowerCase()
      : fallback.provider;
  const preset = presetForProvider(provider);
  const protocol: AiProtocol =
    raw.protocol === "anthropic" || raw.protocol === "openai"
      ? raw.protocol
      : protocolForPreset(preset);
  const baseUrl =
    typeof raw.baseUrl === "string"
      ? normalizeBaseUrl(raw.baseUrl)
      : preset
        ? baseUrlForPreset(preset, protocol)
        : "";
  const model = typeof raw.model === "string" ? raw.model.trim() : preset ? preset.model : "";
  return {
    provider,
    baseUrl,
    model,
    protocol,
    temperature: clampTemperature(raw.temperature),
    maxTokens: clampMaxTokens(raw.maxTokens),
  };
}

/** Stable consent key: protocol + provider + normalised base URL. */
export function providerKeyFor(config: AiConfig): string {
  return `${config.protocol}|${config.provider.trim().toLowerCase()}|${normalizeBaseUrl(config.baseUrl)}`;
}

export type AiConfigIssue = "baseUrl" | "model";

/** First blocking configuration problem, or null when the config can be sent to. */
export function configIssue(config: AiConfig): AiConfigIssue | null {
  if (!isValidBaseUrl(config.baseUrl)) return "baseUrl";
  if (!config.model.trim()) return "model";
  return null;
}

export function chatEndpoint(config: AiConfig): string {
  const base = normalizeBaseUrl(config.baseUrl);
  if (!base) return "";
  if (config.protocol === "anthropic") {
    return /\/messages$/.test(base) ? base : `${base}/messages`;
  }
  return /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
}
