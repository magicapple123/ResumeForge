// SPDX-License-Identifier: Apache-2.0
/**
 * 「这一轮花了多少」的格式化口径（台账 #33）。
 *
 * 单独成文件的两个理由：
 * 1. `MessageRoundStats.tsx` 只导出组件，Fast Refresh 才不会被"文件里还有别的导出"打断；
 * 2. 时长文案只有一套口径（秒 / 分秒 / 分钟），组件、测试与将来别的地方都从**这里**取，
 *    否则很容易在消息底部写一套、在别处再写一套。
 */

import { t } from "../../../i18n";

/**
 * 毫秒 → 人能读的时长。
 *
 * - 不足 1 秒写 `<1s`（写 `0s` 看起来像"没花时间"，是假话）；
 * - 一分钟以上切成 `1m 05s`；
 * - 再长只给分钟（"这轮用了多久"到分钟就够，秒级精度反而更难读）；
 * - 非法值 / 非正数返回空串：调用方据此**整段不显示**，而不是显示一个错数字。
 */
export function formatRoundDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return "";
  if (durationMs < 1000) return t("assistantUi.messageList.roundStats.underSecond");
  const totalSeconds = Math.round(durationMs / 1000);
  if (totalSeconds < 60) {
    return t("assistantUi.messageList.roundStats.seconds", { count: totalSeconds });
  }
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) {
    const seconds = totalSeconds % 60;
    return t("assistantUi.messageList.roundStats.minutesSeconds", {
      minutes,
      seconds: seconds < 10 ? `0${seconds}` : `${seconds}`,
    });
  }
  return t("assistantUi.messageList.roundStats.minutes", { count: minutes });
}
