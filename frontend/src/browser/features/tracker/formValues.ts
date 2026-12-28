// SPDX-License-Identifier: Apache-2.0
/** Defaults and row-to-form mapping for the browser tracker forms. */
import type { ReminderKind } from "../../../types/reminder";
import type { TrackChannel, TrackStatus } from "../../../types/tracker";
import {
  formatLocalInputFromDate,
  isReminderKind,
  isTrackChannel,
  isTrackStatus,
  utcStampToLocalInput,
} from "./trackerUtils";

export interface TrackFormValues {
  company: string;
  title: string;
  status: TrackStatus;
  stage_note: string;
  applied_at: string;
  status_date: string;
  next_action: string;
  next_action_date: string;
  channel: TrackChannel;
  link: string;
  note: string;
  job_id: number | null;
  resume_id: number | null;
  resume_title: string;
}

export interface TrackFormSource {
  company: string;
  title: string;
  status: string;
  stage_note: string;
  applied_at: string;
  status_date: string;
  next_action: string;
  next_action_date: string;
  channel: string;
  link: string;
  note: string;
  job_id: number | null;
  resume_id: number | null;
  resume_title: string;
}

export interface ReminderFormValues {
  title: string;
  remind_at_local: string;
  kind: ReminderKind;
  note: string;
  track_id: number | null;
  job_id: number | null;
  resume_id: number | null;
}

export interface ReminderFormSource {
  title: string;
  remind_at: string;
  kind: string;
  note: string;
  track_id: number | null;
  job_id: number | null;
  resume_id: number | null;
}

export function emptyTrackFormValues(): TrackFormValues {
  return {
    company: "",
    title: "",
    status: "applied",
    stage_note: "",
    applied_at: "",
    status_date: "",
    next_action: "",
    next_action_date: "",
    channel: "unknown",
    link: "",
    note: "",
    job_id: null,
    resume_id: null,
    resume_title: "",
  };
}

export function trackToFormValues(track: TrackFormSource): TrackFormValues {
  return {
    company: track.company ?? "",
    title: track.title ?? "",
    status: isTrackStatus(track.status) ? track.status : "unknown",
    stage_note: track.stage_note ?? "",
    applied_at: track.applied_at ?? "",
    status_date: track.status_date ?? "",
    next_action: track.next_action ?? "",
    next_action_date: track.next_action_date ?? "",
    channel: isTrackChannel(track.channel) ? track.channel : "unknown",
    link: track.link ?? "",
    note: track.note ?? "",
    job_id: typeof track.job_id === "number" ? track.job_id : null,
    resume_id: typeof track.resume_id === "number" ? track.resume_id : null,
    resume_title: track.resume_title ?? "",
  };
}

/** New reminders default to one hour from now, minute precision, in local time. */
export function emptyReminderFormValues(now: Date = new Date()): ReminderFormValues {
  return {
    title: "",
    remind_at_local: formatLocalInputFromDate(new Date(now.getTime() + 60 * 60 * 1000)),
    kind: "other",
    note: "",
    track_id: null,
    job_id: null,
    resume_id: null,
  };
}

export function reminderToFormValues(reminder: ReminderFormSource): ReminderFormValues {
  return {
    title: reminder.title ?? "",
    remind_at_local: utcStampToLocalInput(reminder.remind_at ?? ""),
    kind: isReminderKind(reminder.kind) ? reminder.kind : "other",
    note: reminder.note ?? "",
    track_id: typeof reminder.track_id === "number" ? reminder.track_id : null,
    job_id: typeof reminder.job_id === "number" ? reminder.job_id : null,
    resume_id: typeof reminder.resume_id === "number" ? reminder.resume_id : null,
  };
}
