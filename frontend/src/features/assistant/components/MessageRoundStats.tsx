// SPDX-License-Identifier: Apache-2.0
/**
 * 一条助手消息底部的"这一轮花了多少"（台账 #33）：`12 次工具调用 · 34s`。
 *
 * 两个数字都由**后端**在收尾时写进 `ChatMessage.context`（`duration_ms` /
 * `tool_calls_count`），前端只负责格式化（`roundStats.ts`）：
 * - 后端测时间才能覆盖"刷新页面后看历史消息"的场景（前端计时器在刷新时归零）；
 * - 老消息没有这两个字段时不渲染任何东西——**不显示 `0s`、不显示 `0 次`**，
 *   "没有记录"和"确实是零"是两件事。
 */

import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { formatRoundDuration } from "./roundStats";

export interface MessageRoundStatsProps {
  /** 这一轮的耗时（毫秒）；缺失 = 更早的历史消息，整行不显示。 */
  durationMs?: number;
  /** 这一轮的工具调用次数；缺失同上。 */
  toolCallsCount?: number;
}

export default function MessageRoundStats({ durationMs, toolCallsCount }: MessageRoundStatsProps) {
  // 本组件用模块级 t()：必须订阅语言变化。
  useLocale();
  const parts: string[] = [];
  if (typeof toolCallsCount === "number" && toolCallsCount > 0) {
    parts.push(t("assistantUi.messageList.roundStats.toolCalls", { count: toolCallsCount }));
  }
  if (typeof durationMs === "number") {
    const text = formatRoundDuration(durationMs);
    if (text !== "") parts.push(text);
  }
  if (parts.length === 0) return null;
  return (
    <div className="assistant-message-round-stats" data-testid="message-round-stats">
      {parts.join(" · ")}
    </div>
  );
}
