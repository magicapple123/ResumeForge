// SPDX-License-Identifier: Apache-2.0
/** 求职路线图只读的近期记录与阶段建议。 */
import { getAnalyticsDashboard } from "../../api/analytics";
import { listFavoriteJobs } from "../../api/jobs";
import { getStats } from "../../api/search";
import { getProfile } from "../../api/profile";
import { listInterviews } from "../../api/interview";
import { listKnowledgePage } from "../../api/knowledge";
import { listUpcomingReminders } from "../../api/reminders";
import { t, type MessageKey } from "../../i18n";
import { buildDeepLink } from "../../utils/deepLinks";
import { formatDateTime } from "../../utils/format";

type RoadmapStats = Awaited<ReturnType<typeof getStats>>;
type RoadmapProfile = Awaited<ReturnType<typeof getProfile>>;
type RoadmapReminders = Awaited<ReturnType<typeof listUpcomingReminders>>;
type RoadmapInterviews = Awaited<ReturnType<typeof listInterviews>>;
type RoadmapKnowledge = Awaited<ReturnType<typeof listKnowledgePage>>;
type RoadmapFavorites = Awaited<ReturnType<typeof listFavoriteJobs>>;
type RoadmapAnalytics = Awaited<ReturnType<typeof getAnalyticsDashboard>>;

export interface RoadmapData {
  stats?: RoadmapStats;
  profile?: RoadmapProfile;
  reminders: RoadmapReminders;
  interviews: RoadmapInterviews;
  knowledge?: RoadmapKnowledge;
  favorites?: RoadmapFavorites;
  analytics?: RoadmapAnalytics;
  hasError: boolean;
}

export interface RoadmapRecord {
  labelKey: MessageKey;
  title: string;
  detail: string;
  path: string;
  actionKey: MessageKey;
}

export interface StagePrompt {
  captionKey: MessageKey;
  labelKey?: MessageKey;
  titleKey: MessageKey;
  detailKey: MessageKey;
  actionKey: MessageKey;
  path: string;
}

export const FIRST_STEP_PROMPTS: readonly StagePrompt[] = [
  {
    captionKey: "userGuideFlow.roadmap.start1.caption",
    labelKey: "userGuideFlow.roadmap.start1.label",
    titleKey: "userGuideFlow.roadmap.start1.title",
    detailKey: "userGuideFlow.roadmap.start1.detail",
    actionKey: "userGuideFlow.roadmap.start1.action",
    path: "/profile",
  },
  {
    captionKey: "userGuideFlow.roadmap.start2.caption",
    titleKey: "userGuideFlow.roadmap.start2.title",
    detailKey: "userGuideFlow.roadmap.start2.detail",
    actionKey: "userGuideFlow.roadmap.start2.action",
    path: "/jobs",
  },
  {
    captionKey: "userGuideFlow.roadmap.start3.caption",
    titleKey: "userGuideFlow.roadmap.start3.title",
    detailKey: "userGuideFlow.roadmap.start3.detail",
    actionKey: "userGuideFlow.roadmap.start3.action",
    path: "/resumes?create=1",
  },
  {
    captionKey: "userGuideFlow.roadmap.start4.caption",
    titleKey: "userGuideFlow.roadmap.start4.title",
    detailKey: "userGuideFlow.roadmap.start4.detail",
    actionKey: "userGuideFlow.roadmap.start4.action",
    path: "/apply",
  },
  {
    captionKey: "userGuideFlow.roadmap.start5.caption",
    titleKey: "userGuideFlow.roadmap.start5.title",
    detailKey: "userGuideFlow.roadmap.start5.detail",
    actionKey: "userGuideFlow.roadmap.start5.action",
    path: "/tracker?create_reminder=1",
  },
  {
    captionKey: "userGuideFlow.roadmap.start6.caption",
    titleKey: "userGuideFlow.roadmap.start6.title",
    detailKey: "userGuideFlow.roadmap.start6.detail",
    actionKey: "userGuideFlow.roadmap.start6.action",
    path: "/interview?tab=bank",
  },
  {
    captionKey: "userGuideFlow.roadmap.start7.caption",
    titleKey: "userGuideFlow.roadmap.start7.title",
    detailKey: "userGuideFlow.roadmap.start7.detail",
    actionKey: "userGuideFlow.roadmap.start7.action",
    path: "/knowledge?create=1",
  },
];

export async function fetchRoadmapData(): Promise<RoadmapData> {
  const results = await Promise.allSettled([
    getStats(),
    getProfile(),
    listUpcomingReminders(10),
    listInterviews(10),
    listKnowledgePage({}, 1, 1),
    listFavoriteJobs({ sort: "favorited_desc", page: 1, page_size: 1 }),
    getAnalyticsDashboard(1),
  ]);
  const [
    statsResult,
    profileResult,
    remindersResult,
    interviewsResult,
    knowledgeResult,
    favoritesResult,
    analyticsResult,
  ] = results;

  return {
    stats: statsResult.status === "fulfilled" ? statsResult.value : undefined,
    profile: profileResult.status === "fulfilled" ? profileResult.value : undefined,
    reminders: remindersResult.status === "fulfilled" ? remindersResult.value : [],
    interviews: interviewsResult.status === "fulfilled" ? interviewsResult.value : [],
    knowledge: knowledgeResult.status === "fulfilled" ? knowledgeResult.value : undefined,
    favorites: favoritesResult.status === "fulfilled" ? favoritesResult.value : undefined,
    analytics: analyticsResult.status === "fulfilled" ? analyticsResult.value : undefined,
    hasError: results.some((result) => result.status === "rejected"),
  };
}

function profileRecordCount(profile?: RoadmapProfile): number {
  if (!profile) return 0;
  return (
    [
      profile.name,
      profile.phone,
      profile.email,
      profile.city,
      profile.target_city,
      profile.job_intent,
      profile.summary,
    ].filter((value) => value.trim()).length +
    (profile.educations?.length ?? 0) +
    (profile.experiences?.length ?? 0) +
    (profile.campus_experiences?.length ?? 0) +
    (profile.projects?.length ?? 0) +
    (profile.skills?.length ?? 0) +
    (profile.awards?.length ?? 0)
  );
}

export function hasAnyRecords(data?: RoadmapData): boolean {
  if (!data) return false;
  const stats = data.stats;
  return Boolean(
    stats?.claim_count ||
    stats?.job_count ||
    stats?.resume_count ||
    stats?.latest_applications.length ||
    stats?.apply_queue_count ||
    profileRecordCount(data.profile) ||
    data.reminders.length ||
    data.interviews.length ||
    data.knowledge?.total ||
    data.favorites?.total ||
    data.analytics?.total_applications,
  );
}

export function recordForStage(stageId: number, data?: RoadmapData): RoadmapRecord | null {
  const stats = data?.stats;
  if (!data) return null;

  if (stageId === 1) {
    const pendingClaim = stats?.pending_claims[0];
    if (pendingClaim) {
      return {
        labelKey: "userGuideFlow.roadmap.start1.label",
        title: pendingClaim.title,
        detail: t("userGuideFlow.roadmap.record1.detail"),
        path: `/claims?claim_id=${pendingClaim.id}`,
        actionKey: "userGuideFlow.roadmap.record1.action",
      };
    }
    if (stats?.claim_count) {
      return {
        labelKey: "userGuideFlow.roadmap.start1.label",
        title: t("userGuideFlow.roadmap.record1.count", { count: stats.claim_count }),
        detail: t("userGuideFlow.roadmap.record1.detail"),
        path: "/claims",
        actionKey: "userGuideFlow.roadmap.record1.action",
      };
    }
    const profileCount = profileRecordCount(data.profile);
    if (profileCount > 0) {
      return {
        labelKey: "userGuideFlow.roadmap.start1.label",
        title: t("userGuideFlow.roadmap.record1.profileTitle"),
        detail: t("userGuideFlow.roadmap.record1.profileDetail", { count: profileCount }),
        path: "/profile",
        actionKey: "userGuideFlow.roadmap.record1.profileAction",
      };
    }
  }

  if (stageId === 2) {
    const job = data.favorites?.items[0];
    if (job) {
      return {
        labelKey: "userGuideFlow.roadmap.record2.label",
        title: job.title,
        detail: job.company,
        path: "/favorites?kind=jobs",
        actionKey: "userGuideFlow.roadmap.record2.action",
      };
    }
  }

  if (stageId === 3) {
    const resume = stats?.latest_resumes[0];
    if (resume) {
      return {
        labelKey: "userGuideFlow.roadmap.record3.label",
        title: resume.title,
        detail:
          (resume.updated_at &&
            t("userGuideFlow.roadmap.record3.updated", {
              time: formatDateTime(resume.updated_at),
            })) ||
          resume.company ||
          resume.job_title ||
          t("userGuideFlow.roadmap.record3.detail"),
        path: `/resumes?resume_id=${resume.id}&workbench=1`,
        actionKey: "userGuideFlow.roadmap.record3.action",
      };
    }
  }

  if (stageId === 4 && stats?.apply_queue_count) {
    return {
      labelKey: "userGuideFlow.roadmap.record4.label",
      title: t("userGuideFlow.roadmap.record4.count", { count: stats.apply_queue_count }),
      detail: t("userGuideFlow.roadmap.record4.detail"),
      path: "/apply?tab=queue",
      actionKey: "userGuideFlow.roadmap.start4.action",
    };
  }

  if (stageId === 5) {
    const reminder = data.reminders[0];
    if (reminder) {
      return {
        labelKey: "userGuideFlow.roadmap.record5.label",
        title: reminder.title,
        detail: reminder.remind_at
          ? formatDateTime(reminder.remind_at)
          : t("userGuideFlow.roadmap.record5.detail"),
        path: `/tracker?reminder=${reminder.id}`,
        actionKey: "userGuideFlow.roadmap.record5.action",
      };
    }
  }

  if (stageId === 6) {
    const nextInterview = upcomingInterview(data);
    if (nextInterview) {
      return {
        labelKey: "userGuideFlow.roadmap.record6.upcoming",
        title: nextInterview.title,
        detail: formatDateTime(nextInterview.remind_at),
        path: buildDeepLink("/interview", {
          tab: "session",
          job_id: nextInterview.job_id ?? undefined,
        }),
        actionKey: "userGuideFlow.roadmap.record6.practice",
      };
    }
    const interview = data.interviews[0];
    if (interview) {
      return {
        labelKey: "userGuideFlow.roadmap.record6.label",
        title: interview.title,
        detail: interview.job_title || interview.company,
        path: `/interview?tab=session&session_id=${interview.id}`,
        actionKey: "userGuideFlow.roadmap.record6.action",
      };
    }
  }

  if (stageId === 7) {
    const analytics = data.analytics;
    if (analytics?.total_applications) {
      return {
        labelKey: "userGuideFlow.roadmap.record7.label",
        title: t("userGuideFlow.roadmap.record7.totals", {
          applications: analytics.total_applications,
          interviews: analytics.interview_count,
        }),
        detail: t("userGuideFlow.roadmap.record7.detail"),
        path: "/analytics",
        actionKey: "userGuideFlow.roadmap.record7.action",
      };
    }
  }

  return null;
}

function upcomingInterview(data: RoadmapData) {
  return data.reminders.find((item) => item.kind === "interview" && item.urgency !== "overdue");
}

export function interviewJobId(data?: RoadmapData): number | undefined {
  if (!data) return undefined;
  return upcomingInterview(data)?.job_id ?? data.interviews[0]?.job_id ?? undefined;
}

export function stageSummary(
  stageId: number,
  data: RoadmapData | undefined,
  loading: boolean,
  firstTime: boolean,
): string {
  if (loading || !data) return t("userGuideFlow.roadmap.loading");
  if (firstTime) return t(FIRST_STEP_PROMPTS[stageId - 1].captionKey);
  const stats = data.stats;

  if (stageId === 1 && stats) {
    const count = stats.claim_count + profileRecordCount(data.profile);
    return t("userGuideFlow.roadmap.count1", { count });
  }
  if (stageId === 2 && (data.favorites || stats)) {
    return t("userGuideFlow.roadmap.count2", {
      count: data.favorites?.total ?? stats?.favorite_job_count ?? 0,
    });
  }
  if (stageId === 3 && stats) {
    return t("userGuideFlow.roadmap.count3", { count: stats.resume_count });
  }
  if (stageId === 4 && stats) {
    return t("userGuideFlow.roadmap.count4", { count: stats.apply_queue_count });
  }
  if (stageId === 5) {
    return t(
      data.reminders.length
        ? "userGuideFlow.roadmap.count5.has"
        : "userGuideFlow.roadmap.count5.none",
      { count: data.reminders.length },
    );
  }
  if (stageId === 6) {
    const nextInterview = upcomingInterview(data);
    if (nextInterview) return formatDateTime(nextInterview.remind_at);
    return t(
      data.interviews.length
        ? "userGuideFlow.roadmap.count6.has"
        : "userGuideFlow.roadmap.count6.none",
    );
  }
  if (stageId === 7 && data.knowledge) {
    return t("userGuideFlow.roadmap.count7", { count: data.knowledge.total });
  }
  return t("userGuideFlow.roadmap.countUnavailable");
}
