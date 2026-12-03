// SPDX-License-Identifier: Apache-2.0
/**
 * #03 助手回复的**单一**进行态提示。
 *
 * 改版前一个阶段会同时出现三处进行提示：过程摘要（进行中 · N 个步骤）、正文占位
 * （正在思考…）和状态行（正在准备回答）。这里把「进行提示」收敛成一处，按信息量从高到低
 * 选**一个**承担者：
 *
 * | 阶段 | 唯一可见提示 | 位置 |
 * | --- | --- | --- |
 * | `waiting` | 「正在准备回答」状态行 | 回复气泡内 |
 * | `reasoning` | 可展开的思考过程（标题旁脉冲点） | `MessageProcess` |
 * | `steps` | 「进行中 · N 个步骤」过程入口 | `MessageProcess` |
 * | `streaming` | 正文末尾的生成光标 | 正文之后 |
 *
 * 过程入口在 `streaming` 阶段由 `MessageProcess` 以中性文案「处理过程」呈现——
 * 步骤已经跑完了，继续转圈会与正在输出的正文抢注意力。
 *
 * 读屏与视觉分开断言：可见提示**只有一处**，但每个阶段仍有一条 `role="status"` 的
 * 隐藏播报（`reply-progress-announcement`），否则"把重复状态挪进不可见节点"会被
 * 误当成修好了。真实业务提示（搜索额度、来源异常）不并入这里，各按语义独立展示。
 */
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

export type ReplyPhase = "waiting" | "reasoning" | "steps" | "streaming";

/** 阶段对应的读屏播报文本（与可见提示同义，避免只有视觉用户知道在生成）。 */
function phaseAnnouncement(phase: ReplyPhase, stepCount: number): string {
  switch (phase) {
    case "streaming":
      return t("assistantUi.messageList.streaming");
    case "steps":
      return `${t("assistantUi.process.running")} · ${t("assistantUi.process.steps", {
        count: stepCount,
      })}`;
    case "reasoning":
      return t("assistantUi.messageList.thinking");
    default:
      return t("assistantUi.messageList.preparing");
  }
}

/**
 * 回复进行态。`waiting` / `streaming` 阶段各渲染一处可见提示，
 * `reasoning` / `steps` 阶段没有可见提示（由 `MessageProcess` 承担）。
 */
export default function ReplyProgress({
  phase,
  stepCount,
}: {
  phase: ReplyPhase;
  stepCount: number;
}) {
  useLocale();
  return (
    <>
      {phase === "waiting" ? (
        <div className="assistant-reply-waiting" data-testid="reply-progress-visible">
          <span className="assistant-reply-dot" aria-hidden="true" />
          <span>{t("assistantUi.messageList.preparing")}</span>
          <span className="assistant-reply-ellipsis" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : null}
      {phase === "streaming" ? (
        // 光标是纯装饰（零高容器贴住最后一行），语义交给下面的隐藏播报。
        <span className="assistant-reply-cursor-row" aria-hidden="true">
          <span className="assistant-reply-cursor" data-testid="reply-cursor" />
        </span>
      ) : null}
      <span className="rf-sr-only" role="status" data-testid="reply-progress-announcement">
        {phaseAnnouncement(phase, stepCount)}
      </span>
    </>
  );
}
