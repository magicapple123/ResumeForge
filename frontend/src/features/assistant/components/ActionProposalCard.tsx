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
import { App, Button, Space, Spin, Tag, Typography } from "antd";
import { useEffect, useState } from "react";
import {
  approveWriteProposal,
  getWriteProposal,
  rejectWriteProposal,
} from "../../../api/assistant";
import {
  isJobPreferenceProposalTool,
  saveJobPreferenceForSession,
} from "../../../api/jobPreferences";
import type { AssistantWriteProposal } from "../../../types";
import { formatErrorGuidance } from "../../../api/errorGuidance";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";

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
}

export default function ActionProposalCard({ proposal: initial }: Props) {
  useLocale();
  const { message } = App.useApp();
  const [proposal, setProposal] = useState(initial);
  const [busy, setBusy] = useState(false);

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
      // 兜底不再是「操作失败」：统一走 errorGuidance 的「原因 · 建议 · 编号」三段，
      // 用户能照着「建议」做，也能把「编号」报给维护者（§4.6）。
      const fallbackKey =
        action === "session"
          ? "assistantUi.actionProposal.error.sessionOnly"
          : "assistantUi.actionProposal.error.fallback";
      message.error(formatErrorGuidance(error, t(fallbackKey)));
      // 404/409（失效、已执行、跨数据集等）后刷新一次真实状态，卡片不再可操作。
      try {
        const result = await getWriteProposal(proposal.proposal_id);
        setProposal(result.proposal);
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

  return (
    <div
      className="assistant-write-proposal"
      role="group"
      aria-label={t("assistantUi.actionProposal.aria", { target: preview.target })}
    >
      <div className="assistant-write-proposal-head">
        <ExclamationCircleOutlined style={{ marginRight: 6 }} />
        <Typography.Text strong>{t("assistantUi.actionProposal.heading")}</Typography.Text>
        <Tag color={meta.color} style={{ marginLeft: 8 }}>
          {t(meta.labelKey)}
        </Tag>
      </div>
      <div>
        <Typography.Text strong>{preview.target}</Typography.Text>
        {/* scope 正常是「校招版简历 · 项目经历」这类人话；老数据/未知工具里可能是
            `update_resume_block` 这种内部标识——那种不给人看。 */}
        {preview.scope &&
        !/^[a-z][a-z0-9_]*$/.test(preview.scope) &&
        !preview.target.includes(preview.scope) ? (
          <Typography.Text type="secondary" style={{ marginLeft: 8 }}>
            {preview.scope}
          </Typography.Text>
        ) : null}
      </div>
      {preview.changes.length > 0 && (
        <Typography.Text strong className="assistant-write-proposal-diff-title">
          {t("assistantUi.actionProposal.diffTitle")}
        </Typography.Text>
      )}
      {preview.changes.length > 0 && (
        <ul className="assistant-write-proposal-changes">
          {preview.changes.map((change, index) => (
            <li key={`${change.field}-${index}`} className="assistant-proposal-change">
              <span className="assistant-proposal-change-field">
                {t("assistantUi.actionProposal.changeField", { field: change.field })}
              </span>
              {/* 第 13 项：原文 / 改为上下对齐，浅色底；不再挤成一行 old → new。 */}
              <div className="assistant-proposal-change-row is-before">
                <span className="assistant-proposal-change-label">
                  {t("assistantUi.actionProposal.originalLabel")}
                </span>
                <span className="assistant-proposal-change-value is-before">
                  {change.before != null ? (
                    change.before
                  ) : (
                    <Typography.Text type="secondary">
                      {t("assistantUi.actionProposal.noContent")}
                    </Typography.Text>
                  )}
                </span>
              </div>
              <div className="assistant-proposal-change-row is-after">
                <span className="assistant-proposal-change-label">
                  {t("assistantUi.actionProposal.afterLabel")}
                </span>
                <span className="assistant-proposal-change-value is-after">
                  {change.after != null ? (
                    change.after
                  ) : (
                    <Typography.Text type="secondary">
                      {t("assistantUi.actionProposal.noContent")}
                    </Typography.Text>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {/* 执行结果摘要：写工具真正改了什么（简历文档写入还含自动留档的撤销点版本名）。
          以前卡片在 executed 之后只剩一个状态标签，用户不知道留档在哪、怎么恢复。 */}
      {proposal.status === "executed" && proposal.result_summary && (
        <Typography.Text type="secondary" className="assistant-write-proposal-result">
          {proposal.result_summary}
        </Typography.Text>
      )}
      {pending && (
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {preferenceProposal
            ? t("assistantUi.actionProposal.notice.preference")
            : t("assistantUi.actionProposal.notice")}
        </Typography.Text>
      )}
      {pending && preferenceProposal && (
        <div className="assistant-write-proposal-actions">
          <Space>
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
              type="text"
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
          </Space>
        </div>
      )}
      {pending && !preferenceProposal && (
        <div className="assistant-write-proposal-actions">
          <Space>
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
          </Space>
        </div>
      )}
      {busy && !pending && <Spin size="small" />}
    </div>
  );
}
