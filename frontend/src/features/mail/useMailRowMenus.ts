// SPDX-License-Identifier: Apache-2.0
/**
 * Row context-menu dispatch for the mail list.
 *
 * Extracted from `MailPage` (which sits close to the 500-line budget): the menu is
 * pure "item + action -> write" dispatch, so it only needs the write actions, the
 * current detail and the list patch helpers — no page layout state.
 */
import { useCallback, useRef } from "react";
import type { ToastApi } from "../../hooks/useToast";
import { t } from "../../i18n";
import { markMailNotSpam, updateFlags, updateJobView } from "./api";
import type { MailRowMenuAction } from "./MailListItem";
import type { MailMessageListItem } from "./types";
import type { MailDetailState } from "./useMailDetail";
import type { MailListState } from "./useMailList";
import type { MailSelection } from "./MailList";
import type { MailPageActions } from "./useMailPageActions";

/** Manual job-view overrides carry a different name in the menu than in the API. */
const JOB_VIEW_ACTIONS = { job_reset: "reset", job_exclude: "exclude" } as const;

interface Params {
  actions: MailPageActions;
  detail: MailDetailState;
  list: MailListState;
  accountId: number | null;
  /** Ids the user marked unread by hand; suppresses the auto-read on open. */
  manualUnreadIds: { current: Set<number> };
  openReplyFor: (id: number, mode: "reply" | "reply_all" | "forward") => Promise<void>;
  toast: ToastApi;
  /** Invalidate the list (job-view writes change membership of the current view). */
  onRefresh: () => void;
  onLinkJob: (id: number) => void;
  /** 多选把手：`batch_select` 只用它的 onToggle 把被点的那封选上。 */
  selection?: MailSelection;
}

export function useMailRowMenus({
  actions,
  detail,
  list,
  accountId,
  manualUnreadIds,
  openReplyFor,
  toast,
  onRefresh,
  onLinkJob,
  selection,
}: Params): (item: MailMessageListItem, action: MailRowMenuAction) => Promise<void> {
  // 正在移回收件箱的行：菜单重复触发时直接忽略，避免同一封邮件重复写远端。
  const pendingNotSpamIds = useRef<Set<number>>(new Set());
  return useCallback(
    async (item: MailMessageListItem, action: MailRowMenuAction) => {
      switch (action) {
        case "reply":
        case "reply_all":
        case "forward":
          await openReplyFor(item.id, action);
          return;
        case "mark_read":
        case "mark_unread": {
          try {
            const flags = await updateFlags(item.id, { is_read: action === "mark_read" });
            if (action === "mark_unread") manualUnreadIds.current.add(item.id);
            list.patchItem(item.id, { is_read: flags.is_read });
            detail.setDetail((previous) =>
              previous && previous.id === item.id
                ? { ...previous, is_read: flags.is_read }
                : previous,
            );
          } catch (flagError) {
            toast.error(t("mail.error.readState", { message: (flagError as Error).message }));
          }
          return;
        }
        case "star":
        case "unstar":
          await actions.toggleStar(item);
          return;
        case "job_exclude":
        case "job_reset": {
          try {
            await updateJobView(item.id, { action: JOB_VIEW_ACTIONS[action] });
            toast.success(
              action === "job_reset" ? t("mail.context.resetToast") : t("mail.context.excluded"),
            );
            onRefresh();
          } catch (jobError) {
            toast.error(t("mail.error.jobView", { message: (jobError as Error).message }));
          }
          return;
        }
        case "not_spam": {
          if (pendingNotSpamIds.current.has(item.id)) return;
          pendingNotSpamIds.current.add(item.id);
          try {
            await markMailNotSpam(item.id);
            toast.success(t("mail.toast.notSpamDone"));
            await list.reloadCounts(accountId);
            onRefresh();
            // 当前打开的正是这封被移动的邮件时刷新详情（文件夹归属/「垃圾邮件」标识随之更新）。
            if (detail.detail?.id === item.id) void detail.reload();
          } catch (moveError) {
            toast.error(t("mail.toast.notSpamFailed", { message: (moveError as Error).message }));
          } finally {
            pendingNotSpamIds.current.delete(item.id);
          }
          return;
        }
        case "link_job":
          onLinkJob(item.id);
          return;
        case "batch_select":
          // 进入多选并把这封先选上：勾选列随之出现，批量栏拿到第一封。
          selection?.onToggle(item.id, true);
          return;
        default:
          return;
      }
    },
    [
      actions,
      detail,
      list,
      accountId,
      manualUnreadIds,
      openReplyFor,
      selection,
      toast,
      onRefresh,
      onLinkJob,
      pendingNotSpamIds,
    ],
  );
}
