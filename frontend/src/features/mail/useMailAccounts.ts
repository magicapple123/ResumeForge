// SPDX-License-Identifier: Apache-2.0
/**
 * Accounts + mail settings + sync status, and the one place that polls while a sync
 * run is active. The page owns list/detail data; this hook owns "who can we send
 * from / when was the last sync / is a run still going".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useApi } from "../../hooks/useApi";
import { useToast } from "../../hooks/useToast";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import {
  getAiStatus,
  getMailSettings,
  getSyncRun,
  getSyncStatus,
  listAccounts,
  startSync,
  updateMailSettings,
} from "./api";
import type { MailAccount, MailAiStatus, MailSettings, MailSyncStatus } from "./types";

const SYNC_POLL_MS = 3000;
/** Idle status refresh: a low-frequency tick so a reauth-paused state does not linger on screen. */
const IDLE_POLL_MS = 60_000;
/** Direct run polling after a manual sync: fast syncs finish before the next status poll. */
const SYNC_RUN_POLL_MS = 400;
const SYNC_RUN_MAX_ATTEMPTS = 150;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export interface MailAccountsState {
  accounts: MailAccount[];
  accountsLoading: boolean;
  accountsError: string;
  reloadAccounts: () => Promise<void>;
  settings: MailSettings | undefined;
  aiStatus: MailAiStatus | undefined;
  reloadAiStatus: () => Promise<void>;
  syncStatus: MailSyncStatus | undefined;
  syncLoading: boolean;
  syncError: string;
  syncing: boolean;
  startSyncNow: () => Promise<void>;
  saveSyncInterval: (minutes: number) => Promise<void>;
  saveAiClassify: (enabled: boolean) => Promise<void>;
  /** Increments whenever a running sync finishes; the page reloads its data on it. */
  syncFinishedTick: number;
}

export function useMailAccounts(): MailAccountsState {
  useLocale();
  const toast = useToast();
  const accountsApi = useApi(() => listAccounts(), []);
  const settingsApi = useApi(() => getMailSettings(), []);
  const aiApi = useApi(() => getAiStatus(), []);
  const syncApi = useApi(() => getSyncStatus(), [], { refetchOnFocus: {} });
  const [syncFinishedTick, setSyncFinishedTick] = useState(0);
  const wasRunning = useRef(false);
  const runningRunIds = useRef<number[]>([]);
  const notifiedRunIds = useRef<Set<number>>(new Set());

  const reloadAccounts = accountsApi.reload;
  const reloadSettings = settingsApi.reload;
  const reloadAiStatus = aiApi.reload;
  const reloadSync = syncApi.reload;
  const running = Boolean(syncApi.data?.running);

  /**
   * "A sync finished, refresh the page" signal. Run ids are deduplicated because a
   * fast manual sync can be observed twice: once by the direct run polling below and
   * once by the status-transition watcher (both are legitimate observers).
   */
  const notifyFinished = useCallback(
    (runIds: number[]) => {
      let fresh = runIds.length === 0;
      for (const runId of runIds) {
        if (notifiedRunIds.current.has(runId)) continue;
        notifiedRunIds.current.add(runId);
        fresh = true;
      }
      if (!fresh) return;
      setSyncFinishedTick((tick) => tick + 1);
      void reloadAccounts();
      void reloadSettings();
      void reloadSync();
    },
    [reloadAccounts, reloadSettings, reloadSync],
  );

  // Background runs (scheduled / startup / another tab) are only observable through
  // the status endpoint, so the transition watcher still polls the status meanwhile.
  useEffect(() => {
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        const finished = runningRunIds.current;
        runningRunIds.current = [];
        notifyFinished(finished);
      }
      return undefined;
    }
    wasRunning.current = true;
    runningRunIds.current = syncApi.data?.run_ids ?? [];
    const timer = window.setInterval(() => {
      void reloadSync();
    }, SYNC_POLL_MS);
    return () => window.clearInterval(timer);
  }, [running, syncApi.data?.run_ids, reloadSync, notifyFinished]);

  // Idle refresh: with no active run, poll the status at a low cadence so a reauth-paused
  // account surfaces without a manual refresh. Re-entry after switching tabs is covered
  // by the refetchOnFocus option above; this interval is the only idle timer and is
  // cleared on unmount.
  useEffect(() => {
    if (running) return undefined;
    const idleTimer = window.setInterval(() => {
      void reloadSync();
    }, IDLE_POLL_MS);
    return () => window.clearInterval(idleTimer);
  }, [running, reloadSync]);

  const startSyncNow = useCallback(async () => {
    try {
      const started = await startSync({});
      await reloadSync();
      toast.success(t("mail.sync.started"));
      if (started.run_ids.length === 0) return;
      // Poll the runs we just started instead of waiting for the status endpoint to
      // show running=true: a one-message incremental sync can finish between two
      // status polls, and then the completed run would never be observed.
      const finishedIds: number[] = [];
      for (let attempt = 0; attempt < SYNC_RUN_MAX_ATTEMPTS; attempt += 1) {
        await delay(SYNC_RUN_POLL_MS);
        const runs = await Promise.all(started.run_ids.map((runId) => getSyncRun(runId)));
        const pending = runs.filter((run) => run.status === "running");
        if (pending.length === 0) {
          finishedIds.push(...runs.map((run) => run.id));
          break;
        }
      }
      if (finishedIds.length === 0) {
        toast.info(t("mail.sync.stillRunning"));
        return;
      }
      notifyFinished(finishedIds);
      await reloadSync();
    } catch (error) {
      toast.error(t("mail.sync.startFailed", { message: (error as Error).message }));
    }
  }, [reloadSync, notifyFinished, toast]);

  const saveSyncInterval = useCallback(
    async (minutes: number) => {
      try {
        await updateMailSettings({
          sync_interval_minutes: minutes,
          auto_sync_enabled: minutes > 0,
        });
        await settingsApi.reload();
        await reloadSync();
        toast.success(t("mail.sync.intervalSaved"));
      } catch (error) {
        toast.error(t("mail.sync.intervalFailed", { message: (error as Error).message }));
      }
    },
    [settingsApi, reloadSync, toast],
  );

  const saveAiClassify = useCallback(
    async (enabled: boolean) => {
      try {
        await updateMailSettings({ ai_classify_enabled: enabled });
        await settingsApi.reload();
        toast.success(t("mail.settings.aiClassifySaved"));
      } catch (error) {
        toast.error(t("mail.settings.saveFailed", { message: (error as Error).message }));
      }
    },
    [settingsApi, toast],
  );

  return {
    accounts: accountsApi.data?.items ?? [],
    accountsLoading: accountsApi.loading,
    accountsError: accountsApi.error,
    reloadAccounts,
    settings: settingsApi.data,
    aiStatus: aiApi.data,
    reloadAiStatus,
    syncStatus: syncApi.data,
    syncLoading: syncApi.loading,
    syncError: syncApi.error,
    syncing: running,
    startSyncNow,
    saveSyncInterval,
    saveAiClassify,
    syncFinishedTick,
  };
}
