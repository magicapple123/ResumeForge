// SPDX-License-Identifier: Apache-2.0
/** 投投悬浮球的状态与跨组件事件契约。 */

import type { AskAssistantSetting } from "../../types/settings";

export const TOU_TOU_SETTING_EVENT = "resumeforge:assistant-orb-setting";

export type TouTouStatus = "idle" | "curious" | "thinking" | "done" | "error" | "sleep";
export type TouTouEdge = "left" | "right" | "top" | "bottom";

/**
 * 设置页派发的悬浮球设置变更事件。
 *
 * `tips_enabled` 与 `selection_enabled` 都是**可选**字段：缺省时消费方不得改动现值——
 * 这保证旧的生产方（只派发 `enabled` 的老代码）不会把标语 / 划词浮条开关意外打回默认。
 *
 * 2026-12 起同一个事件还带「问助手三项」与「按区域动作表」（清单 #12/#13）：设置页是
 * 唯一的生产方，它会带上整份已保存对象；浮条的命令通道据此刷新自己的模块级缓存，
 * 不需要为这两项再加第二个事件名。
 */
export interface TouTouSettingEventDetail {
  enabled: boolean;
  tips_enabled?: boolean;
  /** 划词浮条开关（Q9）；缺省 = 保持现值。 */
  selection_enabled?: boolean;
  /** 问助手三项；缺省 = 保持现值（设置页保存时总会带上）。 */
  ask_assistant?: AskAssistantSetting;
  /** 按区域覆盖的动作表；缺省 = 保持现值。 */
  selection_actions?: Partial<Record<string, string[]>>;
}
