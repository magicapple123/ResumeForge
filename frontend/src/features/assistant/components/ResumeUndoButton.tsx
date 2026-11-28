// SPDX-License-Identifier: Apache-2.0
/**
 * 简历文档写入的「撤销」按钮（#13D / #31 共用一份实现）。
 *
 * 撤销的真实语义必须说清楚：它把**整份简历**恢复到写前自动留档的命名版本，不是只撤
 * 这一个字段——所以二次确认文案显式写「整份简历恢复到版本 X」，确认按钮上也写「恢复整份简历」。
 * 「已撤销」的跨卡片记忆在 `resumeUndoState`（同一处写入会同时出现在工具明细与本轮汇总里）。
 */
import { UndoOutlined } from "@ant-design/icons";
import { App, Button, Typography } from "antd";
import { useState } from "react";
import { restoreVersion } from "../../resume/versions/versionsApi";
import { t } from "../../../i18n";
import { useLocale } from "../../../i18n/i18nContext";
import { rememberUndone, undoKey, useUndone } from "./resumeUndoState";

export interface ResumeUndoButtonProps {
  /** 简历 id；null = 这次写入没有撤销点（按钮仍是禁用态，不假装可撤）。 */
  resumeId: number | null;
  /** 写前自动留档的命名版本 id。 */
  versionId: number | null;
  /** 写入之后的 revision（撤销时作为条件写的 expected_revision）。 */
  revision?: number | null;
}

export default function ResumeUndoButton({
  resumeId,
  versionId,
  revision = null,
}: ResumeUndoButtonProps) {
  useLocale();
  const { message, modal } = App.useApp();
  const [running, setRunning] = useState(false);
  const canUndo = resumeId !== null && versionId !== null;
  const key = canUndo ? undoKey(resumeId, versionId) : "";
  const undone = useUndone(key);

  if (undone) {
    return (
      <Typography.Text type="success" className="assistant-tool-call-undone">
        {t("assistantUi.toolCalls.undoDone")}
      </Typography.Text>
    );
  }

  const handleUndo = () => {
    if (resumeId === null || versionId === null) return;
    modal.confirm({
      title: t("assistantUi.toolCalls.undoConfirmTitle"),
      // 这条文案是本批最容易被误解的一条：必须写明恢复的是整份简历，不是单个字段。
      content: t("assistantUi.toolCalls.undoConfirmContent", { version: versionId }),
      okText: t("assistantUi.toolCalls.undoConfirmOk"),
      okButtonProps: { danger: true },
      cancelText: t("common.action.cancel"),
      onOk: async () => {
        setRunning(true);
        try {
          await restoreVersion(resumeId, versionId, revision ?? undefined);
          rememberUndone(key);
          message.success(t("assistantUi.toolCalls.undoDone"));
        } catch (error) {
          // 失败保留「可撤销」态：让用户可以再试一次，而不是假装已经撤掉。
          message.error(
            error instanceof Error ? error.message : t("assistantUi.toolCalls.undoFailed"),
          );
        } finally {
          setRunning(false);
        }
      },
    });
  };

  return (
    <Button
      type="link"
      size="small"
      icon={<UndoOutlined />}
      loading={running}
      disabled={!canUndo || running || undefined}
      onClick={handleUndo}
    >
      {t("assistantUi.toolCalls.undo")}
    </Button>
  );
}
