// SPDX-License-Identifier: Apache-2.0
/** 求职链路路线图（Q-35）：七站从建档到复盘，每站带三个小步骤与落点路由。
 *
 * 数据与视图分离：本文件只存站序、文案 key 与路由；渲染在 `CareerRoadmap.tsx`。
 * 路由必须真实存在于 `appRoutes.tsx`（守卫测试逐站比对）；带 query 的深链（如
 * `/interview?tab=bank`、`/tracker?reminders=1`）按 pathname 前缀归站。
 */
import type { MessageKey } from "../../i18n";

/** 一站里的一个小步骤（标签 + 落点路由）。 */
export interface RoadmapStep {
  labelKey: MessageKey;
  path: string;
}

export interface RoadmapStage {
  /** 站序号（1–7）。 */
  id: number;
  /** 站名标签（路线图节点名，不是指南步骤标题）。 */
  labelKey: MessageKey;
  steps: RoadmapStep[];
  /** 收尾站：放大 + 琥珀色 + 闭环文案。 */
  closing?: boolean;
}

export const ROADMAP_STAGES: RoadmapStage[] = [
  {
    id: 1,
    labelKey: "userGuideFlow.roadmap.stage1.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage1.step1", path: "/profile" },
      { labelKey: "userGuideFlow.roadmap.stage1.step2", path: "/claims" },
      { labelKey: "userGuideFlow.roadmap.stage1.step3", path: "/skills?tab=skills" },
    ],
  },
  {
    id: 2,
    labelKey: "userGuideFlow.roadmap.stage2.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage2.step1", path: "/jobs" },
      { labelKey: "userGuideFlow.roadmap.stage2.step2", path: "/favorites?kind=jobs" },
      { labelKey: "userGuideFlow.roadmap.stage2.step3", path: "/research" },
    ],
  },
  {
    id: 3,
    labelKey: "userGuideFlow.roadmap.stage3.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage3.step1", path: "/resumes" },
      { labelKey: "userGuideFlow.roadmap.stage3.step2", path: "/resumes/external" },
      { labelKey: "userGuideFlow.roadmap.stage3.step3", path: "/materials" },
    ],
  },
  {
    id: 4,
    labelKey: "userGuideFlow.roadmap.stage4.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage4.step1", path: "/apply" },
      { labelKey: "userGuideFlow.roadmap.stage4.step2", path: "/webform" },
      { labelKey: "userGuideFlow.roadmap.stage4.step3", path: "/tracker" },
    ],
  },
  {
    id: 5,
    labelKey: "userGuideFlow.roadmap.stage5.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage5.step1", path: "/mail" },
      { labelKey: "userGuideFlow.roadmap.stage5.step2", path: "/tracker?reminders=1" },
      { labelKey: "userGuideFlow.roadmap.stage5.step3", path: "/mail?needs_reply=1" },
    ],
  },
  {
    id: 6,
    labelKey: "userGuideFlow.roadmap.stage6.title",
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage6.step1", path: "/interview?tab=bank" },
      { labelKey: "userGuideFlow.roadmap.stage6.step2", path: "/interview?tab=session" },
      { labelKey: "userGuideFlow.roadmap.stage6.step3", path: "/interview?tab=review" },
    ],
  },
  {
    id: 7,
    labelKey: "userGuideFlow.roadmap.stage7.title",
    closing: true,
    steps: [
      { labelKey: "userGuideFlow.roadmap.stage7.step1", path: "/analytics" },
      { labelKey: "userGuideFlow.roadmap.stage7.step2", path: "/assistant" },
      { labelKey: "userGuideFlow.roadmap.stage7.step3", path: "/knowledge" },
    ],
  },
];

/** 取路由的 pathname（剥掉 query）。 */
export function pathnameOf(path: string): string {
  return path.split("?")[0];
}

/** 当前路由所属的路线图阶段；没有匹配项时从第一阶段开始。 */
export function stageIdForPath(pathname: string): number {
  return (
    ROADMAP_STAGES.find((stage) =>
      stage.steps.some((step) => {
        const stepPath = pathnameOf(step.path);
        return pathname === stepPath || pathname.startsWith(`${stepPath}/`);
      }),
    )?.id ?? ROADMAP_STAGES[0].id
  );
}
