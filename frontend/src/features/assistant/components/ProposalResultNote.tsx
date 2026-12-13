// SPDX-License-Identifier: Apache-2.0
/**
 * 写操作终态回写的状态行（T01-A / 第 11、12 项）。
 *
 * 后端在提案进入终态时补一条 kind=proposal_result 的消息；这里渲染成一行状态提示
 * （图标 + 状态 + 目标 + 摘要），并按终态给出**真实记录**的行动入口：
 * 查看/核对简历、撤销（沿用整份简历恢复语义）、失效后重新发起。
 * 状态未知或旧记录没有 resume_id 时不给假按钮。
 */
import {
  CheckCircleFilled,
  ClockCircleFilled,
  CloseCircleFilled,
  InfoCircleFilled,
  QuestionCircleFilled,
} from "@ant-design/icons";
import { Button, Space, Typography } from "antd";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { AssistantProposalResult } from "../../../types";
import { t, type MessageKey } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import ResumeUndoButton from "./ResumeUndoButton";

type Tone = "success" | "error" | "warning" | "info";

interface StatusMeta {
  labelKey: MessageKey;
  icon: ReactNode;
  tone: Tone;
}

const STATUS_META: Record<AssistantProposalResult["status"], StatusMeta> = {
  executed: {
    labelKey: "assistantUi.proposalResult.executed",
    icon: <CheckCircleFilled />,
    tone: "success",
  },
  failed: {
    labelKey: "assistantUi.proposalResult.failed",
    icon: <CloseCircleFilled />,
    tone: "error",
  },
  unknown: {
    labelKey: "assistantUi.proposalResult.unknown",
    icon: <QuestionCircleFilled />,
    tone: "warning",
  },
  rejected: {
    labelKey: "assistantUi.proposalResult.rejected",
    icon: <InfoCircleFilled />,
    tone: "info",
  },
  expired: {
    labelKey: "assistantUi.proposalResult.expired",
    icon: <ClockCircleFilled />,
    tone: "warning",
  },
};

/** 执行失败但目标版本已变化：提示文案与「查看最新版本」都要说清。 */
function versionChanged(result: AssistantProposalResult): boolean {
  const error = result.error ?? "";
  return (
    result.status === "failed" &&
    /\u7248\u672c|\u6570\u636e\u5df2\u53d8\u5316|revision|conflict/i.test(error)
  );
}

export default function ProposalResultNote({
  result,
  conversationId,
}: {
  result: AssistantProposalResult;
  conversationId?: number;
}) {
  useLocale();
  const navigate = useNavigate();
  const known = STATUS_META[result.status];
  const meta = known ?? {
    labelKey: "assistantUi.proposalResult.otherStatus" as MessageKey,
    icon: <InfoCircleFilled />,
    tone: "info" as Tone,
  };
  const changed = versionChanged(result);
  const resumeId = result.resume_id ?? null;
  const openResume = () => {
    if (resumeId !== null) navigate(`/resumes?resume_id=${resumeId}`);
  };
  const restart = () => {
    const ask = t("assistantUi.proposalResult.restartAsk", { target: result.target });
    const query = new URLSearchParams({ ask });
    if (conversationId) query.set("conversation", String(conversationId));
    navigate(`/assistant?${query.toString()}`);
  };

  return (
    <article
      className={`assistant-proposal-result is-${meta.tone}`}
      role="status"
      aria-label={t("assistantUi.proposalResult.aria", { target: result.target })}
    >
      <span className="assistant-proposal-result-icon" aria-hidden="true">
        {meta.icon}
      </span>
      <div className="assistant-proposal-result-copy">
        <Typography.Text strong>
          {changed
            ? t("assistantUi.proposalResult.failedVersion")
            : t(meta.labelKey, { target: result.target })}
        </Typography.Text>
        {result.target && result.status !== "executed" ? (
          <Typography.Text type="secondary">
            {t("assistantUi.proposalResult.target", { target: result.target })}
          </Typography.Text>
        ) : null}
        {result.summary ? (
          <Typography.Text type="secondary" className="assistant-proposal-result-summary">
            {result.summary}
          </Typography.Text>
        ) : null}
        <Space size={4} wrap className="assistant-proposal-result-actions">
          {result.status === "executed" && resumeId !== null ? (
            <>
              <Button type="link" size="small" onClick={openResume}>
                {t("assistantUi.proposalResult.viewResume")}
              </Button>
              <ResumeUndoButton
                resumeId={resumeId}
                versionId={result.version_id ?? null}
                revision={result.revision ?? null}
              />
            </>
          ) : null}
          {!known && resumeId !== null ? (
            <Button type="link" size="small" onClick={openResume}>
              {t("assistantUi.proposalResult.viewResume")}
            </Button>
          ) : null}
          {(result.status === "failed" || result.status === "unknown") && resumeId !== null ? (
            <Button type="link" size="small" onClick={openResume}>
              {changed
                ? t("assistantUi.proposalResult.viewLatest")
                : t("assistantUi.proposalResult.review")}
            </Button>
          ) : null}
          {result.status === "expired" ? (
            <Button type="link" size="small" onClick={restart}>
              {t("assistantUi.proposalResult.restart")}
            </Button>
          ) : null}
        </Space>
      </div>
    </article>
  );
}
