// SPDX-License-Identifier: Apache-2.0
/**
 * 并行日程「查看状态」（时间跨度 span + 平移偏移 offset）的本地记忆。
 *
 * 口径：
 * - 存 `localStorage`（键 `resumeforge.tracker.agendaView`），下次进入求职进度恢复上次
 *   正在看的时间窗位置（例如平移到 10 月查看历史记录后离开，再进来仍停在 10 月）；
 * - 会话内交互仍与原型一致：切换跨度时偏移归零（以今天为中心）、点「今天」偏移归 0；
 * - 存储损坏 / 类型非法 / 非安全整数 / 超范围偏移逐项回落默认值，不因坏数据白屏或飞太远；
 * - 隐私模式 / 存储被禁时静默降级为当次会话内有效。
 */
import { isTimelineSpan, type TimelineSpan } from "./trackTimeline";

export const AGENDA_VIEW_STORAGE_KEY = "resumeforge.tracker.agendaView";

/** 偏移（天）允许的最大绝对值：约 ±10 年，足够浏览任何历史又挡住损坏值。 */
export const MAX_AGENDA_OFFSET_DAYS = 3650;

export interface AgendaViewState {
  span: TimelineSpan;
  offset: number;
}

export const DEFAULT_AGENDA_VIEW: AgendaViewState = { span: 28, offset: 0 };

export function parseAgendaView(raw: string | null): AgendaViewState {
  if (!raw) return { ...DEFAULT_AGENDA_VIEW };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { ...DEFAULT_AGENDA_VIEW };
    const record = parsed as Record<string, unknown>;
    const span =
      typeof record.span === "number" && isTimelineSpan(record.span)
        ? record.span
        : DEFAULT_AGENDA_VIEW.span;
    const rawOffset = record.offset;
    const offset =
      typeof rawOffset === "number" &&
      Number.isSafeInteger(rawOffset) &&
      Math.abs(rawOffset) <= MAX_AGENDA_OFFSET_DAYS
        ? rawOffset
        : DEFAULT_AGENDA_VIEW.offset;
    return { span, offset };
  } catch {
    return { ...DEFAULT_AGENDA_VIEW };
  }
}

export function loadAgendaView(): AgendaViewState {
  if (typeof window === "undefined") return { ...DEFAULT_AGENDA_VIEW };
  try {
    return parseAgendaView(window.localStorage.getItem(AGENDA_VIEW_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_AGENDA_VIEW };
  }
}

export function saveAgendaView(state: AgendaViewState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AGENDA_VIEW_STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 存储不可用：本次会话内 state 仍生效。 */
  }
}
