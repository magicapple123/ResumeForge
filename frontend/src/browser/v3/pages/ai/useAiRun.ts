// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Run/apply state machine for the AI workspace: prompt copy, manual parse, consent, direct call, apply. */
import { useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import type {
  AiConfig,
  AiConsentState,
  AiMode,
  AiWorkflowId,
  AiWorkflowInput,
  AiWorkflowResult,
} from "../../../core/ai/types";
import { BrowserError, type BrowserErrorCode } from "../../../core/errors";
import type { ProfileEntryRow } from "../../../domain/profileEntries";
import type { AiResumeOption } from "../../../features/ai/aiRepository";
import { copyText } from "../../../features/ai/aiViewModel";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import { getTransientAiKey } from "../../shell/aiKey";
import { useV3 } from "../../ui/context";
import { applyAiResult, REASON_TEXT } from "./aiApply";
import { historyTitle } from "./aiLogic";

export interface AiRunContext {
  workflow: AiWorkflowId;
  input: AiWorkflowInput;
  ready: boolean;
  provider: string;
  model: string;
  promptText: string;
  jobId: number | null;
  jobTitle: string;
  jobCompany: string;
  resumeId: number | null;
  resumeTitle: string;
  instructions: string;
  polishKey: string | null;
  polishLabel: string;
  resumes: readonly AiResumeOption[];
  profileRows: readonly ProfileEntryRow[];
}

export interface AiResultState {
  workflow: AiWorkflowId;
  mode: AiMode;
  value: AiWorkflowResult;
  rawText: string;
  promptText: string;
  provider: string;
  model: string;
  jobId: number | null;
  jobTitle: string;
  jobCompany: string;
  resumeId: number | null;
  resumeTitle: string;
  instructions: string;
  polishKey: string | null;
  polishLabel: string;
}

interface ScopeView {
  state: AiConsentState;
  config: AiConfig;
}

/** All mutable run state; `reset()` is called whenever the target selection or mode changes. */
export function useAiRun(ctx: AiRunContext) {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, refresh, go } = useV3();
  const [api, setApiState] = useState<AiMode>("manual");
  const [result, setResult] = useState<AiResultState | null>(null);
  const [rawText, setRawTextState] = useState("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [scope, setScope] = useState<ScopeView | null>(null);
  const [agree, setAgree] = useState(false);
  const [sending, setSending] = useState(false);
  const [copying, setCopying] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [appliedNote, setAppliedNote] = useState("");
  const [showPrompt, setShowPrompt] = useState(false);
  const [showScopePrompt, setShowScopePrompt] = useState(false);
  const [historyToken, setHistoryToken] = useState(0);
  const runToken = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const reset = () => {
    runToken.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setResult(null);
    setRawTextState("");
    setParseError(null);
    setRunError(null);
    setScope(null);
    setAgree(false);
    setShowPrompt(false);
    setShowScopePrompt(false);
    setApplied(false);
    setAppliedNote("");
    setSending(false);
    setCopying(false);
  };

  /** Editing instructions widens the scope, so any earlier consent view must be re-confirmed. */
  const invalidateConsent = () => {
    setScope(null);
    setAgree(false);
    setShowScopePrompt(false);
  };

  const changeApi = (next: AiMode) => {
    if (next === api) return;
    if (next === "direct" && platform.pwa.isOffline()) {
      message.warning(V3.s_46d54be1);
      return;
    }
    reset();
    setApiState(next);
  };

  const snapshot = () => ({
    jobId: ctx.jobId,
    jobTitle: ctx.jobTitle,
    jobCompany: ctx.jobCompany,
    resumeId: ctx.resumeId,
    resumeTitle: ctx.resumeTitle,
    instructions: ctx.instructions,
    polishKey: ctx.polishKey,
    polishLabel: ctx.polishLabel,
  });

  const accept = async (next: AiResultState) => {
    setResult(next);
    setApplied(false);
    setAppliedNote("");
    setScope(null);
    setAgree(false);
    setShowScopePrompt(false);
    setParseError(null);
    setRunError(null);
    try {
      await platform.ai.saveHistory({
        workflow: next.workflow,
        mode: next.mode,
        provider: next.provider,
        model: next.model,
        title: historyTitle(
          next.workflow,
          next.value,
          next.jobTitle,
          next.resumeTitle,
          next.polishLabel,
        ),
        jobId: next.jobId,
        resumeId: next.resumeId,
        promptText: next.promptText,
        rawText: next.rawText,
        result: next.value,
      });
      message.success(V3.s_84173853);
    } catch {
      message.warning(V3.s_c9029f86);
    }
    setHistoryToken((n) => n + 1);
  };

  const copyPrompt = async () => {
    if (!ctx.ready || copying) return;
    setCopying(true);
    try {
      const bundle = await platform.ai.preparePrompt(ctx.workflow, ctx.input);
      if (await copyText(bundle.promptText)) {
        message.success(V3.s_abc7750e);
      } else {
        setShowPrompt(true);
        message.info(V3.s_c1bc2eff);
      }
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setCopying(false);
    }
  };

  const previewManual = async () => {
    if (!ctx.ready || rawText.trim() === "") return;
    setParseError(null);
    const parsed = platform.ai.parseResult(ctx.workflow, rawText);
    if (!parsed.ok) {
      setParseError(
        errorText(
          t,
          new BrowserError(parsed.errorCode as BrowserErrorCode, { detail: parsed.detail }),
        ),
      );
      return;
    }
    await accept({
      workflow: ctx.workflow,
      mode: "manual",
      value: parsed.value,
      rawText,
      promptText: ctx.promptText,
      provider: ctx.provider,
      model: ctx.model,
      ...snapshot(),
    });
  };

  const switchToManual = () => {
    reset();
    setApiState("manual");
    message.warning(V3.s_3b834691);
  };

  const openScope = async () => {
    if (!ctx.ready || ctx.jobId === null) return;
    if (platform.pwa.isOffline()) {
      switchToManual();
      return;
    }
    setRunError(null);
    try {
      const [state, config] = await Promise.all([
        platform.ai.getConsentState(ctx.workflow, ctx.input),
        platform.ai.getConfig(),
      ]);
      setScope({ state, config });
      setAgree(!state.required);
      setShowScopePrompt(false);
    } catch (error) {
      message.error(errorText(t, error));
    }
  };

  const sendDirect = async () => {
    if (!scope || !agree || sending || !ctx.ready) return;
    if (platform.pwa.isOffline()) {
      switchToManual();
      return;
    }
    const token = ++runToken.current;
    const controller = new AbortController();
    abortRef.current = controller;
    setSending(true);
    setRunError(null);
    try {
      await platform.ai.grantConsent(ctx.workflow, ctx.input);
      const outcome = await platform.ai.runDirect({
        workflow: ctx.workflow,
        input: ctx.input,
        transientKey: getTransientAiKey() || undefined,
        signal: controller.signal,
      });
      if (token !== runToken.current) return;
      if (outcome.ok) {
        await accept({
          workflow: ctx.workflow,
          mode: "direct",
          value: outcome.result,
          rawText: outcome.rawText,
          promptText: ctx.promptText,
          provider: scope.config.provider,
          model: outcome.model || scope.config.model,
          ...snapshot(),
        });
      } else {
        const failure = new BrowserError(outcome.errorCode as BrowserErrorCode, {
          params: outcome.params,
          detail: outcome.detail,
        });
        setRunError(errorText(t, failure));
        if (outcome.errorCode === "ai.offline") switchToManual();
      }
    } catch (error) {
      if (token === runToken.current) setRunError(errorText(t, error));
    } finally {
      if (token === runToken.current) setSending(false);
    }
  };

  const apply = async () => {
    const current = result;
    if (!current || applying || applied) return;
    setApplying(true);
    try {
      const outcome = await applyAiResult(
        {
          db: platform.db,
          resumes: ctx.resumes,
          profileRows: ctx.profileRows,
          language: locale === "en-US" ? "en-US" : "zh-CN",
        },
        current,
      );
      if (!outcome.ok) {
        message.warning(REASON_TEXT[outcome.code] ?? V3.s_d43728d6);
        return;
      }
      if (outcome.kind === "note") {
        setApplied(true);
        setAppliedNote(V3.t_0e311598(outcome.jobTitle));
        message.success(V3.s_9facef64);
        refresh();
        return;
      }
      if (outcome.kind === "prep") {
        setApplied(true);
        setAppliedNote(V3.s_f8ab75f5);
        message.success(V3.s_f8ab75f5);
        refresh();
        go("/interview");
        return;
      }
      message.success(V3.s_ff14a210);
      refresh();
      go(`/resumes/edit?resume_id=${outcome.resumeId}`);
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setApplying(false);
    }
  };

  return {
    api,
    changeApi,
    result,
    setResultValue: (value: AiWorkflowResult) =>
      setResult((prev) => (prev ? { ...prev, value } : prev)),
    collapse: () => {
      setResult(null);
      setApplied(false);
      setAppliedNote("");
    },
    rawText,
    setRawText: (value: string) => {
      setRawTextState(value);
      setParseError(null);
    },
    parseError,
    runError,
    scope,
    agree,
    setAgree,
    sending,
    copying,
    applying,
    applied,
    appliedNote,
    showPrompt,
    togglePrompt: () => setShowPrompt((value) => !value),
    showScopePrompt,
    toggleScopePrompt: () => setShowScopePrompt((value) => !value),
    historyToken,
    copyPrompt,
    previewManual,
    openScope,
    sendDirect,
    cancelSend: () => abortRef.current?.abort(),
    apply,
    reset,
    invalidateConsent,
  };
}

export type AiRun = ReturnType<typeof useAiRun>;
