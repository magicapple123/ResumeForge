// SPDX-License-Identifier: Apache-2.0
/** 使用指南（九节）：把三段内容按顺序拼起来。 */
import type { GuideManualSection } from "./guideManualTypes";
import { GUIDE_MANUAL_PART_A } from "../../i18n/messages/guideManual/zh-CN.guideManualPartA";
import { GUIDE_MANUAL_PART_B } from "../../i18n/messages/guideManual/zh-CN.guideManualPartB";
import { GUIDE_MANUAL_PART_C } from "../../i18n/messages/guideManual/zh-CN.guideManualPartC";
import { GUIDE_MANUAL_PART_A as EN_GUIDE_MANUAL_PART_A } from "../../i18n/messages/guideManual/en-US.guideManualPartA";
import { GUIDE_MANUAL_PART_B as EN_GUIDE_MANUAL_PART_B } from "../../i18n/messages/guideManual/en-US.guideManualPartB";
import { GUIDE_MANUAL_PART_C as EN_GUIDE_MANUAL_PART_C } from "../../i18n/messages/guideManual/en-US.guideManualPartC";
import type { Locale } from "../../i18n";

export type { GuideManualItem, GuideManualRow, GuideManualSection } from "./guideManualTypes";

type GuideTopic = { path: string; faq: readonly number[]; optional?: boolean };

// The curated questions use the same positions in the Chinese and English lists.
export const GUIDE_TOPICS: Record<string, readonly GuideTopic[]> = {
  profile: [{ path: "/profile", faq: [0, 10, 16] }],
  jobs: [{ path: "/jobs", faq: [1, 8, 14] }],
  resume: [{ path: "/resumes", faq: [46, 10, 38] }],
  apply: [{ path: "/apply", faq: [0, 7, 14] }],
  "progress-mail": [
    { path: "/tracker", faq: [1, 4, 9] },
    { path: "/mail", faq: [8, 9, 7] },
  ],
  interview: [{ path: "/interview?tab=session", faq: [2, 1, 3] }],
  materials: [{ path: "/materials", faq: [1, 5, 6] }],
  "assistant-ai": [
    { path: "/assistant", faq: [6, 9, 16] },
    { path: "/settings?tab=model", faq: [4, 5, 8], optional: true },
  ],
  backup: [{ path: "/settings?tab=backup", faq: [3, 7, 1] }],
};

const ZH_CN_SECTIONS: GuideManualSection[] = [
  ...GUIDE_MANUAL_PART_A,
  ...GUIDE_MANUAL_PART_B,
  ...GUIDE_MANUAL_PART_C,
];

const EN_US_SECTIONS: GuideManualSection[] = [
  ...EN_GUIDE_MANUAL_PART_A,
  ...EN_GUIDE_MANUAL_PART_B,
  ...EN_GUIDE_MANUAL_PART_C,
];

export function getGuideManualSections(locale: Locale): GuideManualSection[] {
  return locale === "en-US" ? EN_US_SECTIONS : ZH_CN_SECTIONS;
}
