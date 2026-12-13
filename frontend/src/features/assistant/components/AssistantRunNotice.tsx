// SPDX-License-Identifier: Apache-2.0
/**
 * Terminal notice for one assistant turn (items 11 and 12).
 *
 * The approved prototype renders these states as a single line under the reply
 * (small icon + one sentence + at most one action), not as a full-width Alert.
 * Routing follows real data:
 *
 * - interrupted and the turn wrote data -> cannot retry, point at this turn files
 * - interrupted -> app restarted, retry when allowed
 * - cancelled -> generation stopped (plus retry when allowed)
 * - error with every tool step failed -> failed, with count and first reason
 * - error that looks like a timeout -> connection timed out
 * - other error -> backend wording
 *
 * Check files only scrolls to this turn file cards; when there are none the
 * button is not rendered. All product copy lives in the i18n bundles.
 */
import { ClockCircleFilled, CloseCircleFilled, InfoCircleFilled } from "@ant-design/icons";
import { Button } from "antd";
import type { ReactNode } from "react";
import type { AssistantMessage } from "../../../types";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { toolLabel } from "./toolLabels";

type Tone = "error" | "warning" | "info";

const TIMEOUT_PATTERN =
  /\u8d85\u65f6|timeout|timed out|ECONN|\u8fde\u63a5\u5931\u8d25|network error|fetch failed/i;

interface Props {
  item: AssistantMessage;
  onRegenerate?: (message: AssistantMessage) => void;
  regenerateDisabled: boolean;
  /** Scroll to this turn file cards; omit when the turn produced none. */
  onCheckFiles?: () => void;
}

function NoticeRow({
  tone,
  icon,
  text,
  detail,
  actions,
}: {
  tone: Tone;
  icon: ReactNode;
  text: string;
  detail?: string;
  actions?: ReactNode;
}) {
  return (
    <div className={`assistant-run-notice is-${tone}`} role="status">
      <span className="assistant-run-notice-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="assistant-run-notice-copy">
        <span className="assistant-run-notice-text">{text}</span>
        {detail ? <span className="assistant-run-notice-detail">{detail}</span> : null}
      </span>
      {actions ? <span className="assistant-run-notice-actions">{actions}</span> : null}
    </div>
  );
}

export default function AssistantRunNotice({
  item,
  onRegenerate,
  regenerateDisabled,
  onCheckFiles,
}: Props) {
  useLocale();
  const status = item.status;
  if (status !== "error" && status !== "interrupted" && status !== "cancelled") return null;

  const calls = item.context.tool_calls ?? [];
  const wrote = calls.some((call) => call.changed);
  const failedCalls = calls.filter((call) => !call.ok);
  const allFailed = calls.length > 0 && failedCalls.length === calls.length;
  const retryable = Boolean(onRegenerate) && !wrote;
  const retry = retryable ? (
    <Button
      type="link"
      size="small"
      disabled={regenerateDisabled}
      onClick={onRegenerate ? () => onRegenerate(item) : undefined}
    >
      {t("assistantUi.messageList.retry")}
    </Button>
  ) : undefined;

  if (status === "interrupted") {
    // A turn that already wrote cannot be retried: replay would repeat the same write.
    if (wrote) {
      return (
        <NoticeRow
          tone="warning"
          icon={<InfoCircleFilled />}
          text={t("assistantUi.runNotice.written")}
          actions={
            onCheckFiles ? (
              <Button type="link" size="small" onClick={onCheckFiles}>
                {t("assistantUi.runNotice.checkFiles")}
              </Button>
            ) : undefined
          }
        />
      );
    }
    return (
      <NoticeRow
        tone="warning"
        icon={<ClockCircleFilled />}
        text={t("assistantUi.runNotice.interrupted")}
        actions={retry}
      />
    );
  }

  if (status === "cancelled") {
    return (
      <NoticeRow
        tone="info"
        icon={<InfoCircleFilled />}
        text={item.error || t("assistantUi.runNotice.stopped")}
        actions={retry}
      />
    );
  }

  // status === "error"

  if (wrote) {
    return (
      <NoticeRow
        tone="warning"
        icon={<InfoCircleFilled />}
        text={t("assistantUi.runNotice.written")}
        actions={
          onCheckFiles ? (
            <Button type="link" size="small" onClick={onCheckFiles}>
              {t("assistantUi.runNotice.checkFiles")}
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (allFailed) {
    const first = failedCalls[0];
    const detail = first
      ? t("assistantUi.runNotice.failedStep", {
          name: toolLabel(first.name),
          reason: first.error || t("assistantUi.runNotice.failedUnknown"),
        })
      : undefined;
    return (
      <NoticeRow
        tone="error"
        icon={<CloseCircleFilled />}
        text={t("assistantUi.runNotice.failedCount", { count: failedCalls.length })}
        detail={detail}
        actions={retry}
      />
    );
  }

  if (TIMEOUT_PATTERN.test(item.error ?? "")) {
    return (
      <NoticeRow
        tone="error"
        icon={<CloseCircleFilled />}
        text={t("assistantUi.runNotice.requestError")}
        actions={retry}
      />
    );
  }

  return (
    <NoticeRow
      tone="error"
      icon={<CloseCircleFilled />}
      text={item.error || t("assistantUi.runNotice.requestError")}
      actions={retry}
    />
  );
}
