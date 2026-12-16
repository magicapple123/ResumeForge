// SPDX-License-Identifier: Apache-2.0
/**
 * Mail list data for the current view/account/search filters.
 *
 * Staleness is handled by `useApi` (version guard + abort of the replaced request):
 * switching account or folder makes the previous response land as a no-op, so the
 * list can never show another account's mail after a fast switch.
 */
import { useCallback, useMemo, useState } from "react";
import { useApi } from "../../hooks/useApi";
import { listMessages } from "./api";
import type { MailMessageListItem, MailSort, MailView } from "./types";

export interface MailListState {
  items: MailMessageListItem[];
  total: number;
  loading: boolean;
  error: string;
  reload: () => Promise<void>;
  /** Refresh the per-view totals shown on the folder pills. */
  reloadCounts: (accountId: number | null) => Promise<void>;
  patchItem: (id: number, patch: Partial<MailMessageListItem>) => void;
  /**
   * 本地增减「未读」计数（Q-16）：标记未读 +1、打开未读邮件自动标已读 -1。
   * 不发请求；clamp 到 ≥0。还不知道真实值（`viewCounts.unread` 不是数字）时不动——
   * 猜一个数字比不动更糟。切账号时 `reloadCounts` 会用服务器值覆盖它，这是预期的。
   */
  bumpUnread: (delta: 1 | -1) => void;
  /** Per-view totals learned so far (folder tab counts). */
  viewCounts: Record<string, number>;
}

export function useMailList(params: {
  view: MailView;
  accountId: number | null;
  keyword: string;
  onlyAttachment: boolean;
  /** "Hide sent" toggle; ignored by the backend when the view is already `sent`. */
  excludeSent: boolean;
  needsReplyOnly: boolean;
  sort: MailSort;
  refreshKey: number;
}): MailListState {
  const {
    view,
    accountId,
    keyword,
    onlyAttachment,
    excludeSent,
    needsReplyOnly,
    sort,
    refreshKey,
  } = params;
  const [counts, setCounts] = useState<Record<string, number>>({});
  const fetcher = useCallback(
    () =>
      listMessages({
        view,
        accountId,
        keyword,
        hasAttachment: onlyAttachment,
        excludeSent,
        needsReplyOnly,
        sort,
      }),
    // `refreshKey` is an external invalidation counter (sync finished / flags written).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [view, accountId, keyword, onlyAttachment, excludeSent, needsReplyOnly, sort, refreshKey],
  );
  const api = useApi(fetcher, [fetcher]);
  const setData = api.setData;
  const data = api.data;

  const items = useMemo(() => data?.items ?? [], [data]);
  const total = data?.total ?? 0;

  // Cache each view's total the first time we see it; tabs that were never opened
  // simply show no number instead of guessing.
  if (data && counts[data.view] !== data.total) {
    // Render-time state sync is safe here: the guard above only fires when the value
    // actually changed, and it converges in one extra render.
    setCounts((prev) =>
      prev[data.view] === data.total ? prev : { ...prev, [data.view]: data.total },
    );
  }

  const patchItem = useCallback(
    (id: number, patch: Partial<MailMessageListItem>) => {
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((item) => (item.id === id ? { ...item, ...patch } : item)),
            }
          : prev,
      );
    },
    [setData],
  );

  /**
   * Q-16：本地增减「未读」计数。只在已经知道真实值时才动（`typeof === "number"`），
   * 否则宁可不显示也不猜一个数字；`Math.max(0, …)` 保证不会出现负数。
   */
  const bumpUnread = useCallback((delta: 1 | -1) => {
    setCounts((prev) => {
      const current = prev.unread;
      if (typeof current !== "number") return prev;
      const next = Math.max(0, current + delta);
      return next === current ? prev : { ...prev, unread: next };
    });
  }, []);

  const reloadCounts = useCallback(async (targetAccountId: number | null) => {
    const results = await Promise.all(
      (["all", "job", "starred", "unread", "sent", "drafts", "spam"] as MailView[]).map(
        async (item) => {
          try {
            const page = await listMessages({
              view: item,
              accountId: targetAccountId,
              keyword: "",
              hasAttachment: false,
              limit: 1,
            });
            return [item, page.total] as const;
          } catch {
            return null;
          }
        },
      ),
    );
    setCounts((previous) => {
      const next: Record<string, number> = { ...previous };
      for (const result of results) if (result) next[result[0]] = result[1];
      return next;
    });
  }, []);

  return useMemo(
    () => ({
      items,
      total,
      loading: api.loading,
      error: api.error,
      reload: api.reload,
      reloadCounts,
      patchItem,
      bumpUnread,
      viewCounts: counts,
    }),
    [items, total, api.loading, api.error, api.reload, reloadCounts, patchItem, bumpUnread, counts],
  );
}
