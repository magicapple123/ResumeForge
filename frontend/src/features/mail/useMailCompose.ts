// SPDX-License-Identifier: Apache-2.0
/**
 * Compose state machine: reply / reply-all / forward / compose share one local draft,
 * one attachment list and one AI draft request. Nothing here sends automatically;
 * a failed send keeps every field so the user can retry without retyping.
 */
import { useCallback, useState } from "react";
import { useApi } from "../../hooks/useApi";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { generateAiDraft, getAiPreferences, saveDraft, sendMail, updateDraft } from "./api";
import type { MailComposeSeed } from "./mailOverlay";
import type {
  MailAccount,
  MailAiPreferences,
  MailAiRequirementsIn,
  MailAiStatus,
  MailAttachmentPick,
  MailComposeAttachment,
  MailDraft,
  MailDraftKind,
  MailDeviceUpload,
} from "./types";

export type MailComposePane = "edit" | "attachments" | "sendConfirm" | "outbound";

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

function splitAddresses(value: string): string[] {
  const seen: string[] = [];
  for (const part of value.split(/[,;\n]/)) {
    const address = part.trim().toLowerCase();
    if (address && !seen.includes(address)) seen.push(address);
  }
  return seen;
}

function attachmentKey(pick: MailAttachmentPick): string {
  if (pick.source === "internal_resume")
    return `internal:${pick.resume_id ?? 0}:${pick.export_format ?? "pdf"}`;
  if (pick.source === "external_resume") return `external:${pick.external_resume_id ?? 0}`;
  return `device:${pick.user_file_id ?? pick.filename ?? ""}`;
}

interface Params {
  seed: MailComposeSeed;
  accounts: MailAccount[];
  aiStatus: MailAiStatus | undefined;
  onClose: () => void;
  onSent: (threadId: number | null) => void;
  onDraftChanged: () => void;
}

export interface MailComposeState {
  pane: MailComposePane;
  setPane: (pane: MailComposePane) => void;
  accountId: number | null;
  setAccountId: (id: number) => void;
  toInput: string;
  setToInput: (value: string) => void;
  ccInput: string;
  setCcInput: (value: string) => void;
  bccInput: string;
  setBccInput: (value: string) => void;
  showCc: boolean;
  setShowCc: (value: boolean) => void;
  subject: string;
  setSubject: (value: string) => void;
  body: string;
  setBody: (value: string) => void;
  attachments: MailComposeAttachment[];
  addPicks: (picks: MailAttachmentPick[]) => number;
  addUploaded: (upload: MailDeviceUpload) => void;
  removeAttachment: (key: string) => void;
  requirements: MailAiRequirementsIn;
  setRequirements: (value: MailAiRequirementsIn) => void;
  saveDefaults: boolean;
  setSaveDefaults: (value: boolean) => void;
  generating: boolean;
  generate: () => void;
  outboundPreview: Record<string, unknown> | null;
  contextUsed: string[];
  aiError: string;
  sending: boolean;
  savingDraft: boolean;
  error: string;
  clearError: () => void;
  saveDraftNow: () => void;
  submitSend: () => void;
  requestSend: () => void;
  cancel: () => void;
}

export function useMailCompose({
  seed,
  accounts,
  aiStatus,
  onClose,
  onSent,
  onDraftChanged,
}: Params): MailComposeState {
  const toast = useToast();
  const prefsApi = useApi(() => getAiPreferences(), []);
  const [pane, setPane] = useState<MailComposePane>("edit");
  const activeAccounts = accounts.filter((account) => account.status !== "disabled");
  const [accountId, setAccountIdState] = useState<number | null>(
    seed.accountId ?? activeAccounts[0]?.id ?? null,
  );
  const [toInput, setToInput] = useState(seed.to.join(", "));
  const [ccInput, setCcInput] = useState(seed.cc.join(", "));
  const [bccInput, setBccInput] = useState(seed.bcc.join(", "));
  const [showCc, setShowCc] = useState(seed.cc.length > 0 || seed.bcc.length > 0);
  const [subject, setSubject] = useState(seed.subject);
  const [body, setBody] = useState(seed.body);
  const [attachments, setAttachments] = useState<MailComposeAttachment[]>([]);
  const [draftId, setDraftId] = useState<number | null>(seed.draftId);
  const [requirements, setRequirements] = useState<MailAiRequirementsIn>({
    instruction: "",
    tone: "",
    length: "",
    language: "",
  });
  const [saveDefaults, setSaveDefaults] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState("");
  const [aiError, setAiError] = useState("");
  const [outboundPreview, setOutboundPreview] = useState<Record<string, unknown> | null>(null);
  const [contextUsed, setContextUsed] = useState<string[]>([]);
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  // Render-time guarded initialisation: copy saved AI defaults into this draft once,
  // then never overwrite what the user typed.
  if (!prefsLoaded && prefsApi.data) {
    const prefs: MailAiPreferences = prefsApi.data;
    setRequirements({
      instruction: prefs.instruction,
      tone: prefs.tone,
      length: prefs.length,
      language: prefs.language,
    });
    setPrefsLoaded(true);
  }

  const setAccountId = useCallback((id: number) => setAccountIdState(id), []);

  const addPicks = useCallback((picks: MailAttachmentPick[]): number => {
    let added = 0;
    setAttachments((previous) => {
      const next = [...previous];
      for (const pick of picks) {
        const key = attachmentKey(pick);
        if (next.some((item) => item.key === key)) continue;
        next.push({
          key,
          pick,
          filename: pick.filename ?? "",
          source: pick.source,
          size_bytes: 0,
          uploading: false,
          progress: 100,
          error: "",
        });
        added += 1;
      }
      return next;
    });
    return added;
  }, []);

  const addUploaded = useCallback((upload: MailDeviceUpload) => {
    const key = attachmentKey(upload.pick);
    setAttachments((previous) =>
      previous.some((item) => item.key === key)
        ? previous
        : [
            ...previous,
            {
              key,
              pick: upload.pick,
              filename: upload.filename,
              source: "device",
              size_bytes: upload.size_bytes,
              uploading: false,
              progress: 100,
              error: "",
            },
          ],
    );
  }, []);

  const removeAttachment = useCallback((key: string) => {
    setAttachments((previous) => previous.filter((item) => item.key !== key));
  }, []);

  const draftPayload = useCallback(
    (): Record<string, unknown> => ({
      to: splitAddresses(toInput),
      cc: splitAddresses(ccInput),
      bcc: splitAddresses(bccInput),
      subject,
      body_text: body,
      attachments: attachments.map((item) => item.pick),
    }),
    [toInput, ccInput, bccInput, subject, body, attachments],
  );

  const persistDraft = useCallback(async (): Promise<boolean> => {
    try {
      const payload = {
        account_id: accountId,
        kind: seed.kind as MailDraftKind,
        thread_id: seed.threadId,
        in_reply_to_message_id: seed.inReplyToMessageId,
        payload: draftPayload(),
        ai_context: { requirements, context_used: contextUsed },
      };
      const saved: MailDraft =
        draftId === null ? await saveDraft(payload) : await updateDraft(draftId, payload);
      setDraftId(saved.id);
      onDraftChanged();
      return true;
    } catch {
      return false;
    }
  }, [
    accountId,
    seed.kind,
    seed.threadId,
    seed.inReplyToMessageId,
    draftPayload,
    requirements,
    contextUsed,
    draftId,
    onDraftChanged,
  ]);

  const saveDraftNow = useCallback(async () => {
    setSavingDraft(true);
    const ok = await persistDraft();
    setSavingDraft(false);
    if (ok) toast.success(t("mail.compose.draftSaved"));
    else toast.error(t("mail.compose.draftSaveFailed", { message: "" }));
  }, [persistDraft, toast]);

  const cancel = useCallback(async () => {
    if (sending) return;
    const hasContent = Boolean(
      toInput.trim() || subject.trim() || body.trim() || attachments.length > 0,
    );
    if (!hasContent) {
      onClose();
      return;
    }
    const ok = await persistDraft();
    if (!ok) {
      toast.error(t("mail.compose.draftSaveFailed", { message: "" }));
      return;
    }
    toast.success(t("mail.compose.draftSaved"));
    onClose();
  }, [sending, toInput, subject, body, attachments.length, persistDraft, toast, onClose]);

  const generate = useCallback(async () => {
    if (!aiStatus?.configured) return;
    if (!subject.trim() && !body.trim() && seed.inReplyToMessageId === null) {
      setAiError(t("mail.compose.aiNeedContext"));
      return;
    }
    setAiError("");
    setGenerating(true);
    try {
      const result = await generateAiDraft({
        mode: seed.kind as MailDraftKind,
        message_id: seed.inReplyToMessageId,
        thread_id: seed.threadId,
        account_id: accountId,
        to: splitAddresses(toInput),
        subject,
        body_text: body,
        requirements,
        save_defaults: saveDefaults,
      });
      if (result.degraded) {
        setAiError(t("mail.compose.aiFailed", { reason: result.error }));
        return;
      }
      if (result.subject) setSubject(result.subject);
      if (result.body_text) setBody(result.body_text);
      setOutboundPreview(result.outbound_preview);
      setContextUsed(result.context_used);
      toast.success(t("mail.compose.aiDone"));
    } catch (draftError) {
      setAiError(t("mail.compose.aiFailed", { reason: (draftError as Error).message }));
    } finally {
      setGenerating(false);
    }
  }, [
    aiStatus,
    subject,
    body,
    seed.kind,
    seed.inReplyToMessageId,
    seed.threadId,
    accountId,
    toInput,
    requirements,
    saveDefaults,
    toast,
  ]);

  const requestSend = useCallback(() => {
    setError("");
    if (accountId === null) {
      setError(t("mail.compose.needAccount"));
      return;
    }
    if (splitAddresses(toInput).length === 0) {
      setError(t("mail.compose.noRecipient"));
      return;
    }
    setPane("sendConfirm");
  }, [accountId, toInput]);

  const submitSend = useCallback(async () => {
    if (accountId === null) {
      setError(t("mail.compose.needAccount"));
      setPane("edit");
      return;
    }
    setSending(true);
    setError("");
    try {
      const result = await sendMail({
        account_id: accountId,
        kind: seed.kind as MailDraftKind,
        in_reply_to_message_id: seed.inReplyToMessageId,
        thread_id: seed.threadId,
        to: splitAddresses(toInput),
        cc: splitAddresses(ccInput),
        bcc: splitAddresses(bccInput),
        subject,
        body_text: body,
        attachments: attachments.map((item) => item.pick),
        job_id: null,
        draft_id: draftId,
      });
      toast.success(t("mail.compose.sent"));
      if (result.warning) toast.warning(t("mail.compose.sentWarning", { message: result.warning }));
      onSent(result.thread_id);
      onClose();
    } catch (sendError) {
      setError(
        `${t("mail.compose.sendFailed", { message: (sendError as Error).message })} ${t("mail.compose.sendFailedKeep")}`,
      );
      setPane("edit");
    } finally {
      setSending(false);
    }
  }, [
    accountId,
    seed.kind,
    seed.inReplyToMessageId,
    seed.threadId,
    toInput,
    ccInput,
    bccInput,
    subject,
    body,
    attachments,
    draftId,
    toast,
    onSent,
    onClose,
  ]);

  return {
    pane,
    setPane,
    accountId,
    setAccountId,
    toInput,
    setToInput,
    ccInput,
    setCcInput,
    bccInput,
    setBccInput,
    showCc,
    setShowCc,
    subject,
    setSubject,
    body,
    setBody,
    attachments,
    addPicks,
    addUploaded,
    removeAttachment,
    requirements,
    setRequirements,
    saveDefaults,
    setSaveDefaults,
    generating,
    generate,
    outboundPreview,
    contextUsed,
    aiError,
    sending,
    savingDraft,
    error,
    clearError: () => setError(""),
    saveDraftNow,
    submitSend,
    requestSend,
    cancel,
  };
}

export { MAX_ATTACHMENT_BYTES, splitAddresses };
