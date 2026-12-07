// SPDX-License-Identifier: Apache-2.0
/** Single mail detail + the write actions the reader/context panes trigger. */
import { useCallback, useState } from "react";
import { useApi } from "../../hooks/useApi";
import { confirmRecognition, getMessage, getReplyDraft, updateFlags, updateJobView } from "./api";
import type {
  MailFlags,
  MailJobViewIn,
  MailJobViewResult,
  MailMessageDetail,
  MailRecognitionConfirmIn,
  MailRecognitionConfirmOut,
  MailReplyDraft,
} from "./types";

export interface MailDetailState {
  detail: MailMessageDetail | undefined;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  setDetail: (
    updater: (prev: MailMessageDetail | undefined) => MailMessageDetail | undefined,
  ) => void;
  toggleStar: (target: boolean) => Promise<MailFlags | null>;
  setRead: (isRead: boolean) => Promise<MailFlags | null>;
  setJobView: (payload: MailJobViewIn) => Promise<MailJobViewResult>;
  confirm: (payload: MailRecognitionConfirmIn) => Promise<MailRecognitionConfirmOut>;
  loadReplyDraft: () => Promise<MailReplyDraft>;
  flagsPending: boolean;
}

export function useMailDetail(id: number | null): MailDetailState {
  const api = useApi(() => getMessage(id as number), [id], { enabled: id !== null });
  const [flagsPending, setFlagsPending] = useState(false);

  const setDetail = useCallback(
    (updater: (prev: MailMessageDetail | undefined) => MailMessageDetail | undefined) => {
      api.setData(updater);
    },
    [api],
  );

  const writeFlags = useCallback(
    async (flags: { is_read?: boolean; is_starred?: boolean }): Promise<MailFlags | null> => {
      if (id === null) return null;
      setFlagsPending(true);
      try {
        const result = await updateFlags(id, flags);
        api.setData((prev) =>
          prev ? { ...prev, is_read: result.is_read, is_starred: result.is_starred } : prev,
        );
        return result;
      } finally {
        setFlagsPending(false);
      }
    },
    [api, id],
  );

  const setJobView = useCallback(
    (payload: MailJobViewIn) => updateJobView(id as number, payload),
    [id],
  );

  const confirm = useCallback(
    (payload: MailRecognitionConfirmIn) => confirmRecognition(id as number, payload),
    [id],
  );

  const loadReplyDraft = useCallback(() => getReplyDraft(id as number), [id]);

  return {
    detail: api.data,
    loading: api.loading,
    error: api.error,
    reload: api.reload,
    setDetail,
    toggleStar: (target) => writeFlags({ is_starred: target }),
    setRead: (isRead) => writeFlags({ is_read: isRead }),
    setJobView,
    confirm,
    loadReplyDraft,
    flagsPending,
  };
}
