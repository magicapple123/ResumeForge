// SPDX-License-Identifier: Apache-2.0
/** State and actions for the browser tracker page: URL view state, deep links, history and CRUD. */
import { App } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/i18nContext";
import type { TrackStatus } from "../../../types/tracker";
import { useBrowserPlatform } from "../../platform/context";
import { errorText } from "../../ui/errorText";
import type { TrackFormValues } from "./formValues";
import {
  completeReminder,
  createReminder,
  deleteReminder,
  listRemindersForTrack,
  reopenReminder,
  updateReminder,
  type ReminderInput,
  type ReminderRow,
} from "./reminderRepository";
import {
  createTrack,
  deleteTrack,
  listTrackEvents,
  quickChangeTrackStatus,
  updateTrack,
  type TrackEventRow,
  type TrackRow,
} from "./repository";
import { jobOptionLabel, trackStatusLabel } from "./trackerCopy";
import {
  filterTracks,
  isTrackStatus,
  parsePositiveIntParam,
  sortRemindersByDueAsc,
  sortTracksByUpdatedDesc,
  type ReminderFilter,
} from "./trackerUtils";
import { useTrackerData } from "./useTrackerData";

type TrackerTab = "tracks" | "reminders";
interface NoticeState {
  key: MessageKey;
}
type TrackModalState = { mode: "create" } | { mode: "edit"; track: TrackRow };
type ReminderModalState = { mode: "create" } | { mode: "edit"; reminder: ReminderRow };
type DeleteTarget =
  { kind: "track"; track: TrackRow } | { kind: "reminder"; reminder: ReminderRow };

export function useTrackerController() {
  const platform = useBrowserPlatform();
  const { t } = useI18n();
  const { message } = App.useApp();
  const { data, loadState, loadError, refreshError, now, dataVersion, refresh, retry } =
    useTrackerData();
  const [searchParams, setSearchParams] = useSearchParams();
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [reminderFilter, setReminderFilter] = useState<ReminderFilter>("all");
  const [trackModal, setTrackModal] = useState<TrackModalState | null>(null);
  const [reminderModal, setReminderModal] = useState<ReminderModalState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [statusBusyId, setStatusBusyId] = useState<number | null>(null);
  const [reminderBusyId, setReminderBusyId] = useState<number | null>(null);
  const [historyTrackId, setHistoryTrackId] = useState<number | null>(null);
  // Closing the drawer clears ?track= asynchronously; without this guard the deep-link effect
  // below would see the stale URL param for one render and immediately reopen the drawer.
  const suppressDeepLinkRef = useRef(false);
  const [historyEvents, setHistoryEvents] = useState<TrackEventRow[] | null>(null);
  const [historyLinkedReminders, setHistoryLinkedReminders] = useState<ReminderRow[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<unknown>(null);
  const [historyReloadKey, setHistoryReloadKey] = useState(0);

  const updateParams = useCallback(
    (patch: Record<string, string | null>, options?: { replace?: boolean }) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(patch)) {
            if (value === null || value === "") next.delete(key);
            else next.set(key, value);
          }
          return next;
        },
        { replace: options?.replace ?? true },
      );
    },
    [setSearchParams],
  );

  const tabParam = searchParams.get("tab");
  const reminderParam = searchParams.get("reminder");
  const activeTab: TrackerTab =
    tabParam === "reminders" || (tabParam === null && reminderParam !== null)
      ? "reminders"
      : "tracks";
  const query = searchParams.get("q") ?? "";
  const statusRaw = searchParams.get("status") ?? "";
  const statusFilter: TrackStatus | "all" = isTrackStatus(statusRaw) ? statusRaw : "all";
  const jobFilterId = parsePositiveIntParam(searchParams.get("job_id"));
  const trackDeepLinkId = parsePositiveIntParam(searchParams.get("track"));
  const reminderDeepLinkId = parsePositiveIntParam(reminderParam);

  const jobsById = useMemo(
    () => new Map((data?.jobs ?? []).map((job) => [job.id, job] as const)),
    [data?.jobs],
  );
  const resumesById = useMemo(
    () => new Map((data?.resumes ?? []).map((resume) => [resume.id, resume] as const)),
    [data?.resumes],
  );
  const tracksById = useMemo(
    () => new Map((data?.tracks ?? []).map((track) => [track.id, track] as const)),
    [data?.tracks],
  );
  const filteredTracks = useMemo(
    () =>
      sortTracksByUpdatedDesc(
        filterTracks(data?.tracks ?? [], { query, status: statusFilter, jobId: jobFilterId }),
      ),
    [data?.tracks, query, statusFilter, jobFilterId],
  );
  const sortedReminders = useMemo(
    () => sortRemindersByDueAsc(data?.reminders ?? []),
    [data?.reminders],
  );
  const visibleReminders = useMemo(
    () =>
      sortedReminders.filter((reminder) => {
        if (reminderFilter === "active") return reminder.status !== "archived";
        if (reminderFilter === "completed") return reminder.status === "archived";
        return true;
      }),
    [sortedReminders, reminderFilter],
  );
  const jobFilterLabel = (() => {
    if (jobFilterId === null) return null;
    const job = jobsById.get(jobFilterId);
    return job ? jobOptionLabel(t, job) : null;
  })();
  const historyTrack = useMemo(
    () =>
      historyTrackId === null
        ? null
        : (data?.tracks.find((track) => track.id === historyTrackId) ?? null),
    [data, historyTrackId],
  );

  const startHistory = useCallback(
    (trackId: number, syncUrl: boolean) => {
      setNotice(null);
      suppressDeepLinkRef.current = false;
      setHistoryTrackId(trackId);
      setHistoryEvents(null);
      setHistoryLinkedReminders([]);
      setHistoryError(null);
      setHistoryLoading(true);
      if (syncUrl) updateParams({ track: String(trackId) });
    },
    [updateParams],
  );

  const closeHistory = useCallback(() => {
    suppressDeepLinkRef.current = true;
    setHistoryTrackId(null);
    setHistoryEvents(null);
    setHistoryLinkedReminders([]);
    setHistoryError(null);
    setHistoryLoading(false);
    updateParams({ track: null });
  }, [updateParams]);

  const retryHistory = useCallback(() => {
    setHistoryError(null);
    setHistoryLoading(true);
    setHistoryReloadKey((value) => value + 1);
  }, []);

  // ?track=<id>: open the read-only history drawer (deep links from other browser pages).
  useEffect(() => {
    if (trackDeepLinkId === null) {
      suppressDeepLinkRef.current = false;
      return;
    }
    if (loadState !== "ready" || !data || suppressDeepLinkRef.current) return;
    if (historyTrackId === trackDeepLinkId) return;
    const target = data.tracks.find((track) => track.id === trackDeepLinkId);
    if (target) {
      startHistory(target.id, false);
      return;
    }
    setNotice({ key: "browserTracker.page.trackDeepLinkMissing" });
    updateParams({ track: null });
  }, [loadState, data, trackDeepLinkId, historyTrackId, startHistory, updateParams]);

  // ?reminder=<id>: open the edit modal for that reminder and switch to the reminders tab.
  useEffect(() => {
    if (loadState !== "ready" || !data || reminderDeepLinkId === null) return;
    const target = data.reminders.find((reminder) => reminder.id === reminderDeepLinkId);
    // Never stack a modal on top of the history drawer when both deep links are present.
    closeHistory();
    if (target) {
      setNotice(null);
      setReminderModal({ mode: "edit", reminder: target });
      updateParams({ reminder: null, tab: "reminders", track: null });
    } else {
      setNotice({ key: "browserTracker.page.reminderDeepLinkMissing" });
      updateParams({ reminder: null, track: null });
    }
  }, [loadState, data, reminderDeepLinkId, updateParams, closeHistory]);

  // Keep the open drawer in sync with the list; a vanished track closes the drawer.
  useEffect(() => {
    if (loadState !== "ready" || !data || historyTrackId === null) return;
    if (data.tracks.some((track) => track.id === historyTrackId)) return;
    closeHistory();
  }, [loadState, data, historyTrackId, closeHistory]);

  useEffect(() => {
    if (historyTrackId === null) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const [events, linked] = await Promise.all([
          listTrackEvents(platform.db, historyTrackId),
          listRemindersForTrack(platform.db, historyTrackId),
        ]);
        if (cancelled) return;
        setHistoryEvents(events);
        setHistoryLinkedReminders(linked);
        setHistoryError(null);
      } catch (error) {
        if (cancelled) return;
        setHistoryError(error);
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform.db, historyTrackId, dataVersion, historyReloadKey]);

  const dismissNotice = useCallback(() => setNotice(null), []);
  const handleTabChange = (key: string) => {
    setNotice(null);
    updateParams({ tab: key === "reminders" ? "reminders" : null });
  };
  const handleQueryChange = (value: string) => {
    updateParams({ q: value === "" ? null : value });
  };
  const handleStatusChange = (value: TrackStatus | "all") => {
    updateParams({ status: value === "all" ? null : value });
  };
  const handleClearFilters = () => {
    updateParams({ q: null, status: null, job_id: null });
  };
  const handleClearJobFilter = () => {
    updateParams({ job_id: null });
  };

  const openCreateTrack = () => {
    setNotice(null);
    updateParams({ tab: null });
    setTrackModal({ mode: "create" });
  };
  const openEditTrack = (track: TrackRow) => {
    setNotice(null);
    setTrackModal({ mode: "edit", track });
  };
  const openCreateReminder = () => {
    setNotice(null);
    updateParams({ tab: "reminders" });
    setReminderModal({ mode: "create" });
  };
  const openEditReminder = (reminder: ReminderRow) => {
    setNotice(null);
    updateParams({ tab: "reminders" });
    setReminderModal({ mode: "edit", reminder });
  };
  const openHistory = (track: TrackRow) => startHistory(track.id, true);
  const closeTrackModal = () => setTrackModal(null);
  const closeReminderModal = () => setReminderModal(null);
  const editExistingTrack = (trackId: number) => {
    const target = data?.tracks.find((track) => track.id === trackId);
    if (target) setTrackModal({ mode: "edit", track: target });
  };

  const handleSaveTrack = async (values: TrackFormValues): Promise<void> => {
    if (!trackModal) return;
    if (trackModal.mode === "edit") await updateTrack(platform.db, trackModal.track.id, values);
    else await createTrack(platform.db, values);
    setTrackModal(null);
    message.success(t("browserTracker.toast.trackSaved"));
    await refresh();
  };

  const handleSaveReminder = async (input: ReminderInput): Promise<void> => {
    if (!reminderModal) return;
    if (reminderModal.mode === "edit")
      await updateReminder(platform.db, reminderModal.reminder.id, input);
    else await createReminder(platform.db, input);
    setReminderModal(null);
    setReminderFilter("all");
    message.success(t("browserTracker.toast.reminderSaved"));
    await refresh();
  };

  const handleQuickStatus = async (track: TrackRow, next: TrackStatus): Promise<void> => {
    if (statusBusyId !== null) return;
    setStatusBusyId(track.id);
    try {
      const result = await quickChangeTrackStatus(platform.db, track.id, next);
      if (result.changed) {
        message.success(
          t("browserTracker.toast.statusChanged", { status: trackStatusLabel(t, next) }),
        );
      }
      await refresh();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setStatusBusyId(null);
    }
  };

  const handleCompleteReminder = async (reminder: ReminderRow): Promise<void> => {
    if (reminderBusyId !== null) return;
    setReminderBusyId(reminder.id);
    try {
      await completeReminder(platform.db, reminder.id);
      message.success(t("browserTracker.toast.reminderCompleted"));
      await refresh();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setReminderBusyId(null);
    }
  };

  const handleReopenReminder = async (reminder: ReminderRow): Promise<void> => {
    if (reminderBusyId !== null) return;
    setReminderBusyId(reminder.id);
    try {
      const changed = await reopenReminder(platform.db, reminder.id);
      if (changed) message.success(t("browserTracker.toast.reminderReopened"));
      await refresh();
    } catch (error) {
      message.error(errorText(t, error));
    } finally {
      setReminderBusyId(null);
    }
  };

  const requestDeleteTrack = (track: TrackRow) => {
    setDeleteError(null);
    setDeleteTarget({ kind: "track", track });
  };
  const requestDeleteReminder = (reminder: ReminderRow) => {
    setDeleteError(null);
    setDeleteTarget({ kind: "reminder", reminder });
  };
  const closeDeleteConfirm = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteError(null);
  };
  const confirmDelete = async (): Promise<void> => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      if (deleteTarget.kind === "track") {
        await deleteTrack(platform.db, deleteTarget.track.id);
        message.success(t("browserTracker.toast.trackDeleted"));
        if (historyTrackId === deleteTarget.track.id) closeHistory();
      } else {
        await deleteReminder(platform.db, deleteTarget.reminder.id);
        message.success(t("browserTracker.toast.reminderDeleted"));
      }
      setDeleteTarget(null);
      await refresh();
    } catch (error) {
      setDeleteError(error);
    } finally {
      setDeleting(false);
    }
  };

  const reminderDelete = deleteTarget?.kind === "reminder";
  const linkedReminderCount =
    deleteTarget?.kind === "track"
      ? (data?.reminders.filter((reminder) => reminder.track_id === deleteTarget.track.id).length ??
        0)
      : 0;

  return {
    data,
    loadState,
    loadError,
    refreshError,
    refresh,
    retry,
    now,
    notice,
    dismissNotice,
    activeTab,
    handleTabChange,
    query,
    handleQueryChange,
    statusFilter,
    handleStatusChange,
    jobFilterId,
    jobFilterLabel,
    handleClearFilters,
    handleClearJobFilter,
    filteredTracks,
    visibleReminders,
    reminderFilter,
    setReminderFilter,
    jobsById,
    resumesById,
    tracksById,
    historyTrack,
    historyEvents,
    historyLinkedReminders,
    historyLoading,
    historyError,
    retryHistory,
    closeHistory,
    openHistory,
    trackModal,
    closeTrackModal,
    openCreateTrack,
    openEditTrack,
    editExistingTrack,
    reminderModal,
    closeReminderModal,
    openCreateReminder,
    openEditReminder,
    deleteTarget,
    deleting,
    deleteError,
    reminderDelete,
    linkedReminderCount,
    requestDeleteTrack,
    requestDeleteReminder,
    closeDeleteConfirm,
    confirmDelete,
    statusBusyId,
    reminderBusyId,
    handleQuickStatus,
    handleCompleteReminder,
    handleReopenReminder,
    handleSaveTrack,
    handleSaveReminder,
  };
}
