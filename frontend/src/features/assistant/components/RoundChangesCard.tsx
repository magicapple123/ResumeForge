// SPDX-License-Identifier: Apache-2.0
/**
 * 「本轮改动（N 处）」折叠卡（#31）。
 *
 * 为什么需要它：单个写提议有 diff（`ActionProposalCard`），简历文档写入还能撤销
 * （`MessageToolCallDetails`），但**没有一处**能回答"刚才这一轮到底动了哪几处、哪几处能退"。
 * 用户只能逐条展开工具明细去数——这正是"可逆与审计"这条 P1 的缺口。
 *
 * 形态取舍：
 * - **默认折叠**：标题永远可见（"本轮改动（3 处）"），明细展开才看；不折叠会让每轮回复
 *   再多铺一屏，而用户多数时候只想知道"它动没动我的数据、动了几个地方"。
 * - **不画假按钮**：只有简历文档写入有撤销点（恢复了整份简历）。其余如实说"需要到对应
 *   页面手动修改"，并给落点链接——一个点了没反应的按钮比没有按钮更伤信任。
 * - **无写入就不渲染**：连空壳标题都不出现（`collectRoundChanges` 返回空即 return null）。
 */
import { Collapse, Tag, Typography } from "antd";
import { useMemo } from "react";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ResumeUndoButton from "./ResumeUndoButton";
import { ACTION_CREATE, ACTION_DELETE, ACTION_UPDATE, collectRoundChanges } from "./roundChanges";

/** 动作标签的颜色：新增绿、修改蓝、删除红（危险）。按文案 key 映射，不另立枚举。 */
const ACTION_COLORS: Record<string, string> = {
  [ACTION_CREATE]: "success",
  [ACTION_UPDATE]: "processing",
  [ACTION_DELETE]: "error",
};

export default function RoundChangesCard({
  calls,
}: {
  calls: readonly AssistantToolCall[] | null | undefined;
}) {
  // 这条卡片用模块级 t()：必须订阅语言变化（否则切语言后标题停在旧文案）。
  useLocale();
  const changes = useMemo(() => collectRoundChanges(calls), [calls]);
  if (changes.length === 0) return null;

  return (
    <Collapse
      className="assistant-round-changes"
      size="small"
      data-testid="round-changes"
      items={[
        {
          key: "round-changes",
          label: (
            <span className="assistant-round-changes-label">
              {t("toolCalls.round.heading", { count: changes.length })}
            </span>
          ),
          children: (
            <ul className="assistant-round-changes-list">
              {changes.map((change, index) => (
                <li key={change.key} data-testid={`round-change-${index}`}>
                  <Typography.Text strong>{t(change.objectKey)}</Typography.Text>
                  <Tag
                    color={ACTION_COLORS[change.actionKey]}
                    className="assistant-round-change-action"
                  >
                    {t(change.actionKey)}
                  </Tag>
                  {change.summary ? (
                    <Typography.Text type="secondary" className="assistant-round-change-summary">
                      {change.summary}
                    </Typography.Text>
                  ) : null}
                  {change.undo ? (
                    <ResumeUndoButton
                      resumeId={change.undo.resumeId}
                      versionId={change.undo.versionId}
                      revision={change.undo.revision}
                    />
                  ) : (
                    <span className="assistant-round-change-manual">
                      <Typography.Text type="secondary">
                        {t("toolCalls.round.manualHint")}
                      </Typography.Text>
                      {change.page ? (
                        <Typography.Link href={change.page} className="assistant-round-change-link">
                          {t("toolCalls.round.gotoPage")}
                        </Typography.Link>
                      ) : null}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ),
        },
      ]}
    />
  );
}
