// SPDX-License-Identifier: Apache-2.0
/**
 * 「上下文用量」弹层（需求 #6 + #10）：读数层 + 折叠的设置层。
 *
 * 口径三件事，界面上分得很开，因为它们**不能合并**：
 *
 * 1. 主指标（大号占比、`已使用 x / y`、五段条、图例百分比）全部是**估算**
 *    （`estimate_tokens`，CJK 1 token/字、ASCII 4 字符/token），所以标题右侧标「估算」；
 * 2. 底栏单独一行是**实测**：服务商上一轮报告的 `prompt_tokens`，未报告就写「本次未报告」；
 * 3. 图例百分比的分母是**窗口**（不是已用），这样"各行相加 = 顶部总占比"才对。
 *
 * 0 值行按**数据来源**分两种说法：`partial` 是"没参与本轮估算"，剩下的才是"真为 0"。
 * 用 0.0% 表示"没估算"会被读成"一点都没用"——两种不同的事实不能共用一个写法。
 *
 * 窗口与压缩的设置项收在第二层（`ContextUsageSettingsSection`）：读数每轮都变，
 * 配置几个月才动一次，挤一屏会把读数挤没。
 */

import { CloseOutlined } from "@ant-design/icons";
import { Button } from "antd";
import { useNavigate } from "react-router-dom";
import { t } from "../../../../i18n";
import type { MessageKey } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import {
  bucketColor,
  formatExactTokens,
  formatPercent,
  formatTokenCount,
} from "../../contextUsageFormat";
import type { ContextUsage } from "../../../../types";
import CompactionDialogs from "./CompactionDialogs";
import ContextUsageSettingsSection from "./ContextUsageSettingsSection";
import { useCompactionFlow } from "./useCompactionFlow";

/** 桶 key → 语言包 key（协议值不翻译，显示名按这张表取）。 */
const BUCKET_LABEL_KEYS: Record<string, MessageKey> = {
  system: "contextUsage.bucket.system",
  tools: "contextUsage.bucket.tools",
  conversation: "contextUsage.bucket.conversation",
  connectors: "contextUsage.bucket.connectors",
  skills: "contextUsage.bucket.skills",
};

/** `partial` 时只有这两桶是估算出来的，其余桶"没参与"，不该按 0 画出来。 */
const ESTIMATED_KEYS = new Set(["system", "conversation"]);

export interface ContextUsagePopoverProps {
  usage: ContextUsage | null;
  onClose: () => void;
  /** 窗口写回成功后本地重算（返回给 chip 的上层）。 */
  onWindowSaved?: (windowTokens: number) => void;
  /**
   * 压缩 / 还原要走会话接口。不传（浅测试、或在没有会话的空态里）时压缩动作整体禁用：
   * 与其发一个必然 404 的请求，不如诚实地不可点。
   */
  conversationId?: number | null;
  /** 压缩或还原成功后让上层重取用量（面板上的数字必须跟着变）。 */
  onContextChanged?: () => void;
}

export default function ContextUsagePopover({
  usage,
  onClose,
  onWindowSaved,
  conversationId = null,
  onContextChanged,
}: ContextUsagePopoverProps) {
  useLocale();
  const navigate = useNavigate();
  const windowTokens = usage?.window ?? 0;
  const hasWindow = windowTokens > 0;
  const percentText = formatPercent(hasWindow ? (usage?.percent ?? null) : null);
  const compaction = usage?.compaction ?? null;
  // 压缩 / 还原的编排与确认框与 `/压缩` 命令共用同一份实现（04）：预估 → 确认 → 真压。
  const flow = useCompactionFlow({ conversationId, onContextChanged });
  const canAct = flow.canAct;

  const buckets = usage?.buckets ?? [];
  const visibleBuckets = usage?.partial
    ? buckets.filter((bucket) => ESTIMATED_KEYS.has(bucket.key))
    : buckets.filter((bucket) => bucket.tokens > 0);
  const zeroCount = usage?.partial ? 0 : buckets.filter((bucket) => bucket.tokens <= 0).length;
  const empty = !usage?.partial && buckets.length > 0 && visibleBuckets.length === 0;
  /**
   * 「工具」桶的两段拆分（#5 B）：分母是**这个桶自己**（定义 + 结果），不是窗口——
   * 小字回答的是"工具这一块里，多少是每次请求都要发出去的 schema"，不是"占窗口多少"
   * （后者已经写在同行的百分比里）。旧消息没有这个字段就不显示，不拼一句 0%。
   */
  const toolsDetail = usage?.tools_detail ?? null;
  const toolsDetailShares = (() => {
    if (!toolsDetail) return null;
    const total = toolsDetail.schema_tokens + toolsDetail.result_tokens;
    if (total <= 0) return null;
    const round = (value: number) => Math.round((value / total) * 1000) / 10;
    return {
      schema: round(toolsDetail.schema_tokens),
      result: round(toolsDetail.result_tokens),
    };
  })();

  return (
    <div className="assistant-context-usage-panel">
      <div className="assistant-context-usage-head">
        <span className="assistant-context-usage-title">
          {t("contextUsage.title")}
          <span className="assistant-context-usage-estimate">{t("contextUsage.estimate")}</span>
          {usage?.partial ? (
            <span className="assistant-context-usage-partial">{t("contextUsage.partial")}</span>
          ) : null}
        </span>
        <Button
          type="text"
          size="small"
          aria-label={t("contextUsage.aria.close")}
          icon={<CloseOutlined />}
          onClick={onClose}
        />
      </div>

      {hasWindow ? (
        <>
          <div className="assistant-context-usage-figure">
            <span className="assistant-context-usage-percent">{percentText}</span>
            <span className="assistant-context-usage-used">
              {t("contextUsage.used", {
                used: formatTokenCount(usage?.total ?? 0),
                window: formatTokenCount(windowTokens),
              })}
            </span>
          </div>
          {/* 五段条：0 的段不画（画了会留一条看不见的缝），段间白缝靠 CSS gap。
              末尾的「剩余段」把未使用的窗口显式画出来：flex-grow 是相对值，
              只画已用段的话不论总和多少条永远是满的（I-30）。 */}
          <div className="assistant-context-usage-bar">
            {visibleBuckets
              .filter((bucket) => bucket.tokens > 0)
              .map((bucket) => (
                <span
                  key={bucket.key}
                  className={`assistant-context-usage-seg assistant-context-usage-seg-${bucketColor(bucket.key)}`}
                  style={{ flex: `${bucket.percent ?? 0} 0 0` }}
                />
              ))}
            <span
              className="assistant-context-usage-rest"
              style={{ flex: `${Math.max(0, 100 - (usage?.percent ?? 0))} 0 0` }}
            />
          </div>
          <ul className="assistant-context-usage-legend">
            {visibleBuckets.map((bucket) => {
              const mcpOmitted = bucket.key === "tools" ? (usage?.mcp_omitted_tools ?? 0) : 0;
              return (
                <li key={bucket.key} className="assistant-context-usage-legend-row">
                  <span
                    className={`assistant-context-usage-dot assistant-context-usage-seg-${bucketColor(bucket.key)}`}
                    aria-hidden="true"
                  />
                  <span className="assistant-context-usage-legend-name-cell">
                    <span className="assistant-context-usage-legend-name">
                      {t(BUCKET_LABEL_KEYS[bucket.key] ?? "contextUsage.bucket.system")}
                    </span>
                    {mcpOmitted > 0 ? (
                      <span className="assistant-context-usage-legend-hint">
                        {t("assistantTools.mcpOmitted", { count: mcpOmitted })}
                      </span>
                    ) : null}
                    {bucket.key === "tools" && toolsDetailShares ? (
                      <span className="assistant-context-usage-legend-hint">
                        {t("assistantUi.contextUsageToolsDetail", {
                          schema: formatPercent(toolsDetailShares.schema),
                          result: formatPercent(toolsDetailShares.result),
                        })}
                      </span>
                    ) : null}
                  </span>
                  <span className="assistant-context-usage-legend-percent">
                    {formatPercent(bucket.percent)}
                  </span>
                </li>
              );
            })}
          </ul>
          {/* 说明行只在"读数不全"时出现：它为被藏起来的行提供解释。 */}
          {empty ? (
            <p className="assistant-context-window-hint">{t("contextUsage.emptyNote")}</p>
          ) : null}
          {usage?.partial ? (
            <p className="assistant-context-window-hint">{t("contextUsage.partialNote")}</p>
          ) : null}
          {!empty && zeroCount > 0 ? (
            <p className="assistant-context-window-hint">
              {t("contextUsage.zeroNote", { count: zeroCount })}
            </p>
          ) : null}
        </>
      ) : (
        /* 没有分母就不算百分比：给一句实话 + 一个能直接去的入口。 */
        <div className="assistant-context-usage-nowindow">
          <span>{t("contextUsage.noWindow")}</span>
          <Button type="link" size="small" onClick={() => navigate("/settings?tab=model")}>
            {t("contextUsage.goSettings")}
          </Button>
        </div>
      )}

      {/* F31：动作与状态并一行（左按钮、右状态），不再各占一行叠出空白。 */}
      <div className="assistant-context-compaction-actions">
        <Button size="small" disabled={!canAct || undefined} onClick={flow.requestCompact}>
          {t("contextUsage.compaction.action.now")}
        </Button>
        <span className="assistant-context-compaction-line">
          {compaction
            ? t("contextUsage.compaction.status", {
                masked: compaction.masked_tool_results,
                turns: compaction.turns,
              })
            : t("contextUsage.compaction.none")}
        </span>
      </div>

      {/* 实测值单独一行：与上面的估算不合并、不换算。 */}
      <p className="assistant-context-usage-actual">
        {usage?.usage_actual == null
          ? t("contextUsage.actualUnknown")
          : t("contextUsage.actual", { tokens: formatExactTokens(usage.usage_actual) })}
      </p>

      {/* 估算口径的实话（#5 D）：常数没改，但偏差有多大、真账去哪看要说清楚。 */}
      <p className="assistant-context-window-hint">{t("assistantUi.contextUsageEstimateNote")}</p>

      <ContextUsageSettingsSection
        usage={usage}
        conversationId={conversationId}
        onWindowSaved={onWindowSaved}
        compaction={compaction}
        canAct={canAct}
        onRestore={flow.requestRestore}
      />

      {/* 压缩 / 还原的确认框：与 `/压缩` 命令渲染同一份组件（见 `CompactionDialogs`）。 */}
      <CompactionDialogs flow={flow} />
    </div>
  );
}
