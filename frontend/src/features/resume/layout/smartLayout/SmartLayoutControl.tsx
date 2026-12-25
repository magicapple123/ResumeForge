// SPDX-License-Identifier: Apache-2.0
/**
 * 制作台左栏「版面」组里的「智能排版」入口：一枚按钮 + ⓘ 说明 + 可选 AI 小开关 + 结果行。
 *
 * 位置：`WorkbenchParamsTab` 的「版面」组内、文档模式面板之后、字段语言行之前。
 * 只渲染入口与结果；全部流程（取计划 → 逐档实测 → 挑选 → 写草稿 → 重排自检）在
 * `useSmartLayout` 里，判定纯函数在 `smartLayoutPlan.ts`。
 *
 * 撤销：结果行的「撤销」只回退**草稿**（`onUndo` → 工作台历史栈），真正落库仍靠顶部
 * 「保存修改」；本组件绝不调用版式 PATCH。
 */
import type { ReactNode } from "react";
import { useEffect, useMemo } from "react";
import { Alert, Button, Checkbox, Space, Tooltip, Typography } from "antd";
import HintDetail from "../../../../components/common/HintDetail";
import { t } from "../../../../i18n";
import { useLocale } from "../../../../i18n/i18nContext";
import type { ResumePreviewHandle } from "../../preview/ResumePreview";
import type { RefObject } from "react";
import type { ResumeFillEffect, ResumeLayout } from "../../../../types";
import type { ResumeDocument } from "../../../../types/resumeDocument";
import { useWorkbenchLayoutSnapshot } from "../../editor/workbenchLayoutStore";
import { fetchPaginationReport } from "../../pagination/paginationReport";
import { effectText } from "./smartLayoutPlan";
import type { VerifyFillPages } from "./smartLayoutServerVerify";
import { useSmartLayout } from "./useSmartLayout";
import type { SmartLayoutResult } from "./useSmartLayout";

export interface SmartLayoutControlProps {
  resumeId?: number | null;
  layout: ResumeLayout;
  /** 当前草稿正文：用于服务端分页报告复核（不传 = 只用浏览器测量）。 */
  document?: ResumeDocument;
  previewRef: RefObject<ResumePreviewHandle | null>;
  /** 宿主禁用（重排中 / 保存中 / 只读）。 */
  disabled?: boolean;
  relayouting?: boolean;
  /** 只读宿主不传 → 整个入口不渲染。 */
  onChange?: (next: ResumeLayout) => void;
  /** 结果行「撤销」→ 工作台历史 `history.onUndo`（回退草稿，不落库）。 */
  onUndo?: () => void;
  /** 运行状态外传：宿主借此禁用会改 `page_limit` 的控件，避免排满途中被改上限。 */
  onRunningChange?: (running: boolean) => void;
  /** 写回后等预览重排的上限（毫秒）；测试用。 */
  settleTimeoutMs?: number;
}

function percent(fill: number): number {
  return Math.round(fill * 100);
}

function effectParams(effect: ResumeFillEffect | null | undefined): Record<string, number> {
  const tidy = effectText(effect);
  return {
    fontPx: tidy.fontPx,
    lineHeight: tidy.lineHeight,
    gap: tidy.gap,
    padding: tidy.padding,
  };
}

export default function SmartLayoutControl({
  resumeId,
  layout,
  document,
  previewRef,
  disabled = false,
  relayouting = false,
  onChange,
  onUndo,
  onRunningChange,
  settleTimeoutMs,
}: SmartLayoutControlProps) {
  useLocale();
  const { measure } = useWorkbenchLayoutSnapshot();
  // 服务端页数复核：与画布页数、导出用同一个 `pagination/report` 引擎（浏览器测量会差一页）。
  const verifyPages = useMemo<VerifyFillPages | undefined>(() => {
    if (!resumeId || !document) return undefined;
    return (formatConfig, signal) =>
      fetchPaginationReport(
        resumeId,
        {
          template: layout.template,
          format_name: layout.format_name,
          page_limit: Math.max(1, Number(layout.page_limit) || 1),
          font_scale: layout.font_scale,
          language: layout.language,
          format_config: formatConfig,
          content: document,
        },
        signal,
      ).then((report) => report.pagesNeeded);
  }, [
    resumeId,
    document,
    layout.template,
    layout.format_name,
    layout.page_limit,
    layout.font_scale,
    layout.language,
  ]);
  const state = useSmartLayout({
    resumeId,
    layout,
    measure,
    previewRef,
    disabled,
    relayouting,
    onChange,
    onUndo,
    verifyPages,
    settleTimeoutMs,
  });
  useEffect(() => {
    onRunningChange?.(state.running);
  }, [onRunningChange, state.running]);
  useEffect(() => () => onRunningChange?.(false), [onRunningChange]);

  // 只读宿主（没有草稿写回通道）或生成中的临时预览：不渲染入口。
  if (!resumeId || !onChange) return null;

  const blockedText = state.blockedReason
    ? t(`workbench.smartLayout.${state.blockedReason}`)
    : null;
  const buttonDisabled = !state.canRun || state.blockedReason !== null;
  const buttonText = state.running
    ? state.aiPicking
      ? t("workbench.smartLayout.aiPicking")
      : t("workbench.smartLayout.running")
    : t("workbench.smartLayout.label");

  const undoButton = onUndo ? (
    <Button size="small" type="link" onClick={state.undo} data-smart-layout-undo>
      {t("workbench.smartLayout.undo")}
    </Button>
  ) : null;
  const retryButton = (
    <Button size="small" type="link" onClick={state.run} data-smart-layout-retry>
      {t("workbench.smartLayout.retry")}
    </Button>
  );

  let resultBody: ReactNode = null;
  const result: SmartLayoutResult | null = state.result;
  if (result) {
    if (result.kind === "already-healthy") {
      resultBody = (
        <div className="resume-wb-smart-layout-result" role="status">
          {t("workbench.smartLayout.alreadyDone", { fill: percent(result.fill) })}
        </div>
      );
    } else if (result.kind === "expand-not-possible") {
      // 草稿根本没改（首档放大就越页）：绝不写「放大到上限仍只占…」误导用户。
      resultBody = (
        <div className="resume-wb-smart-layout-result" role="status">
          {t("workbench.smartLayout.expandCannot")}
        </div>
      );
    } else if (result.kind === "applied") {
      const text =
        result.band === "health"
          ? t("workbench.smartLayout.done", { limit: result.limit, fill: percent(result.fill) })
          : result.band === "acceptable"
            ? t("workbench.smartLayout.partial", { fill: percent(result.fill) })
            : t("workbench.smartLayout.tooLittle", { fill: percent(result.fill) });
      resultBody = (
        <>
          <div className="resume-wb-smart-layout-result" role="status">
            {text}
            {result.extreme ? null : undoButton}
          </div>
          {result.extreme ? (
            <Alert
              type="warning"
              showIcon
              className="resume-wb-smart-layout-alert"
              title={t("workbench.smartLayout.extremeApplied", effectParams(result.extremeEffect))}
              description={<div className="resume-wb-smart-layout-alert-actions">{undoButton}</div>}
            />
          ) : null}
        </>
      );
    } else if (result.kind === "overflow") {
      if (!result.applied) {
        resultBody = (
          <div className="resume-wb-smart-layout-result" role="status">
            {t("workbench.smartLayout.cannotFit", { over: result.over })}
          </div>
        );
      } else {
        resultBody = (
          <Alert
            type="warning"
            showIcon
            className="resume-wb-smart-layout-alert"
            title={
              result.extreme
                ? t("workbench.smartLayout.stillOver", { over: result.over })
                : t("workbench.smartLayout.appliedStillOver", {
                    pages: result.limit + result.over,
                    limit: result.limit,
                  })
            }
            description={
              <div className="resume-wb-smart-layout-alert-detail">
                <div>
                  {result.extreme
                    ? t("workbench.smartLayout.extremeApplied", effectParams(result.extremeEffect))
                    : t("workbench.smartLayout.appliedButOver")}
                </div>
                <div className="resume-wb-smart-layout-alert-actions">
                  {retryButton}
                  {undoButton}
                </div>
              </div>
            }
          />
        );
      }
    } else if (result.kind === "self-check") {
      const title =
        result.pages > result.limit
          ? t("workbench.smartLayout.appliedStillOver", {
              pages: result.pages,
              limit: result.limit,
            })
          : t("workbench.smartLayout.appliedMismatch", { fill: percent(result.fill) });
      resultBody = (
        <Alert
          type="warning"
          showIcon
          className="resume-wb-smart-layout-alert"
          title={title}
          description={
            <div className="resume-wb-smart-layout-alert-detail">
              {result.extreme ? (
                <div>
                  {t("workbench.smartLayout.extremeApplied", effectParams(result.extremeEffect))}
                </div>
              ) : null}
              <div className="resume-wb-smart-layout-alert-actions">
                {retryButton}
                {undoButton}
              </div>
            </div>
          }
        />
      );
    } else if (result.kind === "error") {
      resultBody = (
        <div className="resume-wb-smart-layout-result is-error" role="alert">
          {result.message}
          {result.applied ? undoButton : null}
        </div>
      );
    }
  }

  return (
    <div
      className="resume-wb-smart-layout"
      data-smart-layout
      data-blocked-reason={state.blockedReason ?? undefined}
    >
      <div className="resume-wb-field-row">
        <span className="resume-wb-field-label" aria-hidden="true" />
        <span className="resume-wb-field-control resume-wb-smart-layout-row">
          <Tooltip title={blockedText ?? undefined}>
            <span className="resume-wb-smart-layout-action">
              <Button
                size="small"
                type="primary"
                loading={state.running}
                disabled={buttonDisabled}
                onClick={state.run}
                data-smart-layout-run
              >
                {buttonText}
              </Button>
            </span>
          </Tooltip>
          <HintDetail
            detail={t("workbench.smartLayout.hint")}
            label={t("workbench.smartLayout.hintAria")}
          />
          {state.aiAvailable ? (
            <Checkbox
              checked={state.aiPick}
              disabled={state.running}
              onChange={(event) => state.setAiPick(event.target.checked)}
            >
              <span className="resume-wb-smart-layout-ai-text">
                {t("workbench.smartLayout.aiPick")}
              </span>
            </Checkbox>
          ) : null}
        </span>
      </div>

      {state.pendingExtreme ? (
        <div
          className="resume-wb-smart-layout-confirm"
          role="alertdialog"
          aria-label={t("workbench.smartLayout.extremeConfirmTitle")}
          data-smart-layout-confirm
        >
          <Typography.Text>
            {t("workbench.smartLayout.extremeConfirmBody", {
              pages: state.pendingExtreme.missingPages,
              ...effectParams(state.pendingExtreme.effect),
            })}
          </Typography.Text>
          <Space size={8}>
            <Button
              size="small"
              type="primary"
              danger
              onClick={state.confirmExtreme}
              data-smart-layout-extreme-ok
            >
              {t("workbench.smartLayout.extremeConfirmOk")}
            </Button>
            <Button size="small" onClick={state.cancelExtreme} data-smart-layout-extreme-cancel>
              {t("workbench.smartLayout.extremeConfirmCancel")}
            </Button>
          </Space>
        </div>
      ) : null}

      {resultBody}

      {state.aiFallback ? (
        <div className="resume-wb-smart-layout-note" role="note">
          {t("workbench.smartLayout.aiFallback")}
        </div>
      ) : null}
    </div>
  );
}
