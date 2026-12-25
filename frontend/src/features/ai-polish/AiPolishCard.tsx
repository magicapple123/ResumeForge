// SPDX-License-Identifier: Apache-2.0
/**
 * AI 润色的浮层卡片：显示选中的文字 → 拿要求 → 显示改写结果 → 由用户决定是否替换。
 *
 * 刻意不用 antd 的 Modal：它会把焦点搬进弹窗、把页面变暗，而这里要的是"贴着选区
 * 的一张空白小卡片"，且用户随时可能还要看一眼原文。
 *
 * ISSUE-001 起任务状态机、版本栈与草稿都收进 `useAiPolishRewrite`，本文件只留渲染。
 */
import { useCallback } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Button, Input, Typography } from "antd";
import { CloseOutlined } from "@ant-design/icons";
import AiPolishActions from "./AiPolishActions";
import AiPolishAlerts from "./AiPolishAlerts";
import AiPolishVersionBar from "./AiPolishVersionBar";
import { useAiPolishCardPosition } from "./useAiPolishCardPosition";
import type { AnchorPoint } from "./useAiPolishCardPosition";
import { useAiPolishRewrite } from "./useAiPolishRewrite";
import { MAX_INSTRUCTION_CHARS, MAX_SELECTION_CHARS, REQUIREMENT_HELP_ID } from "./aiPolishRewrite";
import type { SelectionTarget } from "./selectionTarget";
import { t } from "../../i18n";
import { useLocale } from "../../i18n/i18nContext";

export { MAX_INSTRUCTION_CHARS, MAX_SELECTION_CHARS } from "./aiPolishRewrite";

/** 「待改写内容超过上限」那条提示的 id。 */
const FOLLOWUP_TOO_LONG_ID = "rf-ai-polish-followup-too-long";

export interface AiPolishCardProps {
  target: SelectionTarget;
  /** 右键点（视口坐标），卡片贴着它落位与跟随。 */
  anchorPoint: AnchorPoint;
  /** 首帧兜底落点（层用估算尺寸算好的初始位置）。 */
  initial: { left: number; top: number };
  onClose: () => void;
  /** 替换成功后由浮层收尾（关卡片、清选区）。 */
  onReplaced: () => void;
}

export default function AiPolishCard({
  target,
  anchorPoint,
  initial,
  onClose,
  onReplaced,
}: AiPolishCardProps) {
  // 本组件用模块级 t()：必须订阅语言变化，否则切语言后这张卡片不重渲染。
  useLocale();
  const {
    phase,
    requirement,
    setRequirement,
    pending,
    busy,
    error,
    modelMissing,
    tooLong,
    followUpTooLong,
    canContinue,
    canRestart,
    restartNeedsConfirm,
    versions,
    rewrite,
    stop,
    apply,
  } = useAiPolishRewrite(target, onReplaced);

  const currentResult = versions.current?.text ?? "";
  const { cardRef, pos, maxHeight, dragHandlers } = useAiPolishCardPosition({
    anchorPoint,
    initial,
  });

  // 卡片内除输入框与链接之外都拦掉 mousedown 的默认行为：点按钮不该把原文的选区清掉。
  const keepSelection = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const targetNode = event.target as HTMLElement | null;
    if (targetNode?.closest("textarea, input, a")) return;
    event.preventDefault();
  }, []);

  const { onDragStart, onDragMove, onDragEnd } = dragHandlers;
  const requirementDescribedBy =
    phase === "result"
      ? followUpTooLong
        ? `${REQUIREMENT_HELP_ID} ${FOLLOWUP_TOO_LONG_ID}`
        : REQUIREMENT_HELP_ID
      : undefined;

  return (
    <div
      ref={cardRef}
      className="rf-ai-polish-card"
      role="dialog"
      aria-label={t("aiPolish.title")}
      style={{ left: pos.left, top: pos.top, maxHeight: `${maxHeight}px` }}
      onMouseDown={keepSelection}
    >
      <div
        className="rf-ai-polish-card-head"
        title={t("aiPolish.dragHint")}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
      >
        <div className="rf-ai-polish-card-head-text">
          <Typography.Text strong>{t("aiPolish.title")}</Typography.Text>
          <Typography.Text className="rf-ai-polish-privacy">
            {t("aiPolish.privacy")}
          </Typography.Text>
        </div>
        <Button
          type="text"
          size="small"
          className="rf-ai-polish-close"
          aria-label={t("common.action.close")}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        >
          <CloseOutlined />
        </Button>
      </div>

      <Typography.Text className="rf-ai-polish-label">
        {phase === "result" ? t("aiPolish.label.source") : t("aiPolish.label.selection")}
      </Typography.Text>
      <div
        className={phase === "result" ? "rf-ai-polish-preview is-muted" : "rf-ai-polish-preview"}
      >
        {target.text}
      </div>

      {phase === "result" ? (
        <>
          <Typography.Text className="rf-ai-polish-label">
            {t("aiPolish.label.result")}
          </Typography.Text>
          <AiPolishVersionBar
            versions={versions.versions}
            active={versions.active}
            onSelect={versions.select}
          />
          <Input.TextArea
            className="rf-ai-polish-result"
            aria-label={t("aiPolish.aria.result")}
            value={currentResult}
            autoSize={{ minRows: 3, maxRows: 8 }}
            onChange={(event) => versions.edit(event.target.value)}
          />
        </>
      ) : null}

      <Typography.Text className="rf-ai-polish-label">
        {phase === "result"
          ? t("aiPolish.label.requirement")
          : t("aiPolish.label.requirementOptional")}
      </Typography.Text>
      {phase === "result" && followUpTooLong && (
        <Typography.Text
          id={FOLLOWUP_TOO_LONG_ID}
          role="status"
          type="warning"
          className="rf-ai-polish-followup-warning"
        >
          {t("aiPolish.followUp.tooLong", { limit: MAX_SELECTION_CHARS })}
        </Typography.Text>
      )}
      <Input.TextArea
        className="rf-ai-polish-requirement"
        aria-label={t("aiPolish.aria.requirement")}
        aria-describedby={requirementDescribedBy}
        value={requirement}
        maxLength={MAX_INSTRUCTION_CHARS}
        autoSize={{ minRows: 1, maxRows: 3 }}
        placeholder={t("aiPolish.placeholder.requirement")}
        disabled={phase === "result" && followUpTooLong}
        onChange={(event) => setRequirement(event.target.value)}
      />
      {phase === "result" ? (
        <Typography.Text
          id={REQUIREMENT_HELP_ID}
          className="rf-ai-polish-requirement-help"
          type="secondary"
        >
          {t("aiPolish.requirement.help")}
        </Typography.Text>
      ) : null}

      <AiPolishAlerts
        tooLong={tooLong}
        modelMissing={modelMissing}
        error={error}
        limit={MAX_SELECTION_CHARS}
      />

      <AiPolishActions
        phase={phase}
        pending={pending}
        busy={busy}
        tooLong={tooLong}
        followUpTooLong={followUpTooLong}
        canContinue={canContinue}
        canRestart={canRestart}
        restartNeedsConfirm={restartNeedsConfirm}
        onRewrite={(mode) => void rewrite(mode)}
        onApply={apply}
        onStop={() => void stop()}
        onClose={onClose}
      />
    </div>
  );
}
