// SPDX-License-Identifier: Apache-2.0
/** 求职助手 feature 内共享的展示类型。 */

import type { MessageKey } from "../../i18n";

export interface StarterPrompt {
  /** 按钮标签的 key；渲染处再 `t()`，模块级不求值文案。 */
  labelKey: MessageKey;
  /**
   * 点选后作为用户消息发给模型的正文 key，渲染处再 `t()`。
   *
   * 为什么正文也进语言包（#23）：空态起步提问从 4 条涨到 25 条（8 个视角各 3 条），
   * 内联中文会被 `cjkRatchet` 的 product-copy 指纹判成"新增界面文案"而变红，而语言包
   * 是唯一允许新增文案的地方。副作用是按界面语言发送对应语言的开场白——对助手来说
   * 反而更合适（英文界面用英文问）。
   */
  promptKey: MessageKey;
  enableWebSearch?: boolean;
}

/**
 * 通用视角的 4 条起步提问（沿用 #23 之前的口径，文案已迁进语言包）。
 *
 * 视角专属的提问见 `starterPrompts.ts`：那里按 persona 分表，通用这一组保持原样。
 */
export const STARTER_PROMPTS: readonly StarterPrompt[] = [
  { labelKey: "assistantUi.starter.matchAnalysis", promptKey: "assistantUi.starter.match.prompt" },
  {
    labelKey: "assistantUi.starter.polishProjects",
    promptKey: "assistantUi.starter.polish.prompt",
  },
  {
    labelKey: "assistantUi.starter.interviewRound",
    promptKey: "assistantUi.starter.interview.prompt",
  },
  {
    labelKey: "assistantUi.starter.findJobs",
    promptKey: "assistantUi.starter.findJobs.prompt",
    enableWebSearch: true,
  },
] as const;

export type { ConversationFilter } from "../../types";
