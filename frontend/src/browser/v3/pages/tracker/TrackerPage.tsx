// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** 求职进度 /tracker — S28/S29/S30/S31: tracks board + reminders (list/calendar). */
import { BellOutlined, EditOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Button, Segmented, Select, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../../../i18n/i18nContext";
import { TRACK_STATUSES, type TrackStatus } from "../../../../types/tracker";
import { useBrowserPlatform } from "../../../platform/context";
import { errorText } from "../../../ui/errorText";
import {
  listJobOptions,
  listResumeOptions,
  listTracks,
  quickChangeTrackStatus,
  type TrackRow,
} from "../../../features/tracker/repository";
import { listReminders } from "../../../features/tracker/reminderRepository";
import { isTrackStatus } from "../../../features/tracker/trackerUtils";
import { useV3 } from "../../ui/context";
import { useAsyncData } from "../../ui/data";
import { Blank, Ico, LinkBtn, Panel, Query } from "../../ui/primitives";
import ReminderFormDrawer from "./ReminderFormDrawer";
import ReminderPanel from "./ReminderPanel";
import TrackFormDrawer, { type TrackPrefill } from "./TrackFormDrawer";
import "./tracker.css";
import { TRACK_STATUS_LABELS, trackStatusColor, trackStatusLabel } from "./trackerShared";

interface TrackFormState {
  track: TrackRow | null;
  prefill: TrackPrefill | null;
}

const STATUS_OPTIONS = TRACK_STATUSES.map((status) => ({
  value: status,
  label: TRACK_STATUS_LABELS[status],
}));

export default function TrackerPage() {
  const { tab, go, refresh, message } = useV3();
  const { t } = useI18n();
  const db = useBrowserPlatform().db;
  const { data, error } = useAsyncData(async () => {
    const [tracks, jobs, resumes, reminders] = await Promise.all([
      listTracks(db),
      listJobOptions(db),
      listResumeOptions(db),
      listReminders(db),
    ]);
    return { tracks, jobs, resumes, reminders };
  }, [db]);

  const onReminders = tab === V3.s_81944e48;
  const [query, setQuery] = useState("");
  const [stage, setStage] = useState<string>("all");
  const [trackForm, setTrackForm] = useState<TrackFormState | null>(null);
  const [editingReminder, setEditingReminder] = useState<{ id: number | null } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const handledUrl = useRef<string>("");

  // Deep links: ?add_track=1&job_id=&title=&company= (from jobs) and ?track=<id>.
  useEffect(() => {
    if (!data) return;
    const params = new URLSearchParams(window.location.search);
    const signature = params.toString();
    if (!signature || handledUrl.current === signature) return;
    if (params.get("add_track") === "1") {
      const rawJob = params.get("job_id") ?? "";
      const jobId = /^\d+$/.test(rawJob) ? Number(rawJob) : null;
      handledUrl.current = signature;
      setTrackForm({
        track: null,
        prefill: {
          title: params.get(V3.s_title_param) ?? "",
          company: params.get("company") ?? "",
          jobId,
        },
      });
      return;
    }
    const rawTrack = params.get("track") ?? "";
    if (/^\d+$/.test(rawTrack)) {
      const found = data.tracks.find((item) => item.id === Number(rawTrack));
      handledUrl.current = signature;
      if (found) setTrackForm({ track: found, prefill: null });
    }
  }, [data]);

  const tracks = data?.tracks ?? [];
  const needle = query.trim().toLowerCase();
  const filtered = tracks.filter((item) => {
    if (stage !== "all" && item.status !== stage) return false;
    if (!needle) return true;
    return `${item.company} ${item.title} ${item.next_action}`.toLowerCase().includes(needle);
  });

  const changeStatus = async (track: TrackRow, next: string) => {
    if (!isTrackStatus(next) || next === track.status || busyId !== null) return;
    setBusyId(track.id);
    try {
      const result = await quickChangeTrackStatus(db, track.id, next as TrackStatus);
      if (result.changed) {
        message.success(V3.t_be863f57(trackStatusLabel(next)));
        refresh();
      }
    } catch (err) {
      message.error(errorText(t, err));
    } finally {
      setBusyId(null);
    }
  };

  const openTrackForm = (next: TrackFormState) => setTrackForm(next);
  const closeAndRefresh = (text: string) => {
    setTrackForm(null);
    setEditingReminder(null);
    message.success(text);
    refresh();
  };

  return (
    <>
      <div className="row between wrap responsive-tabs">
        <Segmented
          options={[V3.s_135f5605, V3.s_81944e48]}
          value={onReminders ? V3.s_81944e48 : V3.s_135f5605}
          onChange={(value) => go(value === V3.s_81944e48 ? V3.s_1930f928 : "/tracker")}
        />
        <div className="row wrap">
          <Button icon={<BellOutlined />} onClick={() => setEditingReminder({ id: null })}>
            {V3.s_8c13f38f}
          </Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => openTrackForm({ track: null, prefill: null })}
          >
            {V3.s_aa59d54c}
          </Button>
        </div>
      </div>

      {error ? (
        <Panel>
          <div className="padded">
            <Alert type="error" showIcon title={V3.t_782a3621(errorText(t, error))} />
          </div>
        </Panel>
      ) : !data ? (
        <div className="v3-loading">{V3.s_300ee3de}</div>
      ) : onReminders ? (
        <ReminderPanel
          reminders={data.reminders}
          onAdd={() => setEditingReminder({ id: null })}
          onEdit={(reminder) => setEditingReminder({ id: reminder.id })}
        />
      ) : (
        <>
          <div className="trackcounts">
            {[null, ...TRACK_STATUSES].map((value) => {
              const key = value ?? "all";
              const count = tracks.filter((item) => value === null || item.status === value).length;
              return (
                <a
                  key={key}
                  href="#/tracker"
                  className={stage === key ? "chosen" : undefined}
                  onClick={(event) => {
                    event.preventDefault();
                    setStage(key);
                  }}
                >
                  <b>{count}</b>
                  {value === null ? V3.s_778fc8f9 : trackStatusLabel(value)}
                </a>
              );
            })}
          </div>
          <div className="row wrap">
            <Query hint={V3.s_e54e588d} v={query} set={setQuery} />
            <span className="muted nowrap">
              {V3.s_497064be}
              {filtered.length} {V3.s_bce2ef61}
            </span>
          </div>
          <Panel>
            {tracks.length === 0 ? (
              <Blank title={V3.s_a93516cd}>
                <LinkBtn
                  icon={<PlusOutlined />}
                  onClick={() => openTrackForm({ track: null, prefill: null })}
                >
                  {V3.s_aa59d54c}
                </LinkBtn>
              </Blank>
            ) : filtered.length === 0 ? (
              <Blank title={V3.s_a329b54c} />
            ) : (
              filtered.map((track) => (
                <div key={track.id} className="trackrow">
                  <div className="grow">
                    <b>{track.company}</b>
                    <small>
                      {track.title}
                      {track.applied_at ? (
                        <span className="mobileDate">
                          {" "}
                          · {track.applied_at} {V3.s_412a9d84}
                        </span>
                      ) : null}
                    </small>
                  </div>
                  <Tag bordered={false} color={trackStatusColor(track.status)}>
                    {trackStatusLabel(track.status)}
                  </Tag>
                  <span className="trackdate">
                    <small>{V3.s_994db55b}</small>
                    {track.applied_at || "—"}
                  </span>
                  <div className="grow">
                    <small>
                      {V3.s_a1abeb59}
                      {track.next_action_date || V3.s_1f9662f1}
                    </small>
                    {track.next_action || V3.s_40b6c73b}
                  </div>
                  <div className="row">
                    <Select
                      className="trackPick"
                      aria-label={V3.s_69d14924}
                      value={track.status}
                      options={STATUS_OPTIONS}
                      loading={busyId === track.id}
                      disabled={busyId !== null}
                      popupMatchSelectWidth={false}
                      onChange={(value: string) => void changeStatus(track, value)}
                    />
                    <Ico
                      title={V3.s_10ee4dce}
                      onClick={() => openTrackForm({ track, prefill: null })}
                    >
                      <EditOutlined />
                    </Ico>
                  </div>
                </div>
              ))
            )}
          </Panel>
        </>
      )}

      {trackForm && data ? (
        <TrackFormDrawer
          track={trackForm.track}
          prefill={trackForm.prefill}
          jobs={data.jobs}
          resumes={data.resumes}
          onClose={() => setTrackForm(null)}
          onDone={closeAndRefresh}
        />
      ) : null}

      {editingReminder && data ? (
        <ReminderFormDrawer
          reminder={
            editingReminder.id === null
              ? null
              : (data.reminders.find((item) => item.id === editingReminder.id) ?? null)
          }
          tracks={data.tracks}
          jobs={data.jobs}
          onClose={() => setEditingReminder(null)}
          onDone={closeAndRefresh}
        />
      ) : null}
    </>
  );
}
