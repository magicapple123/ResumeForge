// SPDX-License-Identifier: Apache-2.0
/**
 * 「执行过程」：思考过程 + 工具调用合成一条时间线（#26）。
 *
 * 为什么合并：原来正文上方一个「思考过程」盒子、正文下方一个「助手做了什么」盒子，
 * 两者各自折叠、互不相干，读起来像三块拼贴。参考主流对话产品后改成一条过程：
 * 标题是状态行（已完成 · N 个步骤），展开后思考在最上面、工具按执行顺序往下排，
 * **每一步自己也能展开**看参数 / 差异 / 撤销。
 *
 * 两条如实呈现的约束：
 * - 后端只给整轮 `duration_ms`，没有单步耗时，所以步骤行不写"每步几秒"；
 * - `tool_calls` 没有正文偏移量，无法与回答段落交错，过程只能整体放在回答之前。
 *
 * 写入提案卡与「本轮改动」仍放在折叠块**外面**：待确认/已改动必须一眼可见（RF-01、#31）。
 */
import {
  BulbOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  DownOutlined,
  LoadingOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";
import { Typography } from "antd";
import { useState } from "react";
import type { AssistantToolCall } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { parseMcpToolName } from "../../../utils/mcpToolName";
import ActionProposalCard from "./ActionProposalCard";
import MessageToolCallDetails from "./MessageToolCallDetails";
import RoundChangesCard from "./RoundChangesCard";
import { toolLabel } from "./toolLabels";

interface Props {
  calls?: AssistantToolCall[];
  /** 思考过程；没有内容时整行不出现。 */
  reasoning?: string;
  reasoningTruncated?: boolean;
  /** 流式思考中：标题旁亮脉冲点。 */
  reasoningActive?: boolean;
  /** 流式执行中：标题显示「进行中」并转圈（工具步骤跑到一半）。 */
  active?: boolean;
  /**
   * #03 中性呈现：正文已经在输出，过程入口改称「处理过程」并去掉转圈，
   * 让"输出中"只由正文末尾的光标表达。`active` 优先，两者不会同时生效。
   */
  neutral?: boolean;
  /** Q15：按需拉取工具完整输出时使用（历史消息由气泡传入）。 */
  conversationId?: number;
  messageId?: number;
}

function hasToolStepDetail(call: AssistantToolCall): boolean {
  const hasPublicArgs = (call.args_preview ?? []).some((item) => Boolean(item.value));
  const hasResult = Boolean(call.result_text) || call.has_result_text === true;
  return (
    Boolean(call.preview) ||
    call.changed === true ||
    hasPublicArgs ||
    hasResult ||
    Boolean(call.ok && call.link)
  );
}

/** 过程入口的标题：进行中 / 中性「处理过程」 / 已完成（#03 同一条状态只出现一次）。
 *
 * 第 12 项：有失败步骤时不能写「已完成」——全失败说「执行失败」，部分失败说「部分完成」。
 */
function processTitle(running: boolean, neutral: boolean, failed: number, total: number): string {
  if (running) return t("assistantUi.process.running");
  if (failed > 0) {
    return failed === total ? t("assistantUi.process.failed") : t("assistantUi.process.partial");
  }
  if (neutral) return t("assistantUi.process.neutral");
  return t("assistantUi.process.done");
}

export default function MessageProcess({
  calls = [],
  reasoning,
  reasoningTruncated = false,
  reasoningActive = false,
  active = false,
  neutral = false,
  conversationId,
  messageId,
}: Props) {
  useLocale();
  const [open, setOpen] = useState(false);
  const [openReasoning, setOpenReasoning] = useState(false);
  const [openSteps, setOpenSteps] = useState<readonly number[]>([]);

  // `active` 优先：进行中永远转圈；只有明确要中性呈现时才去掉进度感。
  const running = active;
  const quiet = !active && neutral;

  const hasReasoning = Boolean(reasoning && reasoning.trim());
  // 提案卡与改动汇总必须常显：它们回答的是"它动没动我的数据"，不能藏在折叠里。
  const proposals = calls.filter((call) => call.proposal);
  const pendingProposals = proposals.filter((call) => call.proposal?.status === "pending").length;
  const changedCount = calls.filter((call) => call.changed).length;
  const failedCount = calls.filter((call) => !call.ok).length;

  if (!calls.length && !hasReasoning) return null;

  const toggleStep = (index: number) =>
    setOpenSteps((current) =>
      current.includes(index) ? current.filter((item) => item !== index) : [...current, index],
    );

  const reasoningParagraphs = (reasoning ?? "")
    .trim()
    .split(/\r?\n\s*\r?\n+/)
    .filter(Boolean);

  const reasoningBody = (
    <div className="assistant-process-detail assistant-process-detail--reasoning">
      <div className="assistant-process-reasoning">
        {reasoningParagraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      {reasoningTruncated && (
        <Typography.Text type="secondary" className="assistant-process-truncated">
          {t("assistantUi.reasoning.truncated")}
        </Typography.Text>
      )}
    </div>
  );

  const chevron = (expanded: boolean) => (
    <DownOutlined className={`assistant-process-chevron${expanded ? " is-open" : ""}`} />
  );

  // 只有思考、没有工具：标题就是「思考过程」，与外层折叠同名（无障碍与测试都按它取）。
  if (!calls.length) {
    return (
      <div className="assistant-process assistant-process--reasoning">
        <button
          type="button"
          className="assistant-process-head"
          aria-expanded={open}
          aria-label={t("assistantUi.reasoning.title")}
          data-testid="message-reasoning"
          onClick={() => setOpen((value) => !value)}
        >
          <BulbOutlined className="assistant-process-icon" />
          <span className="assistant-process-title">{t("assistantUi.reasoning.title")}</span>
          {/* 只有思考时，这颗脉冲点就是整个回复唯一的进行提示；正文开始输出后熄灭。 */}
          {reasoningActive && running && (
            <span className="assistant-process-dot" aria-hidden="true" />
          )}
          {chevron(open)}
        </button>
        {open && <div className="assistant-process-body">{reasoningBody}</div>}
      </div>
    );
  }

  return (
    <>
      <RoundChangesCard calls={calls} />
      {proposals.length > 0 && (
        <div className="assistant-write-proposals">
          {pendingProposals > 0 && (
            <Typography.Text strong className="assistant-write-proposals-heading">
              {t("toolCalls.pendingHeading", { count: pendingProposals })}
            </Typography.Text>
          )}
          {proposals.map((call, index) => (
            <ActionProposalCard
              key={call.proposal?.proposal_id ?? `proposal-${index}`}
              proposal={call.proposal!}
            />
          ))}
        </div>
      )}
      <div className="assistant-process">
        <button
          type="button"
          className="assistant-process-head"
          aria-expanded={open}
          aria-label={
            open ? t("assistantUi.process.collapseAria") : t("assistantUi.process.expandAria")
          }
          data-testid="message-process-toggle"
          onClick={() => setOpen((value) => !value)}
        >
          {running ? (
            <LoadingOutlined className="assistant-process-icon is-active" />
          ) : quiet ? (
            <UnorderedListOutlined className="assistant-process-icon is-neutral" />
          ) : (
            <CheckCircleOutlined className="assistant-process-icon is-done" />
          )}
          <span className="assistant-process-title">
            {processTitle(running, quiet, failedCount, calls.length)}
          </span>
          <span className="assistant-process-count">
            {t("assistantUi.process.steps", { count: calls.length })}
          </span>
          {changedCount > 0 && (
            <span className="assistant-process-flag is-warn">
              {t("toolCalls.changed", { count: changedCount })}
            </span>
          )}
          {failedCount > 0 && (
            <span className="assistant-process-flag is-danger">
              {t("toolCalls.failed", { count: failedCount })}
            </span>
          )}
          {chevron(open)}
        </button>
        {open && (
          <div className="assistant-process-body">
            {hasReasoning && (
              <div className="assistant-process-step">
                <button
                  type="button"
                  className="assistant-process-step-head"
                  aria-expanded={openReasoning}
                  aria-label={t("assistantUi.reasoning.title")}
                  data-testid="message-process-reasoning"
                  onClick={() => setOpenReasoning((value) => !value)}
                >
                  <BulbOutlined className="assistant-process-step-icon" />
                  <span className="assistant-process-step-verb">
                    {t("assistantUi.process.thinking")}
                  </span>
                  {!openReasoning && (
                    <span className="assistant-process-step-text">
                      {(reasoning ?? "").trim().split("\n")[0]}
                    </span>
                  )}
                  {chevron(openReasoning)}
                </button>
                {openReasoning && reasoningBody}
              </div>
            )}
            {calls.map((call, index) => {
              const parsedMcp = parseMcpToolName(call.name);
              const mcpServer = call.mcp?.server || parsedMcp?.server || "";
              const isMcp = Boolean(mcpServer);
              const labelName = parsedMcp?.tool || call.name;
              const expanded = openSteps.includes(index);
              const showDetail = hasToolStepDetail(call);
              return (
                <div className="assistant-process-step" key={`${call.name}-${index}`}>
                  <button
                    type="button"
                    className="assistant-process-step-head"
                    aria-expanded={expanded}
                    aria-label={
                      isMcp
                        ? t("assistantTools.mcp.toolAria", { server: mcpServer })
                        : toolLabel(labelName)
                    }
                    data-testid={`message-process-step-${index}`}
                    onClick={() => toggleStep(index)}
                  >
                    {call.ok ? (
                      <CheckCircleOutlined className="assistant-process-step-icon" />
                    ) : (
                      <CloseCircleOutlined className="assistant-process-step-icon is-danger" />
                    )}
                    <span className="assistant-process-step-verb">{toolLabel(labelName)}</span>
                    {isMcp && (
                      <span className="assistant-process-step-tag">
                        {`${t("assistantTools.mcp.badge")} · ${mcpServer}`}
                      </span>
                    )}
                    <span className={`assistant-process-step-text${call.ok ? "" : " is-danger"}`}>
                      {call.ok ? call.summary : t("toolCalls.error", { error: call.error })}
                    </span>
                    {call.ok && call.changed && (
                      <span className="assistant-process-step-tag is-warn">
                        {t("assistantUi.process.changed")}
                      </span>
                    )}
                    {chevron(expanded)}
                  </button>
                  {expanded && showDetail && (
                    // #02：成功且只含技术细节（+ 可选链接）的只读步骤，外层白框融入消息背景；
                    // 写入明细（preview）、非只读（changed）与失败步骤保持原来的卡片表达。
                    <div
                      className={`assistant-process-detail${
                        call.ok && !call.preview && call.changed !== true
                          ? " assistant-process-detail--quiet"
                          : ""
                      }`}
                    >
                      <MessageToolCallDetails
                        call={call}
                        callIndex={index}
                        conversationId={conversationId}
                        messageId={messageId}
                      />
                      {call.ok && call.link && (
                        <a className="assistant-process-link" href={call.link}>
                          {t("toolCalls.view")}
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
