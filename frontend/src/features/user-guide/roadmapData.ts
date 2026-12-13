// SPDX-License-Identifier: Apache-2.0
/** 求职路线图只读的近期记录与阶段建议。 */
import { getStats } from "../../api/search";
import { getProfile } from "../../api/profile";
import { listInterviews } from "../../api/interview";
import { listKnowledgePage } from "../../api/knowledge";
import { listUpcomingReminders } from "../../api/reminders";
import { t, type MessageKey } from "../../i18n";

type RoadmapStats = Awaited<ReturnType<typeof getStats>>;
type RoadmapProfile = Awaited<ReturnType<typeof getProfile>>;
type RoadmapReminders = Awaited<ReturnType<typeof listUpcomingReminders>>;
type RoadmapInterviews = Awaited<ReturnType<typeof listInterviews>>;
type RoadmapKnowledge = Awaited<ReturnType<typeof listKnowledgePage>>;

export interface RoadmapData {
  stats?: RoadmapStats;
  profile?: RoadmapProfile;
  reminders: RoadmapReminders;
  interviews: RoadmapInterviews;
  knowledge?: RoadmapKnowledge;
  hasError: boolean;
}

export interface RoadmapRecord {
  title: string;
  detail: string;
  path: string;
  actionKey: MessageKey;
}

export interface StagePrompt {
  titleKey: MessageKey;
  detailKey: MessageKey;
  actionKey: MessageKey;
  path: string;
}

export const FIRST_STEP_PROMPTS: readonly StagePrompt[] = [
  {
    titleKey: "userGuideFlow.roadmap.start1.title",
    detailKey: "userGuideFlow.roadmap.start1.detail",
    actionKey: "userGuideFlow.roadmap.start1.action",
    path: "/profile",
  },
  {
    titleKey: "userGuideFlow.roadmap.start2.title",
    detailKey: "userGuideFlow.roadmap.start2.detail",
    actionKey: "userGuideFlow.roadmap.start2.action",
    path: "/jobs",
  },
  {
    titleKey: "userGuideFlow.roadmap.start3.title",
    detailKey: "userGuideFlow.roadmap.start3.detail",
    actionKey: "userGuideFlow.roadmap.start3.action",
    path: "/resumes",
  },
  {
    titleKey: "userGuideFlow.roadmap.start4.title",
    detailKey: "userGuideFlow.roadmap.start4.detail",
    actionKey: "userGuideFlow.roadmap.start4.action",
    path: "/apply",
  },
  {
    titleKey: "userGuideFlow.roadmap.start5.title",
    detailKey: "userGuideFlow.roadmap.start5.detail",
    actionKey: "userGuideFlow.roadmap.start5.action",
    path: "/tracker?reminders=1",
  },
  {
    titleKey: "userGuideFlow.roadmap.start6.title",
    detailKey: "userGuideFlow.roadmap.start6.detail",
    actionKey: "userGuideFlow.roadmap.start6.action",
    path: "/interview?tab=bank",
  },
  {
    titleKey: "userGuideFlow.roadmap.start7.title",
    detailKey: "userGuideFlow.roadmap.start7.detail",
    actionKey: "userGuideFlow.roadmap.start7.action",
    path: "/knowledge",
  },
];

export async function fetchRoadmapData(): Promise<RoadmapData> {
  const results = await Promise.allSettled([
    getStats(),
    getProfile(),
    listUpcomingReminders(10),
    listInterviews(10),
    listKnowledgePage({}, 1, 1),
  ]);
  const [statsResult, profileResult, remindersResult, interviewsResult, knowledgeResult] = results;

  return {
    stats: statsResult.status === "fulfilled" ? statsResult.value : undefined,
    profile: profileResult.status === "fulfilled" ? profileResult.value : undefined,
    reminders: remindersResult.status === "fulfilled" ? remindersResult.value : [],
    interviews: interviewsResult.status === "fulfilled" ? interviewsResult.value : [],
    knowledge: knowledgeResult.status === "fulfilled" ? knowledgeResult.value : undefined,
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
    data.knowledge?.total,
  );
}

export function recordForStage(stageId: number, data?: RoadmapData): RoadmapRecord | null {
  const stats = data?.stats;
  if (!data) return null;

  if (stageId === 1) {
    const pendingClaim = stats?.pending_claims[0];
    if (pendingClaim) {
      return {
        title: pendingClaim.title,
        detail: t("userGuideFlow.roadmap.record1.detail"),
        path: `/claims?claim_id=${pendingClaim.id}`,
        actionKey: "userGuideFlow.roadmap.record1.action",
      };
    }
    if (stats?.claim_count) {
      return {
        title: t("userGuideFlow.roadmap.record1.count", { count: stats.claim_count }),
        detail: t("userGuideFlow.roadmap.record1.detail"),
        path: "/claims",
        actionKey: "userGuideFlow.roadmap.record1.action",
      };
    }
    const profileCount = profileRecordCount(data.profile);
    if (profileCount > 0) {
      return {
        title: t("userGuideFlow.roadmap.record1.profileTitle"),
        detail: t("userGuideFlow.roadmap.record1.profileDetail", { count: profileCount }),
        path: "/profile",
        actionKey: "userGuideFlow.roadmap.record1.profileAction",
      };
    }
  }

  if (stageId === 2) {
    const job = stats?.latest_jobs[0];
    if (job) {
      return {
        title: job.title,
        detail: job.company,
        path: `/jobs?job_id=${job.id}`,
        actionKey: "userGuideFlow.roadmap.record2.action",
      };
    }
  }

  if (stageId === 3) {
    const resume = stats?.latest_resumes[0];
    if (resume) {
      return {
        title: resume.title,
        detail: resume.company || resume.job_title || t("userGuideFlow.roadmap.record3.detail"),
        path: `/resumes?resume_id=${resume.id}&workbench=1`,
        actionKey: "userGuideFlow.roadmap.record3.action",
      };
    }
  }

  if (stageId === 4 || stageId === 5) {
    const reminder = stageId === 5 ? data.reminders[0] : undefined;
    if (reminder) {
      return {
        title: reminder.title,
        detail: t("userGuideFlow.roadmap.record5.detail"),
        path: `/tracker?reminder=${reminder.id}`,
        actionKey: "userGuideFlow.roadmap.record5.action",
      };
    }
    const application = stats?.latest_applications[0];
    if (application) {
      return {
        title: application.job_title,
        detail: application.company,
        path: `/tracker?track=${application.id}`,
        actionKey:
          stageId === 4
            ? "userGuideFlow.roadmap.record4.action"
            : "userGuideFlow.roadmap.record5.action",
      };
    }
  }

  if (stageId === 6) {
    const interview = data.interviews[0];
    if (interview) {
      return {
        title: interview.title,
        detail: interview.job_title || interview.company,
        path: `/interview?tab=session&session_id=${interview.id}`,
        actionKey: "userGuideFlow.roadmap.record6.action",
      };
    }
  }

  if (stageId === 7) {
    const entry = data.knowledge?.items[0];
    if (entry) {
      return {
        title: entry.title,
        detail: entry.summary || entry.content_excerpt,
        path: `/knowledge?entry_id=${entry.id}`,
        actionKey: "userGuideFlow.roadmap.record7.action",
      };
    }
  }

  return null;
}

export function stageSummary(stageId: number, data?: RoadmapData, loading = false): string {
  if (loading || !data) return t("userGuideFlow.roadmap.loading");
  const stats = data.stats;

  if (stageId === 1 && stats) {
    const count = stats.claim_count + profileRecordCount(data.profile);
    return t("userGuideFlow.roadmap.count1", { count });
  }
  if (stageId === 2 && stats) {
    return t("userGuideFlow.roadmap.count2", { count: stats.job_count });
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
    );
  }
  if (stageId === 6) {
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
