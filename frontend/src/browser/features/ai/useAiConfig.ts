// SPDX-License-Identifier: Apache-2.0
/** Config/key state for the AI workspace: load, validate, save, remember/delete key, test connection. */
import { App } from "antd";
import { useCallback, useEffect, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { BrowserPlatform } from "../../platform/contracts";
import { configIssue } from "../../core/ai/config";
import type { AiConfig, AiTestResult } from "../../core/ai/types";
import { errorText } from "../../ui/errorText";
import { configFieldErrorKey } from "./aiCopy";
import type { AiKeyStatus } from "./aiTypes";

export type AiConfigStatus = "loading" | "ready" | "error";
export type AiConfigApi = ReturnType<typeof useAiConfig>;
export type ConfigField = "baseUrl" | "model" | "apiKey";
export type EnsureReadyResult =
  { ok: true; config: AiConfig; transientKey?: string } | { ok: false; field?: ConfigField };

export function useAiConfig(platform: BrowserPlatform, offline: boolean) {
  const { t } = useI18n();
  const { message } = App.useApp();
  const [status, setStatus] = useState<AiConfigStatus>("loading");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [draft, setDraft] = useState<AiConfig | null>(null);
  const [keyStatus, setKeyStatus] = useState<AiKeyStatus>({ remembered: false });
  const [keyInput, setKeyInputState] = useState("");
  const [remember, setRemember] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AiTestResult | null>(null);
  const [configError, setConfigError] = useState<MessageKey | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setStatus("loading");
    setLoadError(null);
    Promise.all([platform.ai.getConfig(), platform.ai.getKeyStatus()]).then(
      ([nextConfig, nextKeyStatus]) => {
        if (!alive) return;
        setConfig(nextConfig);
        setDraft(nextConfig);
        setKeyStatus(nextKeyStatus);
        setStatus("ready");
      },
      (error: unknown) => {
        if (!alive) return;
        setLoadError(error);
        setStatus("error");
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, attempt]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const dirty = Boolean(draft && config && JSON.stringify(draft) !== JSON.stringify(config));

  const updateDraft = useCallback((next: AiConfig) => {
    setDraft(next);
    setConfigError(null);
    setTestResult(null);
  }, []);

  const setKeyInput = useCallback((value: string) => {
    setKeyInputState(value);
    setTestResult(null);
    setConfigError((current) => (current === configFieldErrorKey("apiKey") ? null : current));
  }, []);

  const persist = useCallback(
    async (
      next: AiConfig,
      requireKey: boolean,
    ): Promise<{ ok: true; transientKey?: string } | { ok: false; field: ConfigField }> => {
      const issue = configIssue(next);
      if (issue) {
        setConfigError(configFieldErrorKey(issue));
        return { ok: false, field: issue };
      }
      // Persist the (normalised) config even when unchanged so an explicit save always
      // materialises aiConfig and later runs/consent checks use exactly these values.
      await platform.ai.saveConfig(next);
      const saved = await platform.ai.getConfig();
      setConfig(saved);
      setDraft(saved);
      const trimmed = keyInput.trim();
      let rememberedNow = keyStatus.remembered;
      let transientKey: string | undefined;
      if (remember && trimmed) {
        await platform.ai.rememberKey(trimmed);
        const nextStatus = await platform.ai.getKeyStatus();
        rememberedNow = nextStatus.remembered;
        setKeyStatus(nextStatus);
        setKeyInputState("");
      } else if (trimmed) {
        transientKey = trimmed;
      }
      if (requireKey && !rememberedNow && !transientKey) {
        setConfigError(configFieldErrorKey("apiKey"));
        return { ok: false, field: "apiKey" };
      }
      setConfigError(null);
      return { ok: true, transientKey };
    },
    [keyInput, keyStatus.remembered, platform, remember],
  );

  const save = useCallback(async () => {
    if (!draft || saving) return;
    const willRemember = remember && keyInput.trim() !== "";
    setSaving(true);
    try {
      const result = await persist(draft, false);
      if (result.ok) {
        setTestResult(null);
        message.success(
          t(willRemember ? "browserAi.config.saveSuccessWithKey" : "browserAi.config.saveSuccess"),
        );
      }
    } catch (error) {
      setConfigError("browserAi.config.saveFailed");
      message.error(errorText(t, error));
    } finally {
      setSaving(false);
    }
  }, [draft, saving, persist, remember, keyInput, message, t]);

  const test = useCallback(async () => {
    if (!draft || testing) return;
    if (offline) {
      setTestResult({ ok: false, errorCode: "ai.offline" });
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      const ready = await persist(draft, true);
      if (!ready.ok) return;
      const result = await platform.ai.testConnection(ready.transientKey);
      setTestResult(result);
      if (result.ok) {
        message.success(t("browserAi.config.testSuccess", { ms: result.latencyMs ?? 0 }));
      }
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setTesting(false);
    }
  }, [draft, testing, offline, persist, platform, message, t]);

  const deleteKey = useCallback(async () => {
    try {
      await platform.ai.deleteRememberedKey();
      setKeyStatus(await platform.ai.getKeyStatus());
      setKeyInputState("");
      message.success(t("browserAi.config.keyDeleted"));
    } catch {
      message.error(t("browserAi.config.keyDeleteFailed"));
    }
  }, [platform, message, t]);

  const ensureReady = useCallback(async (): Promise<EnsureReadyResult> => {
    if (!draft) return { ok: false };
    try {
      const result = await persist(draft, true);
      if (!result.ok) return { ok: false, field: result.field };
      const saved = await platform.ai.getConfig();
      return { ok: true, config: saved, transientKey: result.transientKey };
    } catch (error) {
      setConfigError("browserAi.config.saveFailed");
      message.error(errorText(t, error));
      return { ok: false };
    }
  }, [draft, persist, platform, message, t]);

  return {
    status,
    loadError,
    config,
    draft,
    keyStatus,
    keyInput,
    remember,
    saving,
    testing,
    testResult,
    configError,
    dirty,
    updateDraft,
    setKeyInput,
    setRemember,
    save,
    test,
    deleteKey,
    ensureReady,
    reload,
  };
}
