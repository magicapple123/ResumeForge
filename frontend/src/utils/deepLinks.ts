// SPDX-License-Identifier: Apache-2.0
/**
 * 深链注册表（整改 #40）：把"带查询参数直达某个落点动作"的 URL 参数集中登记一处。
 *
 * ## 口径：什么算深链，什么不算
 *
 * **深链**：进入页面时读取一次、触发一个明确落点动作的查询参数——打开某条记录的详情
 * （抽屉/弹层）、切到某个视图/页签、预填表单、恢复上一次会话/快照、给助手关联上下文。
 *
 * **不是深链**（不进本表，留在页面状态里）：
 * - 筛选 / 排序 / 分页状态参数：`keyword`、`status`、`job_type`、`source_kind`、
 *   `incomplete`、`page`、`page_size`、`sort`、`order`、`has_job`、`q`、`category`、
 *   `tag`、`uncategorized`、`kind`（知识库筛选）等；
 * - hash 锚点（如 `/settings?tab=…#conn-…`）：`#` 段不是查询参数，不在这里登记。
 *
 * 同一个参数名在不同路由上语义可能不同：`/resumes?job_id=` 是"按岗位筛简历"（筛选），
 * `/jobs?job_id=` 是"打开这条岗位的详情"（深链）。登记表按 **route + param** 定位。
 *
 * ## 与落地页声明的双向比对
 *
 * 每条 spec 的 `source` 指向消费该参数的模块；该模块导出 `DEEP_LINK_PARAMS`（本页深链
 * 参数名清单）。守卫测试 `utils/deepLinks.guard.test.ts` 双向比对：
 * - 注册表登记了、页面模块没声明 → 红；
 * - 页面模块声明了、注册表没登记 → 红。
 *
 * 参数名是协议值（与后端 `deep_link`、既有链接逐字对应），不许改名；本表只登记名字与
 * 落点动作，不做解析——解析口径仍归各页面/hook 自己持有。
 */

/** 深链到达后的落点动作类别。 */
export type DeepLinkAction =
  /** 打开某条记录的详情（抽屉 / 弹层）。 */
  | "open-entity"
  /** 切到某个视图、页签或抽屉。 */
  | "open-view"
  /** 预填表单 / 提问框；只预填，不自动提交或发送。 */
  | "prefill"
  /** 恢复上一次会话、快照或导入态。 */
  | "restore"
  /** 给助手关联岗位 / 简历 / 邮件上下文。 */
  | "attach-context"
  /**
   * 预填后**自动提交一次**（仅一次）：用于「把这条记录交给助手直接分析」这类
   * 一键入口。与 prefill 的区别是"会替用户发出这一次提问"，所以只允许明确标注
   * autosend 的入口，落地页必须做一次性守卫。
   */
  | "auto-run";

/** 一条深链登记项。 */
export interface DeepLinkSpec {
  /** 精确路由（无尾斜杠），与 `appRoutes.tsx` 的静态路径一致。 */
  route: string;
  /** URL 查询参数名（协议值，不许改名）。 */
  param: string;
  /** 到达后的落点动作类别。 */
  kind: DeepLinkAction;
  /** 消费该参数的模块（相对 `src/`，`/` 分隔）。 */
  source: string;
  /** 一句话说明落点动作（内部备注，不进界面文案）。 */
  note: string;
}

/** 全部已登记深链。新增深链必须先在这里登记，再在落地页模块导出对应参数。 */
export const DEEP_LINK_REGISTRY: readonly DeepLinkSpec[] = [
  // ── 岗位广场 /jobs ──────────────────────────────────────────────────────
  {
    route: "/jobs",
    param: "job_id",
    kind: "open-entity",
    source: "pages/jobs/useJobsPageState.ts",
    note: "Open the job detail drawer (and locate/highlight the row).",
  },
  {
    route: "/jobs",
    param: "collect_task_ids",
    kind: "open-view",
    source: "pages/jobs/useJobsPageState.ts",
    note: "Open the candidate-import drawer for the collected task batch.",
  },
  {
    route: "/jobs",
    param: "match_batch",
    kind: "open-view",
    source: "pages/jobs/useJobsDeepLinkEffects.ts",
    note: "Open the match-batch history view.",
  },
  {
    route: "/jobs",
    param: "analysis",
    kind: "open-entity",
    source: "pages/jobs/useJobsDeepLinkEffects.ts",
    note: "After the detail loads, auto-open the job analysis modal.",
  },

  // ── 简历中心 /resumes ───────────────────────────────────────────────────
  {
    route: "/resumes",
    param: "resume_id",
    kind: "open-entity",
    source: "pages/ResumesPage.tsx",
    note: "Open the resume detail modal.",
  },
  {
    route: "/resumes",
    param: "workbench",
    kind: "open-view",
    source: "pages/ResumesPage.tsx",
    note: "Open the resume workbench for the resume_id record.",
  },
  {
    route: "/resumes",
    param: "create",
    kind: "open-view",
    source: "pages/ResumesPage.tsx",
    note: "Open the new resume form.",
  },
  {
    route: "/claims",
    param: "claim_id",
    kind: "open-entity",
    source: "pages/ClaimsPage.tsx",
    note: "Open this claim in its edit form.",
  },

  // ── 外部简历 /resumes/external ─────────────────────────────────────────
  // ── 求职邮件中心 /mail ──────────────────────────────────────────────────
  {
    route: "/mail",
    param: "oauth_success",
    kind: "open-view",
    source: "features/mail/useMailOAuthResult.ts",
    note: "After an OAuth redirect, toast success, refresh accounts and strip the marker.",
  },
  {
    route: "/mail",
    param: "oauth_error",
    kind: "open-view",
    source: "features/mail/useMailOAuthResult.ts",
    note: "After a failed OAuth redirect, explain the reason and strip the marker.",
  },
  {
    route: "/resumes/external",
    param: "resume",
    kind: "open-entity",
    source: "pages/resumes/useExternalResumeDeepLink.ts",
    note: "Open the external resume detail drawer.",
  },

  // ── 求职进度 /tracker ─────────────────────────────────────────────────
  {
    route: "/tracker",
    param: "job_id",
    kind: "open-view",
    source: "features/tracker/useTrackerDeepLink.ts",
    note: "Narrow progress records to this job.",
  },
  {
    route: "/tracker",
    param: "reminder",
    kind: "open-entity",
    source: "features/tracker/useTrackerDeepLink.ts",
    note: "Open the reminder detail drawer.",
  },
  {
    route: "/tracker",
    param: "track",
    kind: "open-entity",
    source: "features/tracker/useTrackerDeepLink.ts",
    note: "Scroll to and briefly highlight this progress record.",
  },
  {
    // Q-24：首页「近期提醒 → 查看全部」不再落到裸 /tracker，进页直接打开全部提醒面板。
    route: "/tracker",
    param: "reminders",
    kind: "open-view",
    source: "features/tracker/useTrackerDeepLink.ts",
    note: "Open the all-reminders panel on entry; strip the flag when the panel closes.",
  },
  {
    route: "/tracker",
    param: "create_reminder",
    kind: "open-view",
    source: "features/tracker/useTrackerDeepLink.ts",
    note: "Open the new reminder form.",
  },

  // ── 设置 /settings ─────────────────────────────────────────────────────
  {
    route: "/settings",
    param: "tab",
    kind: "open-view",
    source: "pages/SettingsPage.tsx",
    note: "Switch to the requested settings section.",
  },

  // ── 我的资料 /profile ──────────────────────────────────────────────────
  {
    route: "/profile",
    param: "section",
    kind: "open-view",
    source: "pages/ProfilePage.tsx",
    note: "Switch workspace and expand the requested section.",
  },
  {
    route: "/profile",
    param: "entry",
    kind: "open-entity",
    source: "pages/ProfilePage.tsx",
    note: "Locate and highlight the requested profile entry.",
  },

  // ── 助手 /assistant ────────────────────────────────────────────────────
  {
    route: "/assistant",
    param: "surface",
    kind: "open-view",
    source: "pages/AssistantPage.tsx",
    note: "Choose page vs floating surface.",
  },
  {
    route: "/assistant",
    param: "ask",
    kind: "prefill",
    source: "pages/AssistantPage.tsx",
    note: "Prefill the composer; do not send automatically.",
  },
  {
    route: "/assistant",
    param: "conversation",
    kind: "restore",
    source: "pages/AssistantPage.tsx",
    note: "Restore the requested conversation.",
  },
  {
    route: "/assistant",
    param: "new",
    kind: "restore",
    source: "pages/AssistantPage.tsx",
    note: "Start a fresh empty conversation instead of resuming.",
  },
  {
    route: "/assistant",
    param: "job_id",
    kind: "attach-context",
    source: "features/assistant/hooks/useAssistantContextSelection.ts",
    note: "Attach the selected job to the assistant context.",
  },
  {
    route: "/assistant",
    param: "resume_ref",
    kind: "attach-context",
    source: "features/assistant/hooks/useAssistantContextSelection.ts",
    note: "Attach the composite resume reference to the context.",
  },
  {
    route: "/assistant",
    param: "resume_id",
    kind: "attach-context",
    source: "features/assistant/hooks/useAssistantContextSelection.ts",
    note: "Legacy form: attach the internal resume by id.",
  },
  {
    route: "/assistant",
    param: "mail_message_id",
    kind: "attach-context",
    source: "pages/AssistantPage.tsx",
    note: "Attach the mail message as this turn's context (removable chip) and gate on mail permission.",
  },
  {
    route: "/assistant",
    param: "autosend",
    kind: "auto-run",
    source: "pages/AssistantPage.tsx",
    note: "Submit the prefilled question once after the mail context is ready; never silently repeat.",
  },
  {
    route: "/assistant",
    param: "send",
    kind: "auto-run",
    source: "pages/AssistantPage.tsx",
    note: "Generic one-shot send: the selection toolbar's ask-assistant auto-send. Strip the flag before sending.",
  },

  // ── 投递台 /apply ──────────────────────────────────────────────────────
  {
    route: "/apply",
    param: "tab",
    kind: "open-view",
    source: "pages/ApplyPage.tsx",
    note: "Switch to the requested queue tab.",
  },
  {
    // #36：首页「最近投出去的」带具体记录 id，进页直接打开那一条的详情抽屉。
    route: "/apply",
    param: "record",
    kind: "open-entity",
    source: "pages/ApplyPage.tsx",
    note: "Open this application record's detail drawer.",
  },

  // ── 模拟面试 /interview ─────────────────────────────────────────────────
  {
    route: "/interview",
    param: "job_id",
    kind: "prefill",
    source: "pages/InterviewPage.tsx",
    note: "Prefill the linked job.",
  },
  {
    route: "/interview",
    param: "session_id",
    kind: "open-entity",
    source: "pages/InterviewPage.tsx",
    note: "Open this interview session and its report when available.",
  },
  {
    route: "/interview",
    param: "externalResumeId",
    kind: "prefill",
    source: "pages/interview/useSetupFormState.ts",
    note: "Prefill the external resume material.",
  },
  {
    route: "/interview",
    param: "tab",
    kind: "open-view",
    source: "pages/interview/InterviewSetupTabs.tsx",
    note: "Switch to the requested interview tab (session / bank / experiences / review).",
  },

  // ── 收藏 /favorites ────────────────────────────────────────────────────
  {
    route: "/favorites",
    param: "kind",
    kind: "open-view",
    source: "pages/FavoritesPage.tsx",
    note: "Switch between resumes and jobs favorites tabs.",
  },

  // ── 公司调研 /research ─────────────────────────────────────────────────
  {
    route: "/research",
    param: "company",
    kind: "prefill",
    source: "features/research/CompanyResearchPage.tsx",
    note: "Prefill the company name; do not submit automatically.",
  },
  {
    route: "/research",
    param: "role",
    kind: "prefill",
    source: "features/research/CompanyResearchPage.tsx",
    note: "Prefill the role title; do not submit automatically.",
  },
  {
    route: "/research",
    param: "job_id",
    kind: "prefill",
    source: "features/research/CompanyResearchPage.tsx",
    note: "Prefill the linked job.",
  },
  {
    route: "/research",
    param: "history",
    kind: "open-view",
    source: "features/research/CompanyResearchPage.tsx",
    note: "Open the research history drawer.",
  },

  // ── 知识库 /knowledge ───────────────────────────────────────────────────
  {
    route: "/knowledge",
    param: "entry_id",
    kind: "open-entity",
    source: "pages/KnowledgePage.tsx",
    note: "Open this knowledge entry's detail view.",
  },
  {
    route: "/knowledge",
    param: "create",
    kind: "open-view",
    source: "pages/KnowledgePage.tsx",
    note: "Open the new knowledge entry form.",
  },

  // ── 网申填表 /webform ──────────────────────────────────────────────────
  {
    route: "/webform",
    param: "snapshot",
    kind: "restore",
    source: "pages/webform/constants.ts",
    note: "Replay the saved snapshot preview on entry.",
  },
  {
    route: "/webform",
    param: "ai",
    kind: "restore",
    source: "pages/webform/constants.ts",
    note: "AI switch used when replaying the snapshot.",
  },
];

/** 取某条路由登记的全部深链参数（保持注册表顺序）。 */
export function deepLinkParamsForRoute(route: string): readonly string[] {
  return DEEP_LINK_REGISTRY.filter((spec) => spec.route === route).map((spec) => spec.param);
}

/**
 * 拼深链地址：剔除 `null` / `undefined` / 空串，值统一 `encodeURIComponent`。
 * 没有任何有效参数时只返回路由本身。
 *
 * 这是给新代码用的 builder；存量手写拼接的链接不在本轮搬迁范围内。
 */
export function buildDeepLink(
  route: string,
  params: Record<string, string | number | undefined>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `${route}?${query}` : route;
}
