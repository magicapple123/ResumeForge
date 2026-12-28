// SPDX-License-Identifier: Apache-2.0
/** Local-data adapter for the shared desktop home components. */
import type { ActivationStage } from "../../../features/activation/useActivationProgress";
import type { MessageKey, MessageParams } from "../../../i18n";
import type { HomeLatestStats } from "../../../pages/home/LatestCards";
import type { HomeStatsSummary } from "../../../pages/home/StatsCards";
import type { SearchHit, SearchResult } from "../../../types";
import type {
  Reminder,
  ReminderStatus,
  ReminderUpcoming,
  ReminderUrgency,
} from "../../../types/reminder";
import type { BrowserPlatform } from "../../platform/contracts";
import { parseSqlUtc } from "../../ui/format";
import { searchAll } from "../search/searchRepository";

interface JobHomeRow {
  id: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  status: string;
  created_at: string;
}

interface ResumeHomeRow {
  id: number;
  title: string;
  job_id: number | null;
  job_title: string;
  company: string;
  created_at: string;
}

interface TrackHomeRow {
  id: number;
  company: string;
  title: string;
  status: string;
  next_action: string;
  next_action_date: string;
  applied_at: string;
  updated_at: string;
  job_id: number | null;
}

interface ReminderHomeRow {
  id: number;
  title: string;
  remind_at: string;
  kind: string;
  status: string;
  track_id: number | null;
  job_id: number | null;
  resume_id: number | null;
  note: string;
  recurrence: string;
  recurrence_until: string | null;
  created_at: string;
  updated_at: string;
}

interface ProfileHomeRow {
  values: string | Record<string, string> | null;
}

export interface BrowserHomeSnapshot {
  stats: HomeStatsSummary;
  latest: HomeLatestStats;
  reminders: ReminderUpcoming[];
  reminderRows: Reminder[];
  profileReady: boolean;
  trackCount: number;
  overdueReminderCount: number;
}

function normalizeUtcIso(value: string): string {
  const text = (value ?? "").trim();
  if (!text) return text;
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  return hasTimezone ? text : `${text.replace(" ", "T")}Z`;
}

function mapReminder(
  row: ReminderHomeRow,
  now: Date,
): { upcoming: ReminderUpcoming; base: Reminder } {
  const remindAt = normalizeUtcIso(row.remind_at);
  const due = parseSqlUtc(remindAt);
  const diffMs = due.getTime() - now.getTime();
  // Mirror the desktop backend's day countdown: ceil for future timestamps (so a reminder
  // 30 hours away reads as "2 days"), floor for overdue ones (never "today" when late).
  const daysUntil = Number.isFinite(diffMs)
    ? diffMs < 0
      ? Math.min(-1, Math.floor(diffMs / 86_400_000))
      : Math.ceil(diffMs / 86_400_000)
    : 0;
  const overdueMinutes = diffMs < 0 ? Math.max(1, Math.round(-diffMs / 60_000)) : 0;
  let urgency: ReminderUrgency = "later";
  if (diffMs < 0) urgency = "overdue";
  else if (daysUntil <= 1) urgency = "soon";
  else if (daysUntil <= 3) urgency = "upcoming";
  const base: Reminder = {
    id: row.id,
    title: row.title,
    remind_at: remindAt,
    kind: row.kind,
    status: row.status as ReminderStatus,
    recurrence: row.recurrence as Reminder["recurrence"],
    recurrence_until: row.recurrence_until,
    track_id: row.track_id,
    job_id: row.job_id,
    resume_id: row.resume_id,
    note: row.note,
    created_at: normalizeUtcIso(row.created_at),
    updated_at: normalizeUtcIso(row.updated_at),
  };
  return {
    base,
    upcoming: {
      ...base,
      urgency,
      days_until: daysUntil,
      overdue_minutes: overdueMinutes,
      due_label: "",
    },
  };
}

function readProfileFacts(row: ProfileHomeRow | undefined): boolean {
  if (!row) return false;
  let values: Record<string, string>;
  try {
    values =
      typeof row.values === "string"
        ? (JSON.parse(row.values) as Record<string, string>)
        : (row.values ?? {});
  } catch {
    return false;
  }
  const name = String(values["basic_info.name"] ?? "").trim();
  const phone = String(values["basic_info.phone"] ?? "").trim();
  const email = String(values["basic_info.email"] ?? "").trim();
  return name.length > 0 && (phone.length > 0 || email.length > 0);
}

export async function loadBrowserHomeSnapshot(
  platform: BrowserPlatform,
  now: Date = new Date(),
): Promise<BrowserHomeSnapshot> {
  const [jobs, resumes, tracks, reminderRows, profileRow] = await Promise.all([
    platform.db.all<JobHomeRow>(
      "SELECT id, title, company, location, salary, status, created_at FROM job WHERE deleted_at IS NULL AND COALESCE(queue_only, 0) = 0 ORDER BY created_at DESC, id DESC",
    ),
    platform.db.all<ResumeHomeRow>(
      "SELECT id, title, job_id, job_title, company, created_at FROM resume_record WHERE deleted_at IS NULL AND COALESCE(draft, 0) = 0 ORDER BY created_at DESC, id DESC",
    ),
    platform.db.all<TrackHomeRow>(
      "SELECT id, company, title, status, next_action, next_action_date, applied_at, updated_at, job_id FROM application_track WHERE deleted_at IS NULL ORDER BY updated_at DESC, id DESC",
    ),
    platform.db.all<ReminderHomeRow>(
      "SELECT id, title, remind_at, kind, status, track_id, job_id, resume_id, note, recurrence, recurrence_until, created_at, updated_at FROM reminder WHERE deleted_at IS NULL ORDER BY remind_at ASC, id ASC",
    ),
    platform.db.get<ProfileHomeRow>(
      "SELECT \"values\" FROM profile_entry WHERE deleted_at IS NULL AND section_key = 'basic_info' LIMIT 1",
    ),
  ]);

  const allMapped = reminderRows
    .map((row) => mapReminder(row, now))
    .sort((left, right) => left.base.remind_at.localeCompare(right.base.remind_at));
  const mappedReminders = allMapped.filter((item) => item.base.status === "active");
  const upcoming = mappedReminders.slice(0, 8).map((item) => item.upcoming);

  const latest: HomeLatestStats = {
    latest_jobs: jobs.slice(0, 5).map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company,
      created_at: normalizeUtcIso(job.created_at),
    })),
    latest_resumes: resumes.slice(0, 5).map((resume) => ({
      id: resume.id,
      title: resume.title,
      created_at: normalizeUtcIso(resume.created_at),
    })),
    latest_applications: tracks.slice(0, 5).map((track) => ({
      id: track.id,
      job_title: track.title,
      company: track.company,
      status: track.status,
      updated_at: normalizeUtcIso(track.updated_at),
    })),
  };

  return {
    stats: {
      job_count: jobs.length,
      open_job_count: jobs.filter((job) => job.status === "开放中").length, // i18n-ok: protocol value from the desktop schema
      resume_count: resumes.length,
    },
    latest,
    reminders: upcoming,
    reminderRows: allMapped.map((item) => item.base),
    profileReady: readProfileFacts(profileRow),
    trackCount: tracks.length,
    overdueReminderCount: mappedReminders.filter((item) => item.upcoming.urgency === "overdue")
      .length,
  };
}

type Translate = (key: MessageKey, params?: MessageParams) => string;

export function buildBrowserActivationStages(
  snapshot: BrowserHomeSnapshot,
  hasBackup: boolean,
  t: Translate,
): { stages: ActivationStage[]; showFirstDelivery: boolean } {
  const { stats, profileReady, trackCount } = snapshot;
  const factsDone = profileReady || stats.resume_count > 0;
  const targetDone =
    stats.job_count > 0 && (snapshot.latest.latest_resumes.length > 0 || trackCount > 0);
  const deliverDone = trackCount > 0 || hasBackup;
  const stages: ActivationStage[] = [
    {
      key: "facts",
      title: t("activationUi.facts.title"),
      description: t("activationUi.facts.description"),
      done: factsDone,
      cta: factsDone
        ? undefined
        : {
            label: t("activationUi.facts.cta.label"),
            hint: t(
              profileReady
                ? "activationUi.facts.cta.hintReady"
                : "activationUi.facts.cta.hintMissing",
            ),
            path: "/profile",
          },
    },
    {
      key: "target",
      title: t("activationUi.target.title"),
      description: t("activationUi.target.description"),
      done: targetDone,
      cta: targetDone
        ? undefined
        : stats.job_count === 0
          ? {
              label: t("activationUi.target.cta.labelNoJobs"),
              hint: t("activationUi.target.cta.hintNoJobs"),
              path: "/jobs",
            }
          : {
              label: t("activationUi.target.cta.labelWithJob"),
              hint: t("activationUi.target.cta.hintWithJob"),
              path: "/resumes",
            },
    },
    {
      key: "deliver",
      title: t("browserHome.activation.deliver.title"),
      description: t("browserHome.activation.deliver.description"),
      done: deliverDone,
      progress: hasBackup
        ? t("browserHome.activation.deliver.progressBackup")
        : trackCount > 0
          ? t("browserHome.activation.deliver.progressTracked", { count: trackCount })
          : t("browserHome.activation.deliver.progressEmpty"),
      cta: deliverDone
        ? undefined
        : {
            label: t("browserHome.activation.deliver.ctaLabel"),
            hint: t("browserHome.activation.deliver.ctaHint"),
            path: "/tracker?tab=reminders",
          },
    },
  ];
  return {
    stages,
    showFirstDelivery: stats.resume_count === 0 && trackCount === 0,
  };
}

export function buildBrowserTodos(
  snapshot: BrowserHomeSnapshot,
  t: Translate,
): { key: string; text: string; hint: string; path: string }[] {
  const todos: { key: string; text: string; hint: string; path: string }[] = [];
  if (!snapshot.profileReady) {
    todos.push({
      key: "profile",
      text: t("browserHome.todo.profile.text"),
      hint: t("browserHome.todo.profile.hint"),
      path: "/profile",
    });
  }
  if (snapshot.overdueReminderCount > 0) {
    todos.push({
      key: "reminders",
      text: t("browserHome.todo.reminders.text", { count: snapshot.overdueReminderCount }),
      hint: t("browserHome.todo.reminders.hint"),
      path: "/tracker?tab=reminders",
    });
  }
  return todos;
}

/** Map browser local search hits into the shared desktop home SearchCard's result shape. */
export async function searchBrowserHome(
  platform: BrowserPlatform,
  keyword: string,
): Promise<SearchResult> {
  const response = await searchAll(platform, keyword);
  const groups = new Map(response.groups.map((group) => [group.kind, group] as const));
  const jobs = await Promise.all(
    (groups.get("job")?.items ?? []).map(async (item) => {
      const row = await platform.db.get<{ company: string; location: string; salary: string }>(
        "SELECT company, location, salary FROM job WHERE id = ?",
        [item.id],
      );
      return {
        id: item.id,
        title: item.title,
        company: row?.company ?? "",
        location: row?.location ?? "",
        salary: row?.salary ?? "",
      };
    }),
  );
  const resumes = await Promise.all(
    (groups.get("resume")?.items ?? []).map(async (item) => {
      const row = await platform.db.get<{ job_title: string; created_at: string }>(
        "SELECT job_title, created_at FROM resume_record WHERE id = ?",
        [item.id],
      );
      return {
        id: item.id,
        title: item.title,
        job_title: row?.job_title ?? "",
        created_at: row?.created_at ? normalizeUtcIso(row.created_at) : "",
      };
    }),
  );
  const more: SearchHit[] = [];
  for (const group of response.groups) {
    for (const item of group.items) {
      if (group.kind === "job" || group.kind === "resume") continue;
      const type: SearchHit["type"] =
        group.kind === "profile"
          ? "profile"
          : group.kind === "tracker"
            ? "reminder"
            : group.kind === "material"
              ? "material"
              : "experience";
      more.push({ type, id: item.id, title: item.title, subtitle: item.summary, path: item.href });
    }
  }
  return {
    jobs: jobs as unknown as SearchResult["jobs"],
    resumes: resumes as unknown as SearchResult["resumes"],
    more,
  };
}

export type { Reminder };
