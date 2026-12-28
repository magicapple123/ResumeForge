// SPDX-License-Identifier: Apache-2.0
/** Protocol value to message-key tables for the browser tracker (no localized strings here). */
import type { MessageKey } from "../../../i18n";
import type { ReminderKind } from "../../../types/reminder";
import { TRACK_STATUS_COLORS, type TrackChannel, type TrackStatus } from "../../../types/tracker";
import {
  isReminderKind,
  isTrackChannel,
  isTrackStatus,
  type ReminderDisplayState,
} from "./trackerUtils";

export type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

export const TRACK_STATUS_LABEL_KEYS: Record<TrackStatus, MessageKey> = {
  applied: "browserTracker.status.applied",
  screening: "browserTracker.status.screening",
  assessment: "browserTracker.status.assessment",
  interview: "browserTracker.status.interview",
  offer: "browserTracker.status.offer",
  rejected: "browserTracker.status.rejected",
  unknown: "browserTracker.status.unknown",
};

export const TRACK_CHANNEL_LABEL_KEYS: Record<TrackChannel, MessageKey> = {
  unknown: "browserTracker.channel.unknown",
  referral: "browserTracker.channel.referral",
  official_website: "browserTracker.channel.official_website",
  job_platform: "browserTracker.channel.job_platform",
  headhunter: "browserTracker.channel.headhunter",
  other: "browserTracker.channel.other",
};

export const REMINDER_KIND_LABEL_KEYS: Record<ReminderKind, MessageKey> = {
  interview: "browserTracker.reminder.kind.interview",
  assessment_deadline: "browserTracker.reminder.kind.assessment_deadline",
  hr_reply: "browserTracker.reminder.kind.hr_reply",
  other: "browserTracker.reminder.kind.other",
};

export const REMINDER_STATE_KEYS: Record<ReminderDisplayState, MessageKey> = {
  overdue: "browserTracker.reminder.state.overdue",
  soon: "browserTracker.reminder.state.soon",
  upcoming: "browserTracker.reminder.state.upcoming",
  completed: "browserTracker.reminder.state.completed",
};

export const REMINDER_STATE_COLORS: Record<ReminderDisplayState, string> = {
  overdue: "red",
  soon: "orange",
  upcoming: "blue",
  completed: "green",
};

export const REMINDER_OCCURRENCE_KEYS: Record<string, MessageKey> = {
  pending: "browserTracker.reminder.occurrence.pending",
  done: "browserTracker.reminder.occurrence.done",
  skipped: "browserTracker.reminder.occurrence.skipped",
  none: "browserTracker.reminder.occurrence.none",
};

export function trackStatusLabel(t: Translate, status: string): string {
  if (isTrackStatus(status)) return t(TRACK_STATUS_LABEL_KEYS[status]);
  return status || t("browserTracker.status.unknown");
}

export function trackStatusColor(status: string): string {
  return isTrackStatus(status) ? TRACK_STATUS_COLORS[status] : "default";
}

export function channelLabel(t: Translate, channel: string): string {
  if (isTrackChannel(channel)) return t(TRACK_CHANNEL_LABEL_KEYS[channel]);
  return channel || t("browserTracker.channel.unknown");
}

export function reminderKindLabel(t: Translate, kind: string): string {
  if (isReminderKind(kind)) return t(REMINDER_KIND_LABEL_KEYS[kind]);
  return kind || t("browserTracker.reminder.kind.other");
}

export function reminderStateLabel(t: Translate, state: ReminderDisplayState): string {
  return t(REMINDER_STATE_KEYS[state]);
}

export function occurrenceLabel(t: Translate, occurrenceStatus: string | null): string {
  const key = occurrenceStatus
    ? (REMINDER_OCCURRENCE_KEYS[occurrenceStatus] ?? REMINDER_OCCURRENCE_KEYS.none)
    : REMINDER_OCCURRENCE_KEYS.none;
  return t(key);
}

/** Event source: browser writes `manual`; imported desktop rows use `user` / `system`. */
export function eventSourceLabel(t: Translate, source: string): string {
  if (source === "manual" || source === "user") return t("browserTracker.history.source.manual");
  if (source === "system") return t("browserTracker.history.source.system");
  return t("browserTracker.history.source.unknown", { source: source || "?" });
}

/** Shared option labels for select controls and linked-entity rows. */
export function jobOptionLabel(
  t: Translate,
  job: { id: number; title: string; company: string },
): string {
  const title = (job.title ?? "").trim();
  const company = (job.company ?? "").trim();
  if (company && title) return `${company} \u00b7 ${title}`;
  return title || company || t("browserTracker.option.jobUntitled", { id: job.id });
}

export function resumeOptionLabel(
  t: Translate,
  resume: { id: number; title: string; company: string },
): string {
  const title = (resume.title ?? "").trim();
  return (
    title ||
    (resume.company ?? "").trim() ||
    t("browserTracker.option.resumeUntitled", { id: resume.id })
  );
}

export function trackOptionLabel(t: Translate, track: { company: string; title: string }): string {
  const company = (track.company ?? "").trim() || t("browserTracker.fallback.company");
  const title = (track.title ?? "").trim() || t("browserTracker.fallback.title");
  return `${company} \u00b7 ${title}`;
}
