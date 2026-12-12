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
import { getAiPreferences, saveDraft, sendMail, updateDraft } from "./api";
import { MAX_ATTACHMENT_BYTES, attachmentKey, splitAddresses } from "./composeHelpers";
import { clearMailAiDraftInput, emptyRequirements, readMailAiDraftInput } from "./mailAiDraftStore";
import { useMailAiDraft } from "./useMailAiDraft";
import type { MailComposeSeed } from "./mailOverlay";
import { appendQuotedText } from "./replyCompose";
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
  /** Q-15：只读原文引用（回复时才有）；界面折叠展示，发送时才拼回正文。 */
  quotedText: string;
  attachments: MailComposeAttachment[];
  addPicks: (picks: MailAttachmentPick[]) => number;
  addUploaded: (upload: MailDeviceUpload) => void;
  removeAttachment: (key: string) => void;
  requirements: MailAiRequirementsIn;
  setRequirements: (value: MailAiRequirementsIn) => void;
  saveDefaults: boolean;
  setSaveDefaults: (value: boolean) => void;
  generating: boolean;
  /** Q-10：本入口的 AI 起草任务仍在服务端跑（弹窗是关掉又打开的）。 */
  taskRunning: boolean;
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
  // 切页回来要接上"还没发出去的那封"：收件人 / 主题 / 写信要求读 sessionStorage。
  // 只在首帧读一次（useState 惰性初值 = 渲染期恢复，不触发额外的 effect 同步）。
  const [restored] = useState(() => readMailAiDraftInput());
  const [pane, setPane] = useState<MailComposePane>("edit");
  const activeAccounts = accounts.filter((account) => account.status !== "disabled");
  const [accountId, setAccountIdState] = useState<number | null>(
    seed.accountId ?? activeAccounts[0]?.id ?? null,
  );
  // 种子（回复 / 转发 / 编辑草稿）永远优先：草稿只补空字段，不改用户从列表带来的内容。
  const [toInput, setToInput] = useState(seed.to.join(", ") || restored?.to || "");
  const [ccInput, setCcInput] = useState(seed.cc.join(", "));
  const [bccInput, setBccInput] = useState(seed.bcc.join(", "));
  const [showCc, setShowCc] = useState(seed.cc.length > 0 || seed.bcc.length > 0);
  const [subject, setSubject] = useState(seed.subject || restored?.subject || "");
  const [body, setBody] = useState(seed.body);
  const quotedText = seed.quotedText ?? "";
  const [attachments, setAttachments] = useState<MailComposeAttachment[]>([]);
  const [draftId, setDraftId] = useState<number | null>(seed.draftId);
  const [requirements, setRequirements] = useState<MailAiRequirementsIn>(
    restored?.requirements ?? emptyRequirements(),
  );
  const [saveDefaults, setSaveDefaults] = useState(false);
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
    // 恢复出来的"写信要求"优先于保存的默认偏好：那是用户上一次正在用的要求。
    setRequirements((current) =>
      current.instruction || current.tone || current.length || current.language
        ? current
        : {
            instruction: prefs.instruction,
            tone: prefs.tone,
            length: prefs.length,
            language: prefs.language,
          },
    );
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
      // Q-15：草稿里两者分开存——编辑区永远只有用户写的话，引用读回来还在，
      // 也不会因为"存一次草稿"就在正文里多出一份引用。
      quoted_text: quotedText,
      attachments: attachments.map((item) => item.pick),
    }),
    [toInput, ccInput, bccInput, subject, body, quotedText, attachments],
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

  // AI 起草（发起任务 / 结果回填 / 切页草稿）整体在 `useMailAiDraft` 里：
  // 那是"任务生命周期"，与这里的字段、附件、发送不是同一个变化原因。
  const ai = useMailAiDraft({
    seed,
    accountId,
    aiStatus,
    toInput,
    subject,
    body,
    requirements,
    saveDefaults,
    onSubject: setSubject,
    onBody: setBody,
    onOutboundPreview: setOutboundPreview,
    onContextUsed: setContextUsed,
    onError: setAiError,
  });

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
        // Q-15：引用在这里拼一次（只有这一处），收件人看到的正文与用户写的一致。
        body_text: appendQuotedText(body, quotedText),
        attachments: attachments.map((item) => item.pick),
        job_id: null,
        draft_id: draftId,
      });
      toast.success(t("mail.compose.sent"));
      if (result.warning) toast.warning(t("mail.compose.sentWarning", { message: result.warning }));
      // 发出去了：这封的输入草稿没有留着的必要（下次打开应该是干净的）。
      clearMailAiDraftInput();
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
    quotedText,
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
    quotedText,
    attachments,
    addPicks,
    addUploaded,
    removeAttachment,
    requirements,
    setRequirements,
    saveDefaults,
    setSaveDefaults,
    generating: ai.generating,
    taskRunning: ai.taskRunning,
    generate: ai.generate,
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
