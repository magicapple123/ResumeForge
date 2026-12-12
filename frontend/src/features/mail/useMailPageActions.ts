// SPDX-License-Identifier: Apache-2.0
/**
 * Write actions of the mail page (flags, replies, job view, recognition, accounts).
 * Kept out of `MailPage` so the page file stays a layout/state coordinator.
 */
import { useCallback, useState } from "react";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import {
  confirmRecognition,
  deleteAccount,
  downloadAttachment as downloadAttachmentFile,
  getReplyDraft,
  updateFlags,
  updateJobView,
} from "./api";
import { buildReplySeed } from "./replyCompose";
import type { MailComposeSeed } from "./mailOverlay";
import type { MailDetailState } from "./useMailDetail";
import type { MailListState } from "./useMailList";
import type {
  MailAccount,
  MailAttachment,
  MailDraft,
  MailMessageDetail,
  MailMessageListItem,
  MailRecognitionConfirmIn,
  MailView,
} from "./types";

interface Params {
  accountId: number | "all";
  view: MailView;
  detail: MailDetailState;
  list: MailListState;
  accountsReload: () => Promise<void>;
  accountsReloadAiStatus: () => Promise<void>;
  onAccountChange: (id: number | "all") => void;
  onRefresh: () => void;
  onOpenCompose: (seed: MailComposeSeed) => void;
  onCloseOverlay: () => void;
}

export interface MailPageActions {
  starPendingId: number | null;
  replyPending: boolean;
  removingAccount: boolean;
  recognitionSubmitting: boolean;
  recognitionError: string;
  linkSubmitting: boolean;
  linkError: string;
  toggleStar: (item: MailMessageListItem) => Promise<void>;
  markUnread: () => Promise<void>;
  openReply: (mode: "reply" | "reply_all" | "forward") => Promise<void>;
  openCompose: () => void;
  openLocalDraft: (draft: MailDraft) => void;
  applyJobView: (action: "include" | "exclude" | "reset") => Promise<void>;
  submitRecognition: (payload: MailRecognitionConfirmIn) => Promise<void>;
  submitLink: (payload: { jobId: number | null; createJob: boolean }) => Promise<void>;
  removeAccount: (account: MailAccount) => Promise<void>;
  onBindSaved: (account: MailAccount) => void;
  onComposeSent: () => Promise<void>;
  downloadAttachment: (attachment: MailAttachment) => Promise<void>;
  resetRecognitionError: () => void;
  resetLinkError: () => void;
}

function detailOf(state: MailDetailState): MailMessageDetail | undefined {
  return state.detail;
}

export function useMailPageActions({
  accountId,
  view,
  detail,
  list,
  accountsReload,
  accountsReloadAiStatus,
  onAccountChange,
  onRefresh,
  onOpenCompose,
  onCloseOverlay,
}: Params): MailPageActions {
  const toast = useToast();
  const [starPendingId, setStarPendingId] = useState<number | null>(null);
  const [replyPending, setReplyPending] = useState(false);
  const [removingAccount, setRemovingAccount] = useState(false);
  const [recognitionSubmitting, setRecognitionSubmitting] = useState(false);
  const [recognitionError, setRecognitionError] = useState("");
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const [linkError, setLinkError] = useState("");

  const toggleStar = useCallback(
    async (item: MailMessageListItem) => {
      setStarPendingId(item.id);
      try {
        const flags = await updateFlags(item.id, { is_starred: !item.is_starred });
        list.patchItem(item.id, { is_starred: flags.is_starred });
        detail.setDetail((previous) =>
          previous && previous.id === item.id
            ? { ...previous, is_starred: flags.is_starred }
            : previous,
        );
      } catch (starError) {
        toast.error(t("mail.error.star", { message: (starError as Error).message }));
      } finally {
        setStarPendingId(null);
      }
    },
    [detail, list, toast],
  );

  const markUnread = useCallback(async () => {
    const current = detailOf(detail);
    if (!current) return;
    try {
      const flags = await detail.setRead(false);
      if (flags) list.patchItem(current.id, { is_read: flags.is_read });
      if (view === "unread") onRefresh();
    } catch (readError) {
      toast.error(t("mail.error.readState", { message: (readError as Error).message }));
    }
  }, [detail, list, view, onRefresh, toast]);

  const openReply = useCallback(
    async (mode: "reply" | "reply_all" | "forward") => {
      const current = detailOf(detail);
      if (!current) return;
      setReplyPending(true);
      try {
        const draft = await getReplyDraft(current.id);
        onOpenCompose(buildReplySeed(current, draft, mode));
      } catch (replyError) {
        toast.error(t("mail.error.loadReply", { message: (replyError as Error).message }));
      } finally {
        setReplyPending(false);
      }
    },
    [detail, onOpenCompose, toast],
  );

  const openCompose = useCallback(() => {
    onOpenCompose({
      kind: "compose",
      accountId: accountId === "all" ? null : accountId,
      to: [],
      cc: [],
      bcc: [],
      subject: "",
      body: "",
      inReplyToMessageId: null,
      threadId: null,
      replyDraft: null,
      draftId: null,
    });
  }, [accountId, onOpenCompose]);

  const openLocalDraft = useCallback(
    (draft: MailDraft) => {
      const payload = draft.payload as Record<string, unknown>;
      const toStrings = (value: unknown): string[] =>
        Array.isArray(value) ? value.map((item) => String(item)) : [];
      onOpenCompose({
        kind: draft.kind,
        accountId: draft.account_id,
        to: toStrings(payload.to),
        cc: toStrings(payload.cc),
        bcc: toStrings(payload.bcc),
        subject: String(payload.subject ?? ""),
        body: String(payload.body_text ?? ""),
        // Q-15：草稿里引用与正文分开存，重新打开时读回来（否则再发一次就丢原文）。
        quotedText: String(payload.quoted_text ?? ""),
        inReplyToMessageId: draft.in_reply_to_message_id,
        threadId: draft.thread_id,
        replyDraft: null,
        draftId: draft.id,
      });
    },
    [onOpenCompose],
  );

  const runJobView = useCallback(
    async (
      action: "include" | "exclude" | "reset",
      extra: { job_id?: number | null; create_job?: boolean },
    ) => {
      const current = detailOf(detail);
      if (!current) return;
      // Shorthand `action` keeps the protocol enum out of UI-copy analysis: the value is
      // a typed parameter, never a display string (see productCopyRules COPY_PROPERTIES).
      await updateJobView(current.id, { action, ...extra });
    },
    [detail],
  );

  const applyJobView = useCallback(
    async (action: "include" | "exclude" | "reset") => {
      const current = detailOf(detail);
      if (!current) return;
      try {
        await runJobView(action, {});
        toast.success(
          action === "include"
            ? t("mail.context.included")
            : action === "exclude"
              ? t("mail.context.excluded")
              : t("mail.context.resetToast"),
        );
        await detail.reload();
        onRefresh();
      } catch (jobError) {
        toast.error(t("mail.error.jobView", { message: (jobError as Error).message }));
      }
    },
    [detail, onRefresh, runJobView, toast],
  );

  const submitRecognition = useCallback(
    async (payload: MailRecognitionConfirmIn) => {
      const current = detailOf(detail);
      if (!current) return;
      setRecognitionSubmitting(true);
      setRecognitionError("");
      try {
        const result = await confirmRecognition(current.id, payload);
        toast.success(
          result.applied.length > 0
            ? t("mail.recognition.done", { count: result.applied.length })
            : t("mail.recognition.doneConfirmOnly"),
        );
        onCloseOverlay();
        await detail.reload();
        onRefresh();
      } catch (confirmError) {
        setRecognitionError(
          t("mail.recognition.failed", { message: (confirmError as Error).message }),
        );
      } finally {
        setRecognitionSubmitting(false);
      }
    },
    [detail, onCloseOverlay, onRefresh, toast],
  );

  const submitLink = useCallback(
    async (payload: { jobId: number | null; createJob: boolean }) => {
      const current = detailOf(detail);
      if (!current) return;
      setLinkSubmitting(true);
      setLinkError("");
      try {
        await runJobView("include", {
          job_id: payload.jobId,
          create_job: payload.createJob,
        });
        toast.success(t("mail.link.saved"));
        onCloseOverlay();
        await detail.reload();
        onRefresh();
      } catch (linkErrorValue) {
        setLinkError(t("mail.link.failed", { message: (linkErrorValue as Error).message }));
      } finally {
        setLinkSubmitting(false);
      }
    },
    [detail, onCloseOverlay, onRefresh, runJobView, toast],
  );

  const removeAccount = useCallback(
    async (account: MailAccount) => {
      setRemovingAccount(true);
      try {
        await deleteAccount(account.id);
        toast.success(t("mail.accounts.removed"));
        if (accountId === account.id) onAccountChange("all");
        await accountsReload();
        onRefresh();
      } catch (removeError) {
        toast.error(t("mail.accounts.removeFailed", { message: (removeError as Error).message }));
      } finally {
        setRemovingAccount(false);
      }
    },
    [accountId, onAccountChange, accountsReload, onRefresh, toast],
  );

  const onBindSaved = useCallback(
    (account: MailAccount) => {
      void accountsReload();
      void accountsReloadAiStatus();
      onRefresh();
      if (account.id) onAccountChange(account.id);
    },
    [accountsReload, accountsReloadAiStatus, onAccountChange, onRefresh],
  );

  const onComposeSent = useCallback(async () => {
    onCloseOverlay();
    onRefresh();
    await detail.reload();
    await accountsReload();
  }, [accountsReload, detail, onCloseOverlay, onRefresh]);

  const downloadAttachment = useCallback(
    async (attachment: MailAttachment) => {
      try {
        await downloadAttachmentFile(attachment.id);
      } catch (downloadError) {
        toast.error((downloadError as Error).message);
      }
    },
    [toast],
  );

  return {
    starPendingId,
    replyPending,
    removingAccount,
    recognitionSubmitting,
    recognitionError,
    linkSubmitting,
    linkError,
    toggleStar,
    markUnread,
    openReply,
    openCompose,
    openLocalDraft,
    applyJobView,
    submitRecognition,
    submitLink,
    removeAccount,
    onBindSaved,
    onComposeSent,
    downloadAttachment,
    resetRecognitionError: () => setRecognitionError(""),
    resetLinkError: () => setLinkError(""),
  };
}
