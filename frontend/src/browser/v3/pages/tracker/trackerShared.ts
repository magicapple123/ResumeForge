// SPDX-License-Identifier: Apache-2.0
import { V3 } from "../../../../i18n/messages/browser/v3/browserV3";
/** Shared labels and date helpers for the v3 tracker (tracks + reminders). */
import type { ReminderKind } from "../../../../types/reminder";
import type { TrackChannel, TrackStatus } from "../../../../types/tracker";
import type { JobOption, ResumeOption, TrackRow } from "../../../features/tracker/repository";
import type { ReminderRow } from "../../../features/tracker/reminderRepository";
import {
  isReminderKind,
  isTrackStatus,
  parseUtcStamp,
} from "../../../features/tracker/trackerUtils";

export const TRACK_STATUS_LABELS: Record<TrackStatus, string> = {
  applied: V3.s_a6d18436,
  screening: V3.s_c816fb25,
  assessment: V3.s_8ef9d511,
  interview: V3.s_cd219d41,
  offer: V3.s_32d8ce01,
  rejected: V3.s_20391328,
  unknown: V3.s_27b5842c,
};

export const TRACK_STATUS_COLORS: Record<TrackStatus, string> = {
  applied: "blue",
  screening: "cyan",
  assessment: "cyan",
  interview: "purple",
  offer: "green",
  rejected: "default",
  unknown: "gold",
};

export const CHANNEL_LABELS: Record<TrackChannel, string> = {
  unknown: V3.s_d9c32a4c,
  referral: V3.s_c380777a,
  official_website: V3.s_7c67482f,
  job_platform: V3.s_891f479c,
  headhunter: V3.s_9fb4cd7a,
  other: V3.s_1a26edf9,
};

export const REMINDER_KIND_OPTIONS: { value: ReminderKind; label: string; color: string }[] = [
  { value: "interview", label: V3.s_ba913dc3, color: "blue" },
  { value: "assessment_deadline", label: V3.s_8450d38f, color: "purple" },
  { value: "hr_reply", label: V3.s_0a96a4a2, color: "cyan" },
  { value: "other", label: V3.s_1a26edf9, color: "default" },
];

export function trackStatusLabel(status: string): string {
  return isTrackStatus(status) ? TRACK_STATUS_LABELS[status] : status || V3.s_27b5842c;
}

export function trackStatusColor(status: string): string {
  return isTrackStatus(status) ? TRACK_STATUS_COLORS[status] : "default";
}

export function reminderKindMeta(kind: string): {
  value: ReminderKind;
  label: string;
  color: string;
} {
  const found = REMINDER_KIND_OPTIONS.find((item) => item.value === kind);
  if (found) return found;
  if (isReminderKind(kind)) return { value: kind, label: kind, color: "default" };
  return REMINDER_KIND_OPTIONS[REMINDER_KIND_OPTIONS.length - 1];
}

export function jobLabel(job: Pick<JobOption, "id" | "title" | "company">): string {
  const parts = [job.company.trim(), job.title.trim()].filter(Boolean);
  return parts.join(" · ") || V3.t_f06cbb52(job.id);
}

export function resumeLabel(resume: Pick<ResumeOption, "id" | "title">): string {
  return resume.title.trim() || V3.t_f198f1ea(resume.id);
}

export function trackLabel(track: Pick<TrackRow, "company" | "title">): string {
  return [track.company.trim(), track.title.trim()].filter(Boolean).join(" · ") || V3.s_89adbb59;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export interface LocalStampParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** Local calendar day `YYYY-MM-DD`. */
  key: string;
  /** Local `HH:mm`. */
  clock: string;
}

/** Convert a stored UTC stamp (naive SQLAlchemy UTC) to local calendar parts. */
export function localParts(stamp: string): LocalStampParts | null {
  const date = parseUtcStamp(stamp);
  if (!date) return null;
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hour = date.getHours();
  const minute = date.getMinutes();
  return {
    year,
    month,
    day,
    hour,
    minute,
    key: `${year}-${pad2(month)}-${pad2(day)}`,
    clock: `${pad2(hour)}:${pad2(minute)}`,
  };
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Today / tomorrow / MM/DD label for the reminder date block. */
export function reminderDayLabel(key: string, now: Date = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  if (key === dayKey(today)) return V3.s_17e83cc2;
  if (key === dayKey(tomorrow)) return V3.s_b76ce230;
  const parts = key.split("-");
  return `${parts[1] ?? ""}/${parts[2] ?? ""}`;
}

/** Sort reminders by local time ascending (stored UTC stamps parse cleanly). */
export function sortReminders(reminders: readonly ReminderRow[]): ReminderRow[] {
  return [...reminders].sort((left, right) => {
    const a = parseUtcStamp(left.remind_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const b = parseUtcStamp(right.remind_at)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return a - b || left.id - right.id;
  });
}
