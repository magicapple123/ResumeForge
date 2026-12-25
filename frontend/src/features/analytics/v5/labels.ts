// SPDX-License-Identifier: Apache-2.0
/** V5 统计页的协议值 → 展示名取用（渲染期求值 `t()`）。 */
import { t, type MessageKey } from "../../../i18n";
import { TREND_MONTH_LABEL_KEYS } from "../../../i18n/enum/analytics";
import { TRACK_STATUS_LABEL_KEYS } from "../../../i18n/enum/tracker";
import type { TrackStatus } from "../../../types";

/** 阶段名：协议值 → 语言包文案；未知取值原样显示。 */
export function stageLabel(status: string): string {
  const labelKey = TRACK_STATUS_LABEL_KEYS[status as TrackStatus];
  return labelKey ? t(labelKey) : status;
}

/**
 * V5 环/耗时卡里的短阶段名：仅本统计域使用的展示别名，不改共享枚举。
 * 顺序与四段转化一致；未知协议值回退共享阶段名。
 */
const V5_STAGE_KEYS: Record<string, MessageKey> = {
  applied: "analyticsPage.v5.stage.applied",
  screening: "analyticsPage.v5.stage.screening",
  assessment: "analyticsPage.v5.stage.assessment",
  interview: "analyticsPage.v5.stage.interview",
  // Offer 沿用既有协议显示名（与「求职进度」一致），不新建 ASCII 英文同义词。
  offer: "trackerForm.status.offer",
};

export function v5StageLabel(status: string): string {
  const key = V5_STAGE_KEYS[status];
  return key ? t(key) : stageLabel(status);
}

/** 趋势月份短标签：按 `trend[].month`（YYYY-MM）月份号映射，解析不出回退后端原文。 */
export function monthLabel(month: string, fallback: string): string {
  const labelKey = TREND_MONTH_LABEL_KEYS[Number(month.slice(5, 7))];
  return labelKey ? t(labelKey) : fallback;
}
