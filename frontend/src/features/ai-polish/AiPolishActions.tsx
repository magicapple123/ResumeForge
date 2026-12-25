// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色卡片底部的操作区（ISSUE-001）：
 * 结果态「在当前结果上改」/「从原文重新生成」/「替换选中」/停止/取消，填写态只有「开始改写」。
 *
 * 两个结果态按钮读同一个可见要求框；从原文重新生成在当前版本被手改过时先弹轻确认。
 * 两个分支各带一个 key：避免 React 复用按钮实例导致 loading 退场动画串到另一颗按钮上。
 */
import { useState } from "react";
import { Button, Popconfirm, Space, Tooltip } from "antd";
import AbortButton from "../../components/common/AbortButton";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";
import { REQUIREMENT_HELP_ID } from "./aiPolishRewrite";
import type { AiPolishMode } from "./aiPolishStore";

interface Props {
  phase: "compose" | "result";
  pending: AiPolishMode | null;
  busy: boolean;
  tooLong: boolean;
  followUpTooLong: boolean;
  canContinue: boolean;
  canRestart: boolean;
  restartNeedsConfirm: boolean;
  onRewrite: (mode: AiPolishMode) => void;
  onApply: () => void;
  onStop: () => void;
  onClose: () => void;
}

export default function AiPolishActions({
  phase,
  pending,
  busy,
  tooLong,
  followUpTooLong,
  canContinue,
  canRestart,
  restartNeedsConfirm,
  onRewrite,
  onApply,
  onStop,
  onClose,
}: Props) {
  useLocale();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const continueDisabled =
    tooLong || followUpTooLong || !canContinue || (busy && pending !== "followUp");
  const restartDisabled = !canRestart || (busy && pending !== "compose");

  const restartButton = (
    <Button
      size="small"
      onClick={() => {
        if (restartNeedsConfirm) setConfirmOpen(true);
        else onRewrite("compose");
      }}
      loading={pending === "compose"}
      disabled={restartDisabled}
      aria-describedby={REQUIREMENT_HELP_ID}
    >
      {t("aiPolish.action.restart")}
    </Button>
  );

  return (
    <div className="rf-ai-polish-actions">
      {phase === "result" ? (
        <Space key="result" size={8} wrap>
          {/* 先给“在当前结果上迭代”，再给“从原文重新生成”；「替换选中」仍是唯一主按钮。 */}
          <Tooltip title={t("aiPolish.tooltip.continue")}>
            <Button
              size="small"
              onClick={() => onRewrite("followUp")}
              loading={pending === "followUp"}
              disabled={continueDisabled}
              aria-describedby={REQUIREMENT_HELP_ID}
            >
              {t("aiPolish.action.continue")}
            </Button>
          </Tooltip>
          <Tooltip title={t("aiPolish.tooltip.restart")}>
            {restartNeedsConfirm ? (
              <Popconfirm
                open={confirmOpen}
                onOpenChange={setConfirmOpen}
                title={t("aiPolish.restartConfirm.title")}
                okText={t("aiPolish.action.restart")}
                cancelText={t("common.action.cancel")}
                onConfirm={() => {
                  setConfirmOpen(false);
                  onRewrite("compose");
                }}
              >
                {restartButton}
              </Popconfirm>
            ) : (
              restartButton
            )}
          </Tooltip>
          <Button size="small" type="primary" onClick={onApply} disabled={busy}>
            {t("aiPolish.action.replace")}
          </Button>
          {busy && <AbortButton size="small" onClick={onStop} />}
          <Button size="small" type="text" onClick={onClose}>
            {t("common.action.cancel")}
          </Button>
        </Space>
      ) : (
        <Space key="compose" size={8} wrap>
          <Button
            size="small"
            type="primary"
            onClick={() => onRewrite("compose")}
            loading={pending === "compose"}
            disabled={tooLong || (busy && pending !== "compose")}
          >
            {t("aiPolish.action.start")}
          </Button>
          {busy && <AbortButton size="small" onClick={onStop} />}
          <Button size="small" type="text" onClick={onClose}>
            {t("common.action.cancel")}
          </Button>
        </Space>
      )}
    </div>
  );
}
