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
