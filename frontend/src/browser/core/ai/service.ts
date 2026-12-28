// SPDX-License-Identifier: Apache-2.0
/**
 * Default AI service factory: config + secrets + consent + prompts + direct transport + history.
 *
 * Consent is re-checked on every `runDirect`; `testConnection` never reads user data or
 * consent. Secrets live in the DatasetStore secrets store and are never returned in plain
 * text by status APIs or embedded in errors/history.
 */
import type { DatasetStore } from "../datasetStore";
import { BrowserError } from "../errors";
import type { BrowserDatabasePort, PrefsPort } from "../../platform/contracts";
import {
  AI_CONFIG_PREF_KEY,
  AI_CONSENTS_PREF_KEY,
  AI_SECRET_KEY,
  configIssue,
  normalizeAiConfig,
  providerKeyFor,
} from "./config";
import { isConsentGranted, sanitizeConsentRecords, upsertConsent } from "./consent";
import { createAiHistoryStore } from "./history";
import { parseWorkflowResult } from "./parsing";
import { buildPrompt } from "./prompts";
import { DEFAULT_TIMEOUT_MS, fetchCompletion, TEST_CONNECTION_PROMPT } from "./transport";
import type {
  AiConfig,
  AiConsentRecord,
  AiConsentState,
  AiHistoryEntry,
  AiParseResult,
  AiRunOutcome,
  AiService,
  AiTestResult,
  AiWorkflowId,
  AiWorkflowInput,
} from "./types";
import { isAiWorkflowId, resolveAiScopes } from "./workflows";

/** Only the secret operations the AI service needs from the dataset store. */
export type AiSecretStore = Pick<DatasetStore, "getSecret" | "setSecret" | "deleteSecret">;

export interface AiServiceDeps {
  store: AiSecretStore;
  prefs: PrefsPort;
  /** Enables history in app_setting; without it history falls back to prefs. */
  db?: BrowserDatabasePort;
  now?: () => Date;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function isOffline(): boolean {
  try {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  } catch {
    return false;
  }
}

export function createAiService(deps: AiServiceDeps): AiService {
  const now = deps.now ?? (() => new Date());
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchImpl: typeof fetch =
    deps.fetchImpl ??
    (((input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof globalThis.fetch !== "function") {
        return Promise.reject(new TypeError("browser.ai.fetchUnavailable"));
      }
      return globalThis.fetch(input, init);
    }) as typeof fetch);
  const historyStore = createAiHistoryStore({ prefs: deps.prefs, db: deps.db, now });

  async function readConfig(): Promise<AiConfig> {
    const raw = await deps.prefs.get<unknown>(AI_CONFIG_PREF_KEY, undefined);
    return normalizeAiConfig(raw);
  }

  async function readConsents(): Promise<AiConsentRecord[]> {
    return sanitizeConsentRecords(await deps.prefs.get<unknown>(AI_CONSENTS_PREF_KEY, []));
  }

  async function resolveKey(transientKey?: string): Promise<string | undefined> {
    const transient = typeof transientKey === "string" ? transientKey.trim() : "";
    if (transient) return transient;
    const record = await deps.store.getSecret(AI_SECRET_KEY);
    const stored = typeof record?.value === "string" ? record.value.trim() : "";
    return stored || undefined;
  }

  async function consentStateFor(
    workflow: AiWorkflowId,
    input: AiWorkflowInput,
  ): Promise<{ state: AiConsentState; config: AiConfig }> {
    const config = await readConfig();
    const providerKey = providerKeyFor(config);
    const { scopes, dataTypes } = resolveAiScopes(workflow, input);
    const records = await readConsents();
    const granted = isConsentGranted(records, workflow, providerKey, scopes);
    return {
      config,
      state: { required: !granted, granted, providerKey, scopes, dataTypes },
    };
  }

  const service: AiService = {
    getConfig: () => readConfig(),

    async saveConfig(config: AiConfig): Promise<void> {
      await deps.prefs.set(AI_CONFIG_PREF_KEY, normalizeAiConfig(config));
    },

    async getKeyStatus(): Promise<{ remembered: boolean; updatedAt?: string }> {
      const record = await deps.store.getSecret(AI_SECRET_KEY);
      if (!record || typeof record.value !== "string" || !record.value.trim()) {
        return { remembered: false };
      }
      return record.updatedAt
        ? { remembered: true, updatedAt: record.updatedAt }
        : { remembered: true };
    },

    async rememberKey(key: string): Promise<void> {
      const trimmed = typeof key === "string" ? key.trim() : "";
      if (!trimmed) {
        throw new BrowserError("ai.configMissing", {
          params: { field: "apiKey" },
          detail: "apiKey",
        });
      }
      await deps.store.setSecret(AI_SECRET_KEY, trimmed);
    },

    async deleteRememberedKey(): Promise<void> {
      await deps.store.deleteSecret(AI_SECRET_KEY);
    },

    async getConsentState(workflow: AiWorkflowId, input: AiWorkflowInput): Promise<AiConsentState> {
      return (await consentStateFor(workflow, input)).state;
    },

    async grantConsent(workflow: AiWorkflowId, input: AiWorkflowInput): Promise<void> {
      const config = await readConfig();
      const providerKey = providerKeyFor(config);
      const { scopes } = resolveAiScopes(workflow, input);
      const records = await readConsents();
      const next = upsertConsent(records, {
        workflow,
        providerKey,
        scopes: [...scopes],
        grantedAt: now().toISOString(),
      });
      await deps.prefs.set(AI_CONSENTS_PREF_KEY, next);
    },

    async revokeAllConsents(): Promise<void> {
      await deps.prefs.set(AI_CONSENTS_PREF_KEY, []);
    },

    async preparePrompt(workflow: AiWorkflowId, input: AiWorkflowInput) {
      return buildPrompt(workflow, input);
    },

    parseResult(workflow: AiWorkflowId, rawText: string): AiParseResult {
      return parseWorkflowResult(workflow, rawText);
    },

    async runDirect(request): Promise<AiRunOutcome> {
      const { workflow, input } = request;
      if (!isAiWorkflowId(workflow)) {
        return { ok: false, workflow, errorCode: "ai.invalidResponse", detail: "invalid:workflow" };
      }
      if (isOffline()) return { ok: false, workflow, errorCode: "ai.offline" };
      if (request.signal?.aborted) return { ok: false, workflow, errorCode: "ai.cancelled" };
      const config = await readConfig();
      const issue = configIssue(config);
      if (issue) {
        return {
          ok: false,
          workflow,
          errorCode: "ai.configMissing",
          params: { field: issue },
          detail: issue,
        };
      }
      // Always re-check consent against the current provider key and exact scope set.
      const consent = await consentStateFor(workflow, input);
      if (!consent.state.granted) {
        return { ok: false, workflow, errorCode: "ai.consentRequired", params: { workflow } };
      }
      const apiKey = await resolveKey(request.transientKey);
      if (!apiKey) {
        return {
          ok: false,
          workflow,
          errorCode: "ai.configMissing",
          params: { field: "apiKey" },
          detail: "apiKey",
        };
      }
      const bundle = buildPrompt(workflow, input);
      const completion = await fetchCompletion({
        config,
        apiKey,
        system: bundle.system,
        user: bundle.user,
        signal: request.signal,
        timeoutMs,
        fetchImpl,
      });
      if (!completion.ok) return { ok: false, workflow, ...completion.error };
      const rawText = completion.text;
      const parsed = parseWorkflowResult(workflow, rawText);
      if (!parsed.ok) {
        return {
          ok: false,
          workflow,
          rawText,
          errorCode: "ai.parseError",
          detail: parsed.detail,
        };
      }
      return {
        ok: true,
        workflow,
        rawText,
        result: parsed.value,
        providerKey: consent.state.providerKey,
        model: config.model,
      };
    },

    async testConnection(transientKey?: string): Promise<AiTestResult> {
      const started = now().getTime();
      if (isOffline()) return { ok: false, errorCode: "ai.offline" };
      const config = await readConfig();
      const issue = configIssue(config);
      if (issue) {
        return {
          ok: false,
          errorCode: "ai.configMissing",
          params: { field: issue },
          detail: issue,
        };
      }
      const apiKey = await resolveKey(transientKey);
      if (!apiKey) {
        return {
          ok: false,
          errorCode: "ai.configMissing",
          params: { field: "apiKey" },
          detail: "apiKey",
        };
      }
      // Minimal request: no workflow prompt, no user data, no consent read/write.
      const completion = await fetchCompletion({
        config,
        apiKey,
        user: TEST_CONNECTION_PROMPT,
        minimal: true,
        timeoutMs,
        fetchImpl,
      });
      if (!completion.ok) return { ok: false, ...completion.error };
      return { ok: true, latencyMs: Math.max(0, now().getTime() - started) };
    },

    listHistory: (): Promise<AiHistoryEntry[]> => historyStore.list(),
    saveHistory: (entry) => historyStore.save(entry),
    deleteHistory: (id: string) => historyStore.delete(id),
    clearHistory: () => historyStore.clear(),
  };

  return service;
}
