// SPDX-License-Identifier: Apache-2.0
/**
 * "Analyze this email" deep link for /assistant.
 *
 * URL contract (registered in utils/deepLinks.ts, source pages/AssistantPage.tsx):
 *   mail_message_id=<id>  attach the message as this turn's context (removable chip)
 *   autosend=1            submit the prefilled question once, automatically
 *
 * Behaviours that must not regress:
 * 1. autosend fires **once** (page-level attempt ref) and only when the mail is
 *    loaded (or failed) and both mail-reading switches are on; the autosend flag
 *    is stripped from the URL before sending so refresh/back cannot resend;
 * 2. without mail permission the hook never sends: it renders the guide card and
 *    keeps the prefilled question. The card's "enable and analyze" action flips
 *    only the missing switch(es) through the existing APIs and then retries the
 *    preserved question exactly once; an API failure is shown readably and
 *    nothing is sent;
 * 3. a failed mail read only shows a light warning - it never blocks the chat.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { positiveId } from "../assistantUtils";
import MailAnalysisNotice from "../components/MailAnalysisNotice";
import {
  MAIL_ASK_LIMIT,
  buildMailAnalysisBlock,
  mailContextChipLabel,
  mailPermissionGap,
  type MailAnalysisMessage,
  type MailAnalysisPermission,
  type MailAnalysisPermissionGap,
} from "../mailAnalysis";
import {
  enableAssistantMailDataScope,
  enableMailAssistantScope,
  fetchMailAnalysisMessage,
  fetchMailAnalysisPermission,
} from "../mailAnalysisApi";

type LoadState = "idle" | "loading" | "ready" | "error";

export interface AssistantMailAnalysis {
  /** Chip label for the composer context row; undefined = no mail attached. */
  chipLabel?: string;
  clearMailContext: () => void;
  /** Append the mail material block to an outgoing question (one round of context). */
  transformText: (text: string) => string;
  /** In-conversation warning / permission guide; null when nothing to show. */
  notice: ReactNode;
}

interface Options {
  content: string;
  setContent: (next: string) => void;
  send: (text: string, clearContent: () => void) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return t("assistantComposer.mailContext.enableFailedUnknown");
}

export function useAssistantMailAnalysis({
  content,
  setContent,
  send,
}: Options): AssistantMailAnalysis {
  useLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const messageId = positiveId(searchParams.get("mail_message_id"));
  const autoSend = searchParams.get("autosend") === "1";
  const ask = (searchParams.get("ask") ?? "").slice(0, MAIL_ASK_LIMIT);
  const [message, setMessage] = useState<MailAnalysisMessage | null>(null);
  const [messageState, setMessageState] = useState<LoadState>("idle");
  const [permission, setPermission] = useState<MailAnalysisPermission | null>(null);
  const [permissionState, setPermissionState] = useState<LoadState>("idle");
  const [removed, setRemoved] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [enableError, setEnableError] = useState("");
  const attemptedRef = useRef(false);
  const retryAttemptedRef = useRef(false);
  const enablingRef = useRef(false);

  // 1) Read the message (once per id). Failure is non-blocking.
  useEffect(() => {
    if (messageId === undefined) {
      setMessage(null);
      setMessageState("idle");
      return;
    }
    let cancelled = false;
    setMessageState("loading");
    void fetchMailAnalysisMessage(messageId)
      .then((row) => {
        if (cancelled) return;
        setMessage(row);
        setMessageState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setMessage(null);
        setMessageState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [messageId]);

  // 2) Read the two permission switches; refresh when the window gets focus so a
  //    user who enabled them elsewhere sees the guide card disappear.
  const loadPermission = useCallback(() => {
    setPermissionState("loading");
    void fetchMailAnalysisPermission()
      .then((value) => {
        setPermission(value);
        setPermissionState("ready");
      })
      .catch(() => setPermissionState("error"));
  }, []);

  useEffect(() => {
    if (messageId === undefined) return;
    loadPermission();
  }, [messageId, loadPermission]);

  useEffect(() => {
    if (messageId === undefined) return;
    const refresh = () => loadPermission();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [messageId, loadPermission]);

  const allowed =
    permissionState === "ready" &&
    permission?.dataScopeEnabled === true &&
    permission?.mailScopeEnabled === true;

  // 3) One-shot autosend. Strip the flag first: refresh/back must not resend.
  useEffect(() => {
    if (!autoSend || attemptedRef.current || removed) return;
    if (messageId === undefined || !ask.trim()) return;
    if (messageState === "idle" || messageState === "loading") return;
    if (permissionState === "idle" || permissionState === "loading") return;
    attemptedRef.current = true;
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete("autosend");
        return next;
      },
      { replace: true },
    );
    if (!allowed) return;
    const question = content.trim() ? content.trim() : ask.trim();
    const outgoing = message ? `${question}\n\n${buildMailAnalysisBlock(message)}` : question;
    send(outgoing, () => setContent(""));
    setRemoved(true);
  }, [
    autoSend,
    ask,
    allowed,
    content,
    messageId,
    messageState,
    message,
    permissionState,
    removed,
    send,
    setContent,
    setSearchParams,
  ]);

  const clearMailContext = useCallback(() => setRemoved(true), []);

  const transformText = useCallback(
    (text: string) => {
      if (removed || !message) return text;
      const trimmed = text.trim();
      return trimmed ? `${trimmed}\n\n${buildMailAnalysisBlock(message)}` : text;
    },
    [message, removed],
  );

  /** Send the preserved question once, with the mail material when still attached. */
  const sendPreservedQuestion = useCallback(() => {
    if (retryAttemptedRef.current) return;
    const question = content.trim() ? content.trim() : ask.trim();
    if (!question) return;
    retryAttemptedRef.current = true;
    const outgoing =
      removed || !message ? question : `${question}\n\n${buildMailAnalysisBlock(message)}`;
    send(outgoing, () => setContent(""));
    setRemoved(true);
  }, [ask, content, message, removed, send, setContent]);

  /**
   * "Enable and analyze": flip only the missing switch(es), then retry once.
   * Both APIs are the same ones the settings/mail pages use; a rejection is
   * surfaced verbatim in the card and nothing is sent.
   */
  const enableAndRetry = useCallback(() => {
    if (enablingRef.current) return;
    enablingRef.current = true;
    setEnabling(true);
    setEnableError("");
    void (async () => {
      try {
        const needData = permission ? !permission.dataScopeEnabled : true;
        const needMail = permission ? !permission.mailScopeEnabled : true;
        if (needData) await enableAssistantMailDataScope();
        if (needMail) await enableMailAssistantScope();
        setPermission({ dataScopeEnabled: true, mailScopeEnabled: true });
        setPermissionState("ready");
        setEnabling(false);
        enablingRef.current = false;
        sendPreservedQuestion();
      } catch (error) {
        setEnabling(false);
        enablingRef.current = false;
        setEnableError(
          t("assistantComposer.mailContext.enableFailed", { message: errorMessage(error) }),
        );
      }
    })();
  }, [permission, sendPreservedQuestion]);

  const gap: MailAnalysisPermissionGap =
    permissionState === "ready" ? mailPermissionGap(permission) : "error";
  const notice = useMemo(() => {
    if (messageId === undefined) return null;
    const showPermission =
      permissionState === "error" || (permissionState === "ready" && gap !== "none");
    const loadFailed = messageState === "error";
    if (!showPermission && !loadFailed) return null;
    return (
      <MailAnalysisNotice
        loadFailed={loadFailed}
        gap={showPermission ? gap : "none"}
        enabling={enabling}
        error={enableError}
        onEnable={enableAndRetry}
      />
    );
  }, [enableAndRetry, enableError, enabling, gap, messageId, messageState, permissionState]);

  return {
    chipLabel: message && !removed ? mailContextChipLabel(message) : undefined,
    clearMailContext,
    transformText,
    notice,
  };
}
