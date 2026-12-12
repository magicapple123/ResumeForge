// SPDX-License-Identifier: Apache-2.0
/** 使用指南（九节）：把三段内容按顺序拼起来。 */
import type { GuideManualSection } from "./guideManualTypes";
import { GUIDE_MANUAL_PART_A } from "../../i18n/messages/guideManual/zh-CN.guideManualPartA";
import { GUIDE_MANUAL_PART_B } from "../../i18n/messages/guideManual/zh-CN.guideManualPartB";
import { GUIDE_MANUAL_PART_C } from "../../i18n/messages/guideManual/zh-CN.guideManualPartC";

export type { GuideManualItem, GuideManualRow, GuideManualSection } from "./guideManualTypes";

export const GUIDE_MANUAL_SECTIONS: GuideManualSection[] = [
  ...GUIDE_MANUAL_PART_A,
  ...GUIDE_MANUAL_PART_B,
  ...GUIDE_MANUAL_PART_C,
];
