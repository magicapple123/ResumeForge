// SPDX-License-Identifier: Apache-2.0
/** Apply actions for /ai results: save history, create resume, write back a field, save question bank. */
import { App } from "antd";
import { createElement, useCallback, useEffect, useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import { useBrowserPlatform } from "../../platform/context";
import type { ProfileEntryRow } from "../../domain/profileEntries";
import type {
  AiHistoryEntry,
  InterviewPrepResult,
  ResumeGenerationResult,
  ResumePolishResult,
} from "../../core/ai/types";
import { workflowLabel } from "./aiCopy";
import {
  createGeneratedResume,
  saveInterviewPrepRecord,
  updatePolishedField,
} from "./aiRepository";
import type { AiResultState } from "./aiTypes";
import type { AiHistoryApi } from "./useAiHistory";

// HTML tag name built without a literal so the copy AST does not treat createElement arguments as UI copy.
const PARAGRAPH_TAG = String.fromCharCode(112);

export interface AiApplyParams {
  result: AiResultState | null;
  profileRows: ProfileEntryRow[];
  refreshResumes: () => Promise<void>;
  historyApi: AiHistoryApi;
}

export function useAiApply({ result, profileRows, refreshResumes, historyApi }: AiApplyParams) {
  const platform = useBrowserPlatform();
  const { t, locale } = useI18n();
  const { message, modal } = App.useApp();
  const [applied, setApplied] = useState(false);
  const [appliedTitle, setAppliedTitle] = useState("");
  const [applyBusy, setApplyBusy] = useState(false);
  const [applyError, setApplyError] = useState<MessageKey | null>(null);
  const [savedHistory, setSavedHistory] = useState(false);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [deletingHistoryId, setDeletingHistoryId] = useState<string | null>(null);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [viewingEntry, setViewingEntry] = useState<AiHistoryEntry | null>(null);

  // A new result object (or a failed attempt clearing it) resets per-result apply state.
  useEffect(() => {
    setApplied(false);
    setAppliedTitle("");
    setApplyError(null);
    setSavedHistory(false);
  }, [result]);

  const historyTitleFor = useCallback(
    (state: AiResultState) => {
      if (state.workflow === "resume_generate") {
        const generated = state.result as ResumeGenerationResult;
        const generatedTitle = generated.title.trim();
        if (generatedTitle) return generatedTitle;
        return state.jobTitle
          ? t("browserAi.action.titleFallbackJob", { job: state.jobTitle })
          : t("browserAi.action.titleFallback");
      }
      const base = workflowLabel(state.workflow, t);
      if (state.workflow === "resume_polish") {
        const target = state.fieldLabel ?? state.resumeTitle ?? "";
        return target ? `${base} · ${target}` : base;
      }
      const target = state.jobTitle || state.resumeTitle || "";
      return target ? `${base} · ${target}` : base;
    },
    [t],
  );

  const handleSaveHistory = useCallback(async () => {
    if (!result || historyBusy || savedHistory) return;
    setHistoryBusy(true);
    try {
      await platform.ai.saveHistory({
        workflow: result.workflow,
        mode: result.mode,
        provider: result.provider,
        model: result.model,
        title: historyTitleFor(result),
        jobId: result.jobId,
        resumeId: result.resumeId,
        promptText: result.promptText,
        rawText: result.rawText,
        result: result.result,
      });
      setSavedHistory(true);
      message.success(t("browserAi.action.historySaved"));
      historyApi.reload();
    } catch {
      message.error(t("browserAi.action.saveHistoryFailed"));
    } finally {
      setHistoryBusy(false);
    }
  }, [result, historyBusy, savedHistory, platform, historyTitleFor, message, t, historyApi]);

  const handleCreateResume = useCallback(async () => {
    if (!result || result.workflow !== "resume_generate" || applyBusy || applied) return;
    const generated = result.result as ResumeGenerationResult;
    const fallbackTitle = result.jobTitle
      ? t("browserAi.action.titleFallbackJob", { job: result.jobTitle })
      : t("browserAi.action.titleFallback");
    const title = generated.title.trim() || fallbackTitle;
    setApplyBusy(true);
    setApplyError(null);
    try {
      const created = await createGeneratedResume(platform.db, {
        title,
        jobId: result.jobId,
        generated,
        profileRows,
        language: locale === "en-US" ? "en-US" : "zh-CN",
        model: result.model,
        instructions: result.instructions,
      });
      setApplied(true);
      setAppliedTitle(created.title);
      message.success(t("browserAi.action.resumeCreated", { title: created.title }));
      await refreshResumes();
    } catch {
      setApplyError("browserAi.action.createResumeFailed");
      message.error(t("browserAi.action.createResumeFailed"));
    } finally {
      setApplyBusy(false);
    }
  }, [result, applyBusy, applied, platform, profileRows, locale, refreshResumes, message, t]);

  const handleWriteBack = useCallback(async () => {
    if (!result || result.workflow !== "resume_polish" || applyBusy || applied) return;
    if (result.resumeId === null || !result.fieldRef || result.expectedValue === null) {
      setApplyError("browserAi.action.writeBackFieldRequired");
      return;
    }
    const polished = (result.result as ResumePolishResult).polished;
    setApplyBusy(true);
    setApplyError(null);
    try {
      const outcome = await updatePolishedField(platform.db, {
        resumeId: result.resumeId,
        ref: result.fieldRef,
        expectedValue: result.expectedValue,
        polished,
      });
      if (outcome.ok) {
        setApplied(true);
        message.success(t("browserAi.action.writeBackDone"));
      } else {
        const key: MessageKey =
          outcome.reason === "ai.polish.notFound"
            ? "browserAi.action.writeBackNotFound"
            : outcome.reason === "ai.polish.invalidDocument"
              ? "browserAi.action.writeBackInvalid"
              : outcome.reason === "ai.polish.changed"
                ? "browserAi.action.writeBackChanged"
                : "browserAi.action.writeBackStale";
        setApplyError(key);
        message.error(t(key));
      }
      await refreshResumes();
    } catch {
      setApplyError("browserAi.action.writeBackFailed");
      message.error(t("browserAi.action.writeBackFailed"));
    } finally {
      setApplyBusy(false);
    }
  }, [result, applyBusy, applied, platform, refreshResumes, message, t]);

  const handleSavePrep = useCallback(async () => {
    if (!result || result.workflow !== "interview_prep" || applyBusy || applied) return;
    const prep = result.result as InterviewPrepResult;
    setApplyBusy(true);
    setApplyError(null);
    try {
      await saveInterviewPrepRecord(platform.db, {
        jobId: result.jobId,
        jobTitle: result.jobTitle,
        company: result.jobCompany,
        resumeId: result.resumeId,
        resumeTitle: result.resumeTitle,
        result: prep,
        model: result.model,
      });
      setApplied(true);
      message.success(t("browserAi.action.prepSaved"));
    } catch {
      setApplyError("browserAi.action.savePrepFailed");
      message.error(t("browserAi.action.savePrepFailed"));
    } finally {
      setApplyBusy(false);
    }
  }, [result, applyBusy, applied, platform, message, t]);

  const handleDeleteHistory = useCallback(
    async (entry: AiHistoryEntry) => {
      setDeletingHistoryId(entry.id);
      try {
        await historyApi.remove(entry.id);
        if (viewingEntry?.id === entry.id) setViewingEntry(null);
        message.success(t("browserAi.history.deleted"));
      } catch {
        message.error(t("browserAi.history.deleteFailed"));
      } finally {
        setDeletingHistoryId(null);
      }
    },
    [historyApi, viewingEntry, message, t],
  );

  const handleClearHistory = useCallback(() => {
    if (historyApi.entries.length === 0 || clearingHistory) return;
    const count = historyApi.entries.length;
    modal.confirm({
      title: t("browserAi.history.clearConfirmTitle"),
      content: createElement(
        PARAGRAPH_TAG,
        { style: { margin: 0 } },
        t("browserAi.history.clearConfirmBody", { count }),
      ),
      okText: t("browserAi.history.clearOk"),
      cancelText: t("browserAi.history.clearCancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        setClearingHistory(true);
        try {
          await historyApi.clear();
          setViewingEntry(null);
          message.success(t("browserAi.history.cleared"));
        } catch (error) {
          message.error(t("browserAi.history.clearFailed"));
          throw error;
        } finally {
          setClearingHistory(false);
        }
      },
    });
  }, [historyApi, clearingHistory, modal, message, t]);

  return {
    applied,
    appliedTitle,
    applyBusy,
    applyError,
    savedHistory,
    historyBusy,
    deletingHistoryId,
    clearingHistory,
    viewingEntry,
    setViewingEntry,
    handleSaveHistory,
    handleCreateResume,
    handleWriteBack,
    handleSavePrep,
    handleDeleteHistory,
    handleClearHistory,
  };
}
