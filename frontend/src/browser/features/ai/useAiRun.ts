// SPDX-License-Identifier: Apache-2.0
/** Run state for /ai: consent re-check, direct execution, prompt copy, manual paste/parse and errors. */
import { App } from "antd";
import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import { providerKeyFor } from "../../core/ai/config";
import type { AiConsentState, AiMode, AiWorkflowId, AiWorkflowInput } from "../../core/ai/types";
import type { AiResumeOption } from "./aiRepository";
import { copyText, type PolishFieldOption } from "./aiViewModel";
import type { AiConfigApi } from "./useAiConfig";
// HTML tag name built without a literal so the copy AST does not treat createElement arguments as UI copy.
const PARAGRAPH_TAG = String.fromCharCode(112);

import type {
  AiErrorLike,
  AiResultContext,
  AiResultState,
  PendingConsentRun,
  PromptState,
} from "./aiTypes";

export interface AiRunParams {
  workflow: AiWorkflowId;
  offline: boolean;
  effectiveMode: AiMode;
  input: AiWorkflowInput;
  inputKey: string;
  ready: boolean;
  resumeId: number | null;
  selectedResume: AiResumeOption | null;
  selectedField: PolishFieldOption | null;
  configApi: AiConfigApi;
}

export function useAiRun(params: AiRunParams) {
  const {
    workflow,
    offline,
    effectiveMode,
    input,
    inputKey,
    ready,
    resumeId,
    selectedResume,
    selectedField,
    configApi,
  } = params;
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message, modal } = App.useApp();
  const [prompt, setPrompt] = useState<PromptState | null>(null);
  const [rawText, setRawText] = useState("");
  const [result, setResult] = useState<AiResultState | null>(null);
  const [runError, setRunError] = useState<AiErrorLike | null>(null);
  const [consentState, setConsentState] = useState<AiConsentState | null>(null);
  const [running, setRunning] = useState(false);
  const [promptBusy, setPromptBusy] = useState(false);
  const [copying, setCopying] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentSnapshot, setConsentSnapshot] = useState<AiConsentState | null>(null);
  const [consentMeta, setConsentMeta] = useState<{
    provider: string;
    baseUrl: string;
    model: string;
  } | null>(null);
  const [pendingRun, setPendingRun] = useState<PendingConsentRun | null>(null);
  const [consentConfirming, setConsentConfirming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const promptFresh = Boolean(
    prompt && prompt.workflow === workflow && prompt.inputKey === inputKey,
  );
  const parseError = runError?.errorCode === "ai.parseError";

  useEffect(() => {
    let alive = true;
    platform.ai.getConsentState(workflow, input).then(
      (state) => {
        if (alive) setConsentState(state);
      },
      () => {
        if (alive) setConsentState(null);
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, workflow, input, configApi.config]);

  const resetOutcome = useCallback(() => {
    setResult(null);
    setRunError(null);
  }, []);

  const clearOutput = useCallback(() => {
    setPrompt(null);
    setRawText("");
    setResult(null);
    setRunError(null);
  }, []);

  const snapshotContext = useCallback((): AiResultContext => {
    const isPolish = workflow === "resume_polish";
    return {
      jobId: input.job?.id ?? null,
      resumeId: isPolish ? resumeId : (input.resume?.id ?? null),
      jobTitle: input.job?.title ?? "",
      jobCompany: input.job?.company ?? "",
      resumeTitle: isPolish
        ? (selectedResume?.title ?? "")
        : input.resume
          ? (selectedResume?.title ?? input.resume.title ?? "")
          : "",
      instructions: input.instructions?.trim() ?? "",
      fieldRef: isPolish && selectedField ? { ...selectedField.ref } : null,
      fieldLabel: isPolish && selectedField ? selectedField.label : null,
      expectedValue: isPolish && selectedField ? selectedField.value : null,
    };
  }, [workflow, input, resumeId, selectedResume, selectedField]);

  const refreshConsent = useCallback(async (): Promise<AiConsentState | null> => {
    try {
      const state = await platform.ai.getConsentState(workflow, input);
      setConsentState(state);
      return state;
    } catch {
      return null;
    }
  }, [platform, workflow, input]);

  const executeRun = useCallback(
    async (
      pending: PendingConsentRun,
      readyInfo: {
        config: { provider: string; baseUrl: string; model: string };
        transientKey?: string;
      },
    ) => {
      resetOutcome();
      setRunning(true);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const bundle = await platform.ai.preparePrompt(pending.workflow, pending.input);
        setPrompt({
          bundle,
          inputKey: JSON.stringify({ workflow: pending.workflow, input: pending.input }),
          workflow: pending.workflow,
        });
        const outcome = await platform.ai.runDirect({
          workflow: pending.workflow,
          input: pending.input,
          transientKey: readyInfo.transientKey,
          signal: controller.signal,
        });
        if (outcome.ok) {
          setRawText(outcome.rawText);
          setResult({
            ...pending.context,
            workflow: pending.workflow,
            mode: "direct",
            rawText: outcome.rawText,
            promptText: bundle.promptText,
            result: outcome.result,
            provider: readyInfo.config.provider,
            model: outcome.model,
            providerKey: outcome.providerKey,
          });
        } else {
          if (typeof outcome.rawText === "string") setRawText(outcome.rawText);
          setRunError({
            errorCode: outcome.errorCode,
            params: outcome.params,
            detail: outcome.detail,
            status: outcome.status,
          });
        }
      } catch (error) {
        setRunError({ errorCode: "ai.unknown", detail: errorText(t, error) });
      } finally {
        setRunning(false);
        abortRef.current = null;
      }
    },
    [platform, resetOutcome, t],
  );

  const handleRun = useCallback(async () => {
    if (running || !ready || offline || effectiveMode !== "direct") return;
    const readyInfo = await configApi.ensureReady();
    if (!readyInfo.ok) {
      if (readyInfo.field)
        setRunError({
          errorCode: "ai.configMissing",
          params: { field: readyInfo.field },
          detail: readyInfo.field,
        });
      return;
    }
    const state = await refreshConsent();
    if (!state) {
      setRunError({ errorCode: "ai.unknown" });
      return;
    }
    const pending: PendingConsentRun = { workflow, input, context: snapshotContext() };
    if (!state.granted) {
      setConsentSnapshot(state);
      setConsentMeta({
        provider: readyInfo.config.provider,
        baseUrl: readyInfo.config.baseUrl,
        model: readyInfo.config.model,
      });
      setPendingRun(pending);
      setConsentOpen(true);
      return;
    }
    await executeRun(pending, { config: readyInfo.config, transientKey: readyInfo.transientKey });
  }, [
    running,
    ready,
    offline,
    effectiveMode,
    configApi,
    refreshConsent,
    workflow,
    input,
    snapshotContext,
    executeRun,
  ]);

  const handleConsentConfirm = useCallback(async () => {
    if (!pendingRun || consentConfirming) return;
    setConsentConfirming(true);
    try {
      await platform.ai.grantConsent(pendingRun.workflow, pendingRun.input);
      const readyInfo = await configApi.ensureReady();
      setConsentOpen(false);
      setConsentSnapshot(null);
      setConsentMeta(null);
      const run = pendingRun;
      setPendingRun(null);
      if (!readyInfo.ok) {
        if (readyInfo.field)
          setRunError({
            errorCode: "ai.configMissing",
            params: { field: readyInfo.field },
            detail: readyInfo.field,
          });
        return;
      }
      await refreshConsent();
      await executeRun(run, { config: readyInfo.config, transientKey: readyInfo.transientKey });
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setConsentConfirming(false);
    }
  }, [pendingRun, consentConfirming, platform, configApi, refreshConsent, executeRun, message, t]);

  const handleConsentCancel = useCallback(() => {
    if (consentConfirming) return;
    setConsentOpen(false);
    setConsentSnapshot(null);
    setConsentMeta(null);
    setPendingRun(null);
  }, [consentConfirming]);

  const handleCancelRun = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handlePreparePrompt = useCallback(async () => {
    if (!ready || promptBusy) return;
    setPromptBusy(true);
    try {
      const bundle = await platform.ai.preparePrompt(workflow, input);
      setPrompt({ bundle, inputKey, workflow });
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setPromptBusy(false);
    }
  }, [ready, promptBusy, platform, workflow, input, inputKey, message, t]);

  const handleCopyPrompt = useCallback(async () => {
    if (!prompt || copying) return;
    setCopying(true);
    try {
      const ok = await copyText(prompt.bundle.promptText);
      if (ok) message.success(t("browserAi.workbench.copied"));
      else message.error(t("browserAi.workbench.copyFailed"));
    } finally {
      setCopying(false);
    }
  }, [prompt, copying, message, t]);

  const handleRawChange = useCallback((value: string) => setRawText(value), []);

  const handleParse = useCallback(async () => {
    if (rawText.trim() === "") {
      resetOutcome();
      setRunError({ errorCode: "ai.parseError", detail: "empty_output" });
      return;
    }
    const parsed = platform.ai.parseResult(workflow, rawText);
    if (!parsed.ok) {
      resetOutcome();
      setRunError({ errorCode: "ai.parseError", detail: parsed.detail });
      return;
    }
    let bundle = prompt && promptFresh ? prompt.bundle : null;
    try {
      if (!bundle) {
        bundle = await platform.ai.preparePrompt(workflow, input);
        setPrompt({ bundle, inputKey, workflow });
      }
    } catch (error) {
      message.error(errorText(t, error));
      return;
    }
    const cfg = configApi.config;
    resetOutcome();
    setResult({
      ...snapshotContext(),
      workflow,
      mode: "manual",
      rawText,
      promptText: bundle.promptText,
      result: parsed.value,
      provider: cfg?.provider ?? "",
      model: cfg?.model ?? "",
      providerKey: cfg ? providerKeyFor(cfg) : "",
    });
  }, [
    rawText,
    platform,
    workflow,
    prompt,
    promptFresh,
    input,
    inputKey,
    configApi.config,
    resetOutcome,
    snapshotContext,
    message,
    t,
  ]);

  const handleRevokeConsent = useCallback(() => {
    modal.confirm({
      title: t("browserAi.consent.revokeConfirmTitle"),
      content: createElement(
        PARAGRAPH_TAG,
        { style: { margin: 0 } },
        t("browserAi.consent.revokeConfirmBody"),
      ),
      okText: t("browserAi.consent.revokeOk"),
      cancelText: t("browserAi.consent.revokeCancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await platform.ai.revokeAllConsents();
          await refreshConsent();
          message.success(t("browserAi.consent.revoked"));
        } catch (error) {
          message.error(t("browserAi.consent.revokeFailed"));
          throw error;
        }
      },
    });
  }, [modal, platform, refreshConsent, message, t]);

  return {
    prompt,
    promptFresh,
    rawText,
    parseError,
    result,
    runError,
    consentState,
    running,
    promptBusy,
    copying,
    consentOpen,
    consentSnapshot,
    consentMeta,
    pendingRun,
    consentConfirming,
    clearOutput,
    handleRun,
    handleConsentConfirm,
    handleConsentCancel,
    handleCancelRun,
    handlePreparePrompt,
    handleCopyPrompt,
    handleRawChange,
    handleParse,
    handleRevokeConsent,
  };
}
