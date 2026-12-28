// SPDX-License-Identifier: Apache-2.0
/** Data loading for the browser tracker: initial load, silent refresh, clock and dataset reload. */
import { useCallback, useEffect, useRef, useState } from "react";
import { useBrowserPlatform } from "../../platform/context";
import { listReminders, type ReminderRow } from "./reminderRepository";
import {
  listJobOptions,
  listResumeOptions,
  listTracks,
  type JobOption,
  type ResumeOption,
  type TrackRow,
} from "./repository";

export type TrackerLoadState = "loading" | "ready" | "error";

export interface TrackerData {
  tracks: TrackRow[];
  reminders: ReminderRow[];
  jobs: JobOption[];
  resumes: ResumeOption[];
}

export interface TrackerDataState {
  data: TrackerData | null;
  loadState: TrackerLoadState;
  loadError: unknown;
  refreshError: unknown;
  now: Date;
  dataVersion: number;
  refresh: () => Promise<void>;
  retry: () => void;
}

export function useTrackerData(): TrackerDataState {
  const platform = useBrowserPlatform();
  const [data, setData] = useState<TrackerData | null>(null);
  const [loadState, setLoadState] = useState<TrackerLoadState>("loading");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [refreshError, setRefreshError] = useState<unknown>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [now, setNow] = useState<Date>(() => new Date());
  const requestSeq = useRef(0);
  const hasLoadedRef = useRef(false);

  const loadAll = useCallback(
    async (mode: "initial" | "refresh"): Promise<void> => {
      const seq = ++requestSeq.current;
      if (mode === "initial") {
        setLoadState("loading");
        setLoadError(null);
      }
      try {
        const [tracks, reminders, jobs, resumes] = await Promise.all([
          listTracks(platform.db),
          listReminders(platform.db),
          listJobOptions(platform.db),
          listResumeOptions(platform.db),
        ]);
        if (seq !== requestSeq.current) return;
        setData({ tracks, reminders, jobs, resumes });
        setLoadState("ready");
        setLoadError(null);
        setRefreshError(null);
        hasLoadedRef.current = true;
        setNow(new Date());
        setDataVersion((value) => value + 1);
      } catch (error) {
        if (seq !== requestSeq.current) return;
        if (mode === "initial" || !hasLoadedRef.current) {
          setLoadError(error);
          setLoadState("error");
        } else {
          setRefreshError(error);
        }
      }
    },
    [platform.db],
  );

  const refresh = useCallback(async (): Promise<void> => {
    await loadAll("refresh");
  }, [loadAll]);

  const retry = useCallback((): void => {
    void loadAll("initial");
  }, [loadAll]);

  useEffect(() => {
    void loadAll("initial");
  }, [loadAll]);

  useEffect(() => {
    return platform.datasets.subscribe(() => {
      hasLoadedRef.current = false;
      setData(null);
      void loadAll("initial");
    });
  }, [platform, loadAll]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return { data, loadState, loadError, refreshError, now, dataVersion, refresh, retry };
}
