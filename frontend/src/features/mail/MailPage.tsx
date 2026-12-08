// SPDX-License-Identifier: Apache-2.0
/**
 * Job mail center page: three panes on desktop (list / reader / job context), one
 * column on phones, and a single overlay state machine (see `mailOverlay.ts`).
 *
 * `useMailAccounts` owns accounts + sync, `useMailList` the filtered list (stale
 * responses are discarded by `useApi`), `useMailDetail` the selected message and
 * `useMailPageActions` every write. This file only coordinates them and renders.
 */
import { Drawer } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import EmptyState from "../../components/common/EmptyState";
import { useApi } from "../../hooks/useApi";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import "./mail.css";
import "./mailListStyles.css";
import "./mailOverlayStyles.css";
import "./mailModalStyles.css";
import "./mailContextPaneStyles.css";
import "./mailReaderPane.css";
import { useLocale } from "../../i18n/i18nContext";
import { mqMax } from "../../theme/breakpoints";
import {
  deleteDraft,
  getMessage,
  getReplyDraft,
  listDrafts,
  updateFlags,
  updateJobView,
} from "./api";
import MailContextPane from "./MailContextPane";
import MailFilterBar from "./MailFilterBar";
import MailList from "./MailList";
import MailOverlays from "./MailOverlays";
import type { MailRowMenuAction } from "./MailListItem";
import MailReader from "./MailReader";
import MailSyncStrip from "./MailSyncStrip";
import MailToolbar from "./MailToolbar";
import type { MailOverlay } from "./mailOverlay";
import { readMailSession, writeMailSession } from "./mailSessionState";
import { buildReplySeed } from "./replyCompose";
import { useDebouncedValue } from "./useDebouncedValue";
import { useMailAccounts } from "./useMailAccounts";
import { useMailDetail } from "./useMailDetail";
import { useMailList } from "./useMailList";
import { useMailOAuthResult } from "./useMailOAuthResult";
import { useMailPageActions } from "./useMailPageActions";
import type { MailDraft, MailJobView, MailMessageDetail, MailSort, MailView } from "./types";

const CONTEXT_DRAWER_SIZE = 380;

const JOB_VIEW_ACTIONS = { job_reset: "reset", job_exclude: "exclude" } as const;

export default function MailPage() {
  useLocale();
  const toast = useToast();
  const navigate = useNavigate();
  const isPhone = useMediaQuery(mqMax("phone"));
  // The three-pane grid needs 330 + 360 + 286 px of content width; below the `base`
  // viewport the job-context pane collapses into a drawer instead of squeezing (and
  // clipping) the reader. Same threshold the prototype uses for its context pane.
  const isMedium = useMediaQuery(mqMax("base"));
  const session = useMemo(() => readMailSession(), []);

  const [accountId, setAccountId] = useState<number | "all">(session.accountId);
  const [view, setView] = useState<MailView>(session.view);
  const [sort, setSort] = useState<MailSort>(session.sort);
  const [rowDetails, setRowDetails] = useState<Record<number, MailMessageDetail>>({});
  const rowDetailsRef = useRef<Record<number, MailMessageDetail>>({});
  const manualUnreadIds = useRef<Set<number>>(new Set());
  const [selectedId, setSelectedId] = useState<number | null>(session.selectedId);
  const [searchValue, setSearchValue] = useState("");
  const [onlyAttachment, setOnlyAttachment] = useState(false);
  const [overlay, setOverlay] = useState<MailOverlay>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [contextOpen, setContextOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [draftsTick, setDraftsTick] = useState(0);
  const keyword = useDebouncedValue(searchValue);

  const accounts = useMailAccounts();
  const list = useMailList({
    view,
    accountId: accountId === "all" ? null : accountId,
    keyword,
    onlyAttachment,
    sort,
    refreshKey: refreshTick,
  });
  const detail = useMailDetail(selectedId);
  const draftsApi = useApi(
    () => listDrafts(accountId === "all" ? null : accountId),
    [accountId, draftsTick, view],
    {
      enabled: view === "drafts",
    },
  );

  useEffect(() => {
    writeMailSession({ accountId, view, sort, selectedId });
  }, [accountId, view, sort, selectedId]);

  useEffect(() => {
    // External invalidation counter from the sync poller; a refresh tick is exactly a
    // "copy external event into page state" case.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (accounts.syncFinishedTick > 0) setRefreshTick((tick) => tick + 1);
  }, [accounts.syncFinishedTick]);

  // Folder pills show a total for every view; one lightweight count refresh per account
  // change / completed sync keeps them honest without loading whole pages.
  const reloadCounts = list.reloadCounts;
  useEffect(() => {
    void reloadCounts(accountId === "all" ? null : accountId);
  }, [accountId, refreshTick, reloadCounts]);

  useMailOAuthResult((result) => {
    if (result.kind === "success") toast.success(t("mail.bind.oauthSuccess"));
    else
      toast.error(
        t("mail.bind.oauthErrorReason", { reason: result.reason || t("mail.bind.oauthError") }),
      );
    void accounts.reloadAccounts();
    setRefreshTick((tick) => tick + 1);
  });

  // Keep exactly one message selected; falls back to the first row when the current
  // selection drops out of the filtered list (account/folder switch, search).
  useEffect(() => {
    if (list.items.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (selectedId !== null && !list.loading) setSelectedId(null);
      return;
    }
    if (selectedId === null || !list.items.some((item) => item.id === selectedId)) {
      setSelectedId(list.items[0].id);
    }
  }, [list.items, list.loading, selectedId]);

  // A manual "mark unread" only suppresses the auto-read for the current selection.
  useEffect(() => {
    manualUnreadIds.current.clear();
  }, [selectedId]);

  // Opening a message marks it read; the server \\Seen flag follows the same write.
  const loaded = detail.detail;
  useEffect(() => {
    if (!loaded || loaded.is_read) return;
    if (manualUnreadIds.current.has(loaded.id)) return;
    const messageId = loaded.id;
    void (async () => {
      try {
        const flags = await updateFlags(messageId, { is_read: true });
        detail.setDetail((previous) =>
          previous ? { ...previous, is_read: flags.is_read } : previous,
        );
        list.patchItem(messageId, { is_read: flags.is_read });
      } catch {
        // Read-state sync failure must not block reading; the unread badge simply stays.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.id, loaded?.is_read]);

  const handleAccountChange = useCallback((id: number | "all") => {
    setAccountId(id);
    setSelectedId(null);
  }, []);
  const handleViewChange = useCallback((next: MailView) => {
    setView(next);
    setSelectedId(null);
  }, []);
  const handleSearchChange = useCallback((value: string) => {
    setSearchValue(value);
    setSelectedId(null);
  }, []);
  const refresh = useCallback(() => setRefreshTick((tick) => tick + 1), []);
  const closeOverlay = useCallback(() => setOverlay(null), []);
  const openComposeOverlay = useCallback((seed: import("./mailOverlay").MailComposeSeed) => {
    setOverlay({ kind: "compose", seed });
  }, []);

  const actions = useMailPageActions({
    accountId,
    view,
    detail,
    list,
    accountsReload: accounts.reloadAccounts,
    accountsReloadAiStatus: accounts.reloadAiStatus,
    onAccountChange: handleAccountChange,
    onRefresh: refresh,
    onOpenCompose: openComposeOverlay,
    onCloseOverlay: closeOverlay,
  });

  const handleSortChange = useCallback((nextSort: MailSort) => setSort(nextSort), []);

  const loadRowDetail = useCallback((id: number) => {
    if (rowDetailsRef.current[id]) return;
    void getMessage(id)
      .then((message) => {
        if (rowDetailsRef.current[id]) return;
        rowDetailsRef.current = { ...rowDetailsRef.current, [id]: message };
        setRowDetails(rowDetailsRef.current);
      })
      .catch(() => {
        // A row-menu preview detail is optional; failures only hide a few menu entries.
      });
  }, []);

  const markUnread = useCallback(async () => {
    const current = detail.detail;
    if (!current) return;
    try {
      const flags = await detail.setRead(false);
      manualUnreadIds.current.add(current.id);
      if (flags) list.patchItem(current.id, { is_read: flags.is_read });
      if (view === "unread") refresh();
    } catch (readError) {
      toast.error(t("mail.error.readState", { message: (readError as Error).message }));
    }
  }, [detail, list, view, refresh, toast]);

  const openReplyFor = useCallback(
    async (itemId: number, mode: "reply" | "reply_all" | "forward") => {
      try {
        const [message, draft] = await Promise.all([getMessage(itemId), getReplyDraft(itemId)]);
        if (mode === "reply_all" && !message.can_reply_all) return;
        setOverlay({ kind: "compose", seed: buildReplySeed(message, draft, mode) });
      } catch (replyError) {
        toast.error(t("mail.error.loadReply", { message: (replyError as Error).message }));
      }
    },
    [toast],
  );

  const handleRowMenuAction = useCallback(
    async (item: import("./types").MailMessageListItem, action: MailRowMenuAction) => {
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
              action === "job_reset" ? t("mail.context.reset") : t("mail.context.excluded"),
            );
            setRefreshTick((tick) => tick + 1);
          } catch (jobError) {
            toast.error(t("mail.error.jobView", { message: (jobError as Error).message }));
          }
          return;
        }
        case "link_job":
          setSelectedId(item.id);
          actions.resetLinkError();
          setOverlay({ kind: "linkJob" });
          return;
        default:
          return;
      }
    },
    [actions, detail, list, openReplyFor, toast],
  );

  const deleteLocalDraft = useCallback(
    async (draft: MailDraft) => {
      try {
        await deleteDraft(draft.id);
        toast.success(t("mail.drafts.deleted"));
        setDraftsTick((tick) => tick + 1);
        if (view === "drafts") setRefreshTick((tick) => tick + 1);
      } catch (deleteError) {
        toast.error(t("mail.drafts.deleteFailed", { message: (deleteError as Error).message }));
      }
    },
    [toast, view],
  );

  const openAssistantAnalysis = useCallback(
    (current: MailMessageDetail | undefined) => {
      if (!current) return;
      const ask = t("mail.context.assistantAsk", {
        subject: current.subject || t("mail.list.noSubject"),
      });
      const params = new URLSearchParams({
        new: "1",
        mail_message_id: String(current.id),
        ask,
        autosend: "1",
      });
      navigate(`/assistant?${params.toString()}`);
    },
    [navigate],
  );

  const openMessage = useCallback(
    (id: number) => {
      setSelectedId(id);
      if (isPhone) setMobileDetail(true);
    },
    [isPhone],
  );

  const counts = useMemo<Record<string, number>>(() => {
    const merged: Record<string, number> = { ...list.viewCounts };
    const unread = accounts.accounts.reduce((sum, account) => sum + account.unread_count, 0);
    if (typeof merged.unread !== "number" && unread > 0) merged.unread = unread;
    return merged;
  }, [list.viewCounts, accounts.accounts]);

  const jobView: MailJobView = detail.detail?.recognition.manual_override
    ? detail.detail.job_related
      ? "include"
      : "exclude"
    : "auto";

  const contextPane = (
    <MailContextPane
      detail={detail.detail}
      jobView={jobView}
      hideHeading={isMedium}
      onLinkJob={() => {
        actions.resetLinkError();
        setOverlay({ kind: "linkJob" });
      }}
      onConfirmRecognition={() => {
        actions.resetRecognitionError();
        setOverlay({ kind: "recognition" });
      }}
      onOpenClassifier={() => setOverlay({ kind: "classifier" })}
      onJobView={(action) => void actions.applyJobView(action)}
      onOpenAssistant={() => openAssistantAnalysis(detail.detail)}
      onNavigateJob={(jobId) => navigate(`/jobs?job_id=${jobId}`)}
      onNavigateTracker={(trackId) => navigate(`/tracker?track=${trackId}`)}
      onNavigateResume={(kind, id) =>
        navigate(
          kind === "internal" ? `/resumes?resume_id=${id}` : `/resumes/external?resume=${id}`,
        )
      }
    />
  );

  const draftsChanged = useCallback(() => {
    setDraftsTick((tick) => tick + 1);
    if (view === "drafts") refresh();
  }, [refresh, view]);

  return (
    <div className="rf-mail-page" aria-label={t("mail.a11y.page")}>
      <MailToolbar
        accounts={accounts.accounts}
        accountId={accountId}
        syncing={accounts.syncing}
        onOpenAccounts={() => setOverlay({ kind: "accounts" })}
        onSync={() => void accounts.startSyncNow()}
        onBind={() => setOverlay({ kind: "bind", mode: "create", account: null })}
        onCompose={actions.openCompose}
      />
      <div className="rf-mail-panel">
        <MailFilterBar
          view={view}
          counts={counts}
          searchValue={searchValue}
          onlyAttachment={onlyAttachment}
          showContextToggle={isMedium}
          onViewChange={handleViewChange}
          onSearchChange={handleSearchChange}
          onAttachmentOnlyChange={setOnlyAttachment}
          onOpenContext={() => setContextOpen(true)}
        />
        <MailSyncStrip
          status={accounts.syncStatus}
          loading={accounts.syncLoading}
          error={accounts.syncError}
          syncing={accounts.syncing}
          view={view}
          onIntervalChange={(minutes) => void accounts.saveSyncInterval(minutes)}
          onOpenClassifier={() => setOverlay({ kind: "classifier" })}
        />
        {!accounts.accountsLoading && accounts.accounts.length === 0 ? (
          <div className="rf-mail-empty-accounts">
            <EmptyState
              description={t("mail.empty.accounts.title")}
              actionLabel={t("mail.empty.accounts.action")}
              onAction={() => setOverlay({ kind: "bind", mode: "create", account: null })}
            />
            <p className="rf-mail-empty-hint">{t("mail.empty.accounts.desc")}</p>
          </div>
        ) : (
          <div className={mobileDetail ? "rf-mail-workspace is-detail" : "rf-mail-workspace"}>
            <MailList
              view={view}
              items={list.items}
              total={list.total}
              loading={list.loading}
              error={list.error}
              sort={sort}
              selectedId={selectedId}
              starPendingId={actions.starPendingId}
              rowDetails={rowDetails}
              localDrafts={view === "drafts" ? (draftsApi.data ?? []) : []}
              localDraftsError={view === "drafts" ? draftsApi.error : ""}
              searchActive={Boolean(searchValue || onlyAttachment)}
              onSortChange={handleSortChange}
              onReload={() => void list.reload()}
              onResetFilters={() => {
                setSearchValue("");
                setOnlyAttachment(false);
              }}
              onOpen={openMessage}
              onToggleStar={(item) => void actions.toggleStar(item)}
              onMenuOpen={loadRowDetail}
              onMenuAction={(item, action) => void handleRowMenuAction(item, action)}
              onOpenLocalDraft={actions.openLocalDraft}
              onDeleteLocalDraft={(draft) => void deleteLocalDraft(draft)}
            />
            <MailReader
              detail={detail.detail}
              loading={detail.loading}
              error={detail.error}
              replyPending={actions.replyPending}
              onReload={() => void detail.reload()}
              onBack={() => setMobileDetail(false)}
              onReply={(mode) => void actions.openReply(mode)}
              onMarkUnread={() => void markUnread()}
              onOpenAssistant={() => openAssistantAnalysis(detail.detail)}
              onDownloadAttachment={(attachment) => void actions.downloadAttachment(attachment)}
            />
            {isMedium ? null : contextPane}
          </div>
        )}
      </div>
      <Drawer
        open={isMedium && contextOpen}
        size={CONTEXT_DRAWER_SIZE}
        title={t("mail.context.title")}
        onClose={() => setContextOpen(false)}
        destroyOnHidden
      >
        {contextPane}
      </Drawer>
      <MailOverlays
        overlay={overlay}
        accounts={accounts.accounts}
        aiStatus={accounts.aiStatus}
        detail={detail.detail}
        selectedAccountId={accountId}
        accountsLoading={accounts.accountsLoading}
        accountsError={accounts.accountsError}
        removing={actions.removingAccount}
        recognitionSubmitting={actions.recognitionSubmitting}
        recognitionError={actions.recognitionError}
        linkSubmitting={actions.linkSubmitting}
        linkError={actions.linkError}
        onClose={closeOverlay}
        onSelectAccount={handleAccountChange}
        onOpenBind={(mode, account) => setOverlay({ kind: "bind", mode, account })}
        onRemoveAccount={(account) => void actions.removeAccount(account)}
        onReloadAccounts={() => void accounts.reloadAccounts()}
        onBindSaved={actions.onBindSaved}
        onComposeSent={() => void actions.onComposeSent()}
        onDraftChanged={draftsChanged}
        onRecognitionSubmit={(payload) => void actions.submitRecognition(payload)}
        onLinkSubmit={(payload) => void actions.submitLink(payload)}
        onScopeSaved={() => void accounts.reloadAiStatus()}
      />
    </div>
  );
}
