// SPDX-License-Identifier: Apache-2.0
/**
 * 助手写入提案确认卡（RF-01）。
 *
 * 助手在用户未同意写入时把写工具转成"待确认提案"：这里展示目标、影响范围与
 * 字段差异，由用户决定批准（后端用存储参数执行）或拒绝。组件自管 API 调用与
 * 状态刷新——挂在消息流里（流式中的 `streamingTools` 与历史消息的
 * `context.tool_calls` 都可能带提案），不向上层传回调，避免页头到消息列表的
 * props 钻透。后端重启后 pending 提案查询 404，按"已失效"展示，不假装还能确认。
 */

import { CheckOutlined, ClockCircleOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import { App, Button, Spin, Tag } from "antd";
import { useEffect, useState } from "react";
import {
  approveWriteProposal,
  getWriteProposal,
  rejectWriteProposal,
} from "../../../api/assistant";
import { ApiError } from "../../../api/client";
import {
  isJobPreferenceProposalTool,
  saveJobPreferenceForSession,
} from "../../../api/jobPreferences";
import type { AssistantProposalResult, AssistantWriteProposal } from "../../../types";
import { formatErrorGuidance } from "../../../api/errorGuidance";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { parseServerTime } from "../../../utils/serverTime";
import ProposalResultNote from "./ProposalResultNote";

/** 状态值是协议值（后端返回），这里只把它们映射到语言包 key。 */
const STATUS_META: Record<
  AssistantWriteProposal["status"],
  { labelKey: MessageKey; color: string }
> = {
  pending: { labelKey: "assistantUi.actionProposal.status.pending", color: "warning" },
  approved: { labelKey: "assistantUi.actionProposal.status.approved", color: "processing" },
  executed: { labelKey: "assistantUi.actionProposal.status.executed", color: "success" },
  expired: { labelKey: "assistantUi.actionProposal.status.expired", color: "default" },
  rejected: { labelKey: "assistantUi.actionProposal.status.rejected", color: "default" },
  failed: { labelKey: "assistantUi.actionProposal.status.failed", color: "error" },
  // RR-05：执行中途失败但**已经提交过**——数据可能已落库，所以不能说"失败"，
  // 也不能提供任何重试入口（提案终态已经封死）。
  unknown: { labelKey: "assistantUi.actionProposal.status.unknown", color: "warning" },
};

/** 兜底元数据：后端新增终态而前端还没跟上时也要能渲染，而不是整页白屏。 */
const FALLBACK_STATUS_META = {
  labelKey: "assistantUi.actionProposal.status.fallback",
  color: "default",
} as const;

/** 「只在这次对话」响应里的 proposal_status 是字符串：认识才采用，不认识按已执行展示。 */
const PROPOSAL_STATUSES: readonly AssistantWriteProposal["status"][] = [
  "pending",
  "approved",
  "executed",
  "expired",
  "rejected",
  "failed",
  "unknown",
];

function resolveProposalStatus(status: string): AssistantWriteProposal["status"] {
  return (PROPOSAL_STATUSES as readonly string[]).includes(status)
    ? (status as AssistantWriteProposal["status"])
    : "executed";
}

interface Props {
  proposal: AssistantWriteProposal;
  /** W18 PM-P2：409 当场内联失效横幅的「重新发起」需要会话上下文（可选）。 */
  conversationId?: number;
}

export default function ActionProposalCard({ proposal: initial, conversationId }: Props) {
  useLocale();
  const { message } = App.useApp();
  const [proposal, setProposal] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [inlineResult, setInlineResult] = useState<AssistantProposalResult | null>(null);

  // 历史/流式恢复时刷新一次状态：后端重启后提案不在了，404 → 已失效。
  useEffect(() => {
    if (initial.status !== "pending") return;
    let cancelled = false;
    getWriteProposal(initial.proposal_id)
      .then((result) => {
        if (!cancelled) setProposal(result.proposal);
      })
      .catch(() => {
        if (!cancelled) {
          setProposal({ ...initial, status: "expired" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initial]);

  const act = async (action: "approve" | "reject" | "session") => {
    setBusy(true);
    try {
      if (action === "approve") {
        const result = await approveWriteProposal(proposal.proposal_id);
        setProposal(result.proposal);
        message.success(
          result.changed
            ? t("assistantUi.actionProposal.toast.done")
            : t("assistantUi.actionProposal.toast.executed"),
        );
      } else if (action === "session") {
        // 「只在这次对话」= 把提案转成一行 session_note（不长期生效）；提案同时置 executed。
        const result = await saveJobPreferenceForSession(proposal.proposal_id);
        setProposal({
          ...proposal,
          status: resolveProposalStatus(result.proposal_status),
          result_summary: result.summary,
        });
        message.success(t("assistantUi.actionProposal.toast.sessionOnly"));
      } else {
        const result = await rejectWriteProposal(proposal.proposal_id);
        setProposal(result.proposal);
      }
    } catch (error) {
      // W18 PM-P2：409 表示后端已把提案置为终态（目标已变/已失效/已执行等）。
      // 先当场同步本地状态并渲染失效横幅（无需刷新/重新拉取列表），再回查真实状态。
      const conflict = error instanceof ApiError && error.status === 409;
      if (conflict) {
        setProposal((current) => ({ ...current, status: "expired" }));
        setInlineResult({
          proposal_id: proposal.proposal_id,
          tool_name: proposal.tool_name,
          status: "expired",
          target: proposal.preview.target,
          summary: "",
        });
      }
      // 兜底不再是「操作失败」：统一走 errorGuidance 的「原因 · 建议 · 编号」三段；
      // 409 用提案专属建议（不改全局 apiErrors.guidance.conflictAction）。
      const fallbackKey =
        action === "session"
          ? "assistantUi.actionProposal.error.sessionOnly"
          : "assistantUi.actionProposal.error.fallback";
      message.error(
        formatErrorGuidance(
          error,
          t(fallbackKey),
          conflict ? { conflictAction: t("assistantUi.proposalResult.conflictAdvice") } : undefined,
        ),
      );
      // 404/409（失效、已执行、跨数据集等）后刷新一次真实状态，卡片不再可操作。
      try {
        const result = await getWriteProposal(proposal.proposal_id);
        setProposal(result.proposal);
        if (result.proposal.status !== "expired") setInlineResult(null);
      } catch {
        setProposal((current) => ({ ...current, status: "expired" }));
      }
    } finally {
      setBusy(false);
    }
  };

  const meta = STATUS_META[proposal.status] ?? FALLBACK_STATUS_META;
  const pending = proposal.status === "pending";
  // 求职偏好提案（T14）：两个按钮分别对应「以后都这样」与「只在这次对话」；
  // 其它工具的确认卡保持原来的批准/拒绝不变。
  const preferenceProposal = isJobPreferenceProposalTool(proposal.tool_name);
  const { preview } = proposal;
  // 「剩余 N 分钟」只在挂载/换提案时算一次：这张卡是确认入口，不需要像倒计时那样跳秒；
  // 真正过期由后端在回查时置 expired，界面不会自己把 pending 改成别的状态。
  // 放在 effect 里算是因为渲染期不能读时钟（长稳结果，避免 hydrate/重渲染时不一致）。
  const [minutesLeft, setMinutesLeft] = useState(0);
  useEffect(() => {
    if (!pending) return;
    // 服务端时间戳是 naive UTC（不带偏移量）：直接交给 Date 构造器会按本地时区解析，
    // 东八区之下「剩余 N 分钟」会多出 480 分钟。统一走 `parseServerTime`（补 Z 再算）；
    // `serverTime.guard.test.ts` 也禁止把 `*_at` 直接喂给 Date 构造器（含注释）。
    const expires = parseServerTime(proposal.expires_at);
    if (!expires) return;
    setMinutesLeft(Math.max(0, Math.floor((expires.getTime() - Date.now()) / 60_000)));
  }, [pending, proposal.expires_at]);

  return (
    <div
      className="assistant-write-proposal"
      role="group"
      aria-label={t("assistantUi.actionProposal.aria", { target: preview.target })}
    >
      <div className="assistant-write-proposal-head">
        <ExclamationCircleOutlined className="assistant-write-proposal-icon" />
        <span className="assistant-write-proposal-title">
          {t("assistantUi.actionProposal.heading")}
        </span>
        <Tag color={meta.color} className="assistant-write-proposal-status">
          {t(meta.labelKey)}
        </Tag>
        {pending ? (
          <span className="assistant-write-proposal-aside">
            {minutesLeft > 0
              ? `${t("assistantUi.actionProposal.meta.remaining", { minutes: minutesLeft })} · `
              : ""}
            {t("assistantUi.actionProposal.meta.notExecuted")}
          </span>
        ) : null}
      </div>
      <div className="assistant-write-proposal-target">
        <span className="assistant-write-proposal-target-name">{preview.target}</span>
        {/* scope 正常是「校招版简历 · 项目经历」这类人话；老数据/未知工具里可能是
            `update_resume_block` 这种内部标识——那种不给人看。 */}
        {preview.scope &&
        !/^[a-z][a-z0-9_]*$/.test(preview.scope) &&
        !preview.target.includes(preview.scope) ? (
          <>
            <span className="assistant-write-proposal-dot" aria-hidden="true">
              ·
            </span>
            <span className="assistant-write-proposal-aside">{preview.scope}</span>
          </>
        ) : null}
        {preview.changes.length > 0 ? (
          <>
            <span className="assistant-write-proposal-dot" aria-hidden="true">
              ·
            </span>
            <span className="assistant-write-proposal-aside">
              {t("assistantUi.actionProposal.meta.changes", { count: preview.changes.length })}
            </span>
          </>
        ) : null}
      </div>
      {preview.changes.length > 0 && (
        <ul className="assistant-write-proposal-changes">
          {preview.changes.map((change, index) => (
            <li key={`${change.field}-${index}`} className="assistant-proposal-change">
              <span className="assistant-proposal-change-field">{change.field}</span>
              {/* 「原文 / 改为」并排两栏：一眼能对上"从什么改成什么"。
                  sr-only 标签保住读屏时的语义（视觉上靠位置与底色区分）。 */}
              <div className="assistant-proposal-change-pair">
                <span className="assistant-proposal-change-cell is-before">
                  <span className="rf-sr-only">
                    {t("assistantUi.actionProposal.originalLabel")}
                  </span>
                  {change.before != null ? (
                    change.before
                  ) : (
                    <span className="assistant-proposal-change-empty">
                      {t("assistantUi.actionProposal.noContent")}
                    </span>
                  )}
                </span>
                <span className="assistant-proposal-change-arrow" aria-hidden="true">
                  →
                </span>
                <span className="assistant-proposal-change-cell is-after">
                  <span className="rf-sr-only">{t("assistantUi.actionProposal.afterLabel")}</span>
                  {change.after != null ? (
                    change.after
                  ) : (
                    <span className="assistant-proposal-change-empty">
                      {t("assistantUi.actionProposal.noContent")}
                    </span>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="assistant-write-proposal-foot">
        <span className="assistant-write-proposal-hint">
          {pending
            ? preferenceProposal
              ? t("assistantUi.actionProposal.notice.preference")
              : t("assistantUi.actionProposal.notice")
            : proposal.result_summary}
        </span>
        {pending && preferenceProposal && (
          <div className="assistant-write-proposal-actions">
            <Button
              type="primary"
              size="small"
              icon={<CheckOutlined />}
              loading={busy}
              onClick={() => act("approve")}
            >
              {t("assistantUi.actionProposal.action.rememberLongTerm")}
            </Button>
            <Button
              size="small"
              icon={<ClockCircleOutlined />}
              disabled={busy}
              onClick={() => act("session")}
            >
              {t("assistantUi.actionProposal.action.sessionOnly")}
            </Button>
            {/* 第 13 项：偏好授权三选一，拒绝也必须给出口。 */}
            <Button type="text" size="small" disabled={busy} onClick={() => act("reject")}>
              {t("assistantUi.actionProposal.action.reject")}
            </Button>
          </div>
        )}
        {pending && !preferenceProposal && (
          <div className="assistant-write-proposal-actions">
            <Button
              type="primary"
              size="small"
              icon={<CheckOutlined />}
              loading={busy}
              onClick={() => act("approve")}
            >
              {t("assistantUi.actionProposal.action.approve")}
            </Button>
            <Button type="text" size="small" disabled={busy} onClick={() => act("reject")}>
              {t("assistantUi.actionProposal.action.reject")}
            </Button>
          </div>
        )}
        {busy && !pending && <Spin size="small" />}
      </div>
      {inlineResult ? (
        <ProposalResultNote result={inlineResult} conversationId={conversationId} />
      ) : null}
    </div>
  );
}
