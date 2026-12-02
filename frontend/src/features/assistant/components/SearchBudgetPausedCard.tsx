// SPDX-License-Identifier: Apache-2.0
/**
 * 联网搜索额度用完时的暂停卡片（#搜索额度）。
 *
 * 渲染在**暂停的那条助手回答下方**：回答本身已经带上阶段性总结（后端用一次无工具
 * 调用生成），这里只把"停在哪、查过什么、还有没有下半段"讲清楚，并给两个明确出口。
 *
 * 三条设计约束：
 * 1. **状态来自消息本身**：读 `context.search_budget`，所以刷新页面 / 换设备后端重启
 *    都不会丢卡片（不依赖内存里那次 SSE 事件）。
 * 2. **不重复给入口**：`paused=false`（已继续过 / 正常答完）直接不渲染；点过「继续」
 *    之后旧消息会被后端标记 `resumed_by`，卡片自然消失。
 * 3. **额度是"再加"不是"重置"**：继续后 `limit = 已用 + 设置值`，所以按钮文案带上
 *    "再搜 N 次"（N 取当前设置值）；读不到设置就只写"继续搜索"，不编一个数字。
 *
 * 「就此结束」只是本机收下这张卡（localStorage 按消息 id 记），**不改后端任何状态**：
 * 用户想停就停，不需要一次写库请求，也不会让下一条消息继承"已结束"。
 */
import { Alert, App, Button, Space, Typography } from "antd";
import { useEffect, useState } from "react";
import { getAssistantSearchLimit } from "../../../api/settingsAssistantSearch";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import type { AssistantSearchBudget, AssistantSurface } from "../../../types";
import { resumeAssistantSearch } from "../hooks/assistantResumeSearch";

/** 已查清单最多直接列出几条：再多就折成"等 N 项"，卡片不该比回答还长。 */
const MAX_LISTED_QUERIES = 6;

function storageKey(messageId: number): string {
  return `resumeforge.assistant.searchPausedDismissed.${messageId}`;
}

function readDismissed(messageId: number): boolean {
  try {
    return window.localStorage.getItem(storageKey(messageId)) === "1";
  } catch {
    return false;
  }
}

function writeDismissed(messageId: number): void {
  try {
    window.localStorage.setItem(storageKey(messageId), "1");
  } catch {
    // 隐私模式 / 存储被禁用：只关掉本次展示，不影响后续操作。
  }
}

interface Props {
  budget: AssistantSearchBudget;
  conversationId: number;
  messageId: number;
  surface?: AssistantSurface;
  /** 有别的流在跑时不可点（避免两条流同时写同一会话）。 */
  disabled?: boolean;
}

export default function SearchBudgetPausedCard({
  budget,
  conversationId,
  messageId,
  surface = "page",
  disabled = false,
}: Props) {
  useLocale();
  const { message } = App.useApp();
  const [dismissed, setDismissed] = useState(() => readDismissed(messageId));
  const [running, setRunning] = useState(false);
  // 成功发起过一次就锁住按钮：刷新回填 `paused=false` 之前，重复点只会换来一条 409。
  const [resumed, setResumed] = useState(false);
  // 继续会再加"当前设置值"次；读不到就只写「继续搜索」，不编一个数字。
  const [nextQuota, setNextQuota] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const setting = await getAssistantSearchLimit();
        if (!cancelled) setNextQuota(setting.max_web_searches);
      } catch {
        // 读不到设置只影响按钮上的数字，不影响「继续」本身。
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 已继续过 / 正常答完：没有任何东西要问用户。
  if (dismissed || !budget.paused) return null;

  const listed = budget.queries.slice(0, MAX_LISTED_QUERIES);
  const hiddenQueries = budget.queries.length - listed.length;

  const onResume = async () => {
    if (running || resumed || disabled) return;
    setRunning(true);
    const failure = await resumeAssistantSearch({ conversationId, messageId, surface });
    if (failure) {
      message.error(failure);
      // 失败要放开按钮：多数失败（如 409 已继续过）刷新后卡片会消失，
      // 但网络类失败用户应当能再试一次。
      setRunning(false);
      return;
    }
    setRunning(false);
    setResumed(true);
  };

  return (
    <Alert
      type="warning"
      showIcon
      className="assistant-search-budget-paused"
      title={t("assistantLimits.paused.title", { used: budget.used, limit: budget.limit })}
      description={
        <div className="assistant-search-budget-paused-body">
          {listed.length > 0 ? (
            <Typography.Paragraph className="assistant-search-budget-paused-list">
              {t("assistantLimits.paused.queries", {
                queries: listed.join(t("assistantLimits.paused.querySeparator")),
              })}
              {hiddenQueries > 0
                ? t("assistantLimits.paused.queriesMore", { count: hiddenQueries })
                : ""}
            </Typography.Paragraph>
          ) : null}
          <Typography.Paragraph type="secondary" className="assistant-search-budget-paused-hint">
            {t("assistantLimits.paused.hint")}
          </Typography.Paragraph>
          <Space size={8} wrap>
            <Button
              size="small"
              type="primary"
              loading={running}
              disabled={disabled || resumed}
              onClick={() => void onResume()}
            >
              {nextQuota === null
                ? t("assistantLimits.paused.resume")
                : t("assistantLimits.paused.resumeWithQuota", { count: nextQuota })}
            </Button>
            <Button
              size="small"
              disabled={running}
              onClick={() => {
                setDismissed(true);
                writeDismissed(messageId);
              }}
            >
              {t("assistantLimits.paused.dismiss")}
            </Button>
          </Space>
        </div>
      }
    />
  );
}
