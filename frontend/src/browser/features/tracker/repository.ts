// SPDX-License-Identifier: Apache-2.0
/** SQL access for application_track, status events and linked job/resume options. */
import type { BrowserDatabasePort, DbSession } from "../../platform/contracts";
import type { TrackChannel, TrackStatus } from "../../../types/tracker";
import { formatUtcStamp, normalizeTrackKey, todayLocalStamp } from "./trackerUtils";

/** Only the read/write surface the repository needs; a full BrowserPlatform db satisfies it. */
export type TrackerDatabase = Pick<BrowserDatabasePort, "all" | "get" | "run" | "mutate">;

/** Desktop event sources are user/system; browser manual writes use `manual` (shown as manual). */
export const MANUAL_EVENT_SOURCE = "manual";

const TRACK_COLUMNS =
  "id, company, title, status, stage_note, applied_at, status_date, next_action, next_action_date, note, evidence, job_id, resume_id, resume_title, channel, link, source, created_at, updated_at, deleted_at";

export interface TrackRow {
  id: number;
  company: string;
  title: string;
  status: string;
  stage_note: string;
  applied_at: string;
  status_date: string;
  next_action: string;
  next_action_date: string;
  note: string;
  evidence: string;
  job_id: number | null;
  resume_id: number | null;
  resume_title: string;
  channel: string;
  link: string;
  source: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface TrackInput {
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

export interface TrackEventRow {
  id: number;
  track_id: number;
  event_at: string;
  status_date: string;
  source: string;
  user_confirmed: boolean;
  from_status: string;
  to_status: string;
}

export interface JobOption {
  id: number;
  title: string;
  company: string;
}

export interface ResumeOption {
  id: number;
  title: string;
  company: string;
  job_title: string;
}

/** A live record with the same normalized company + role already exists. */
export class TrackDuplicateError extends Error {
  readonly existingId: number;
  readonly existingDeleted: boolean;

  constructor(existingId: number, existingDeleted: boolean) {
    super(`duplicate application track: ${existingId}`);
    this.name = "TrackDuplicateError";
    this.existingId = existingId;
    this.existingDeleted = existingDeleted;
  }
}

export class TrackInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrackInputError";
  }
}

export class TrackNotFoundError extends Error {
  constructor(trackId: number) {
    super(`application track not found: ${trackId}`);
    this.name = "TrackNotFoundError";
  }
}

function cleanText(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function cleanTrackInput(input: TrackInput): TrackInput {
  return {
    ...input,
    company: cleanText(input.company),
    title: cleanText(input.title),
    status: input.status,
    stage_note: cleanText(input.stage_note),
    applied_at: cleanText(input.applied_at),
    status_date: cleanText(input.status_date),
    next_action: cleanText(input.next_action),
    next_action_date: cleanText(input.next_action_date),
    link: cleanText(input.link),
    note: cleanText(input.note),
    resume_title: cleanText(input.resume_title),
    job_id: input.job_id ?? null,
    resume_id: input.resume_id ?? null,
  };
}

export function trackKeys(
  company: string,
  title: string,
): { companyKey: string; titleKey: string } {
  return { companyKey: normalizeTrackKey(company), titleKey: normalizeTrackKey(title) };
}

async function assertUniqueTrack(
  tx: DbSession,
  companyKey: string,
  titleKey: string,
  excludeId: number | null,
): Promise<void> {
  const existing = await tx.get<{ id: number; deleted_at: string | null }>(
    "SELECT id, deleted_at FROM application_track WHERE company_key = ? AND title_key = ? LIMIT 1",
    [companyKey, titleKey],
  );
  if (existing && existing.id !== excludeId) {
    throw new TrackDuplicateError(existing.id, existing.deleted_at !== null);
  }
}

async function insertTrackEvent(
  tx: DbSession,
  trackId: number,
  eventAt: string,
  statusDate: string,
  fromStatus: string,
  toStatus: string,
): Promise<void> {
  await tx.run(
    "INSERT INTO application_track_event (track_id, event_at, status_date, source, user_confirmed, from_status, to_status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [trackId, eventAt, statusDate, MANUAL_EVENT_SOURCE, 1, fromStatus, toStatus],
  );
}

export async function listTracks(db: TrackerDatabase): Promise<TrackRow[]> {
  return db.all<TrackRow>(
    `SELECT ${TRACK_COLUMNS} FROM application_track WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC`,
  );
}

export async function listTrackEvents(
  db: TrackerDatabase,
  trackId: number,
): Promise<TrackEventRow[]> {
  const rows = await db.all<
    Omit<TrackEventRow, "user_confirmed"> & { user_confirmed: number | boolean }
  >(
    "SELECT id, track_id, event_at, status_date, source, user_confirmed, from_status, to_status FROM application_track_event WHERE track_id = ? ORDER BY event_at DESC, id DESC",
    [trackId],
  );
  return rows.map((row) => ({ ...row, user_confirmed: Number(row.user_confirmed) === 1 }));
}

export async function listJobOptions(db: TrackerDatabase): Promise<JobOption[]> {
  return db.all<JobOption>(
    "SELECT id, title, company FROM job WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
  );
}

export async function listResumeOptions(db: TrackerDatabase): Promise<ResumeOption[]> {
  return db.all<ResumeOption>(
    "SELECT id, title, company, job_title FROM resume_record WHERE deleted_at IS NULL AND COALESCE(draft, 0) = 0 ORDER BY updated_at DESC, id DESC",
  );
}

export async function createTrack(
  db: TrackerDatabase,
  rawInput: TrackInput,
  now: Date = new Date(),
): Promise<number> {
  const input = cleanTrackInput(rawInput);
  const { companyKey, titleKey } = trackKeys(input.company, input.title);
  if (!input.company || !input.title || !companyKey || !titleKey) {
    throw new TrackInputError("application company and title are required");
  }
  const stamp = formatUtcStamp(now);
  return db.mutate(async (tx) => {
    await assertUniqueTrack(tx, companyKey, titleKey, null);
    const inserted = await tx.run(
      "INSERT INTO application_track (company, title, company_key, title_key, status, stage_note, applied_at, status_date, next_action, next_action_date, note, evidence, job_id, resume_id, resume_title, channel, source, created_at, updated_at, deleted_at, link, external_resume_id, source_mail_message_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, 'manual', ?, ?, NULL, ?, NULL, NULL)",
      [
        input.company,
        input.title,
        companyKey,
        titleKey,
        input.status,
        input.stage_note,
        input.applied_at,
        input.status_date,
        input.next_action,
        input.next_action_date,
        input.note,
        input.job_id,
        input.resume_id,
        input.resume_title,
        input.channel,
        stamp,
        stamp,
        input.link,
      ],
    );
    const trackId = inserted.lastInsertRowid;
    await insertTrackEvent(tx, trackId, stamp, input.status_date, "", input.status);
    return trackId;
  });
}

export interface TrackUpdateResult {
  statusChanged: boolean;
  previousStatus: string;
}

export async function updateTrack(
  db: TrackerDatabase,
  trackId: number,
  rawInput: TrackInput,
  now: Date = new Date(),
): Promise<TrackUpdateResult> {
  const input = cleanTrackInput(rawInput);
  const { companyKey, titleKey } = trackKeys(input.company, input.title);
  if (!input.company || !input.title || !companyKey || !titleKey) {
    throw new TrackInputError("application company and title are required");
  }
  const stamp = formatUtcStamp(now);
  return db.mutate(async (tx) => {
    const existing = await tx.get<{ id: number; status: string }>(
      "SELECT id, status FROM application_track WHERE id = ? AND deleted_at IS NULL",
      [trackId],
    );
    if (!existing) throw new TrackNotFoundError(trackId);
    await assertUniqueTrack(tx, companyKey, titleKey, trackId);
    const statusChanged = existing.status !== input.status;
    const nextStatusDate =
      statusChanged && !input.status_date ? todayLocalStamp(now) : input.status_date;
    await tx.run(
      "UPDATE application_track SET company = ?, title = ?, company_key = ?, title_key = ?, status = ?, stage_note = ?, applied_at = ?, status_date = ?, next_action = ?, next_action_date = ?, note = ?, job_id = ?, resume_id = ?, resume_title = ?, channel = ?, link = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [
        input.company,
        input.title,
        companyKey,
        titleKey,
        input.status,
        input.stage_note,
        input.applied_at,
        nextStatusDate,
        input.next_action,
        input.next_action_date,
        input.note,
        input.job_id,
        input.resume_id,
        input.resume_title,
        input.channel,
        input.link,
        stamp,
        trackId,
      ],
    );
    if (statusChanged) {
      await insertTrackEvent(tx, trackId, stamp, nextStatusDate, existing.status, input.status);
    }
    return { statusChanged, previousStatus: existing.status };
  });
}

/** Quick status change: touches only status / status_date / updated_at and appends an event. */
export async function quickChangeTrackStatus(
  db: TrackerDatabase,
  trackId: number,
  nextStatus: TrackStatus,
  now: Date = new Date(),
): Promise<{ changed: boolean }> {
  const statusDate = todayLocalStamp(now);
  const stamp = formatUtcStamp(now);
  return db.mutate(async (tx) => {
    const existing = await tx.get<{ id: number; status: string }>(
      "SELECT id, status FROM application_track WHERE id = ? AND deleted_at IS NULL",
      [trackId],
    );
    if (!existing) throw new TrackNotFoundError(trackId);
    if (existing.status === nextStatus) return { changed: false };
    await tx.run(
      "UPDATE application_track SET status = ?, status_date = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
      [nextStatus, statusDate, stamp, trackId],
    );
    await insertTrackEvent(tx, trackId, stamp, statusDate, existing.status, nextStatus);
    return { changed: true };
  });
}

/** Hard delete: events cascade, linked reminders keep their row with track_id set to NULL. */
export async function deleteTrack(db: TrackerDatabase, trackId: number): Promise<boolean> {
  return db.mutate(async (tx) => {
    const result = await tx.run("DELETE FROM application_track WHERE id = ?", [trackId]);
    return result.changes > 0;
  });
}
