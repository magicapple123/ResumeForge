// SPDX-License-Identifier: Apache-2.0
/**
 * 「智能排版」流程的状态/结果类型与小工具（从 `useSmartLayout` 拆出，保持单文件 ≤500 行）。
 */
import type { RefObject } from "react";
import type { ResumeFillEffect, ResumeFillPlanRequest, ResumeLayout } from "../../../../types";
import type { LayoutMeasure } from "../../../../utils/resumeLayoutMeasure";
import type { ResumePreviewHandle } from "../../preview/ResumePreview";
import type { FillBand } from "./smartLayoutPlan";
import type { VerifyFillPages } from "./smartLayoutServerVerify";

export type SmartLayoutResult =
  | { kind: "already-healthy"; fill: number; limit: number }
  | { kind: "too-sparse"; fill: number; limit: number }
  | {
      kind: "applied";
      band: FillBand;
      fill: number;
      limit: number;
      extreme: boolean;
      extremeEffect: ResumeFillEffect | null;
    }
  | {
      kind: "overflow";
      over: number;
      limit: number;
      extreme: boolean;
      extremeEffect: ResumeFillEffect | null;
      applied: boolean;
    }
  | {
      kind: "self-check";
      pages: number;
      limit: number;
      fill: number;
      extreme: boolean;
      extremeEffect: ResumeFillEffect | null;
    }
  | {
      kind: "error";
      message: string;
      applied: boolean;
      extreme: boolean;
      extremeEffect: ResumeFillEffect | null;
    };

export interface PendingExtreme {
  missingPages: number;
  effect: ResumeFillEffect | null;
}

export type SmartLayoutBlockedReason = "unlimitedDisabled" | "noMeasure" | null;

export interface UseSmartLayoutOptions {
  resumeId: number | null | undefined;
  layout: ResumeLayout;
  measure: LayoutMeasure | null;
  previewRef: RefObject<ResumePreviewHandle | null>;
  /** 宿主禁止操作（重排中 / 保存中 / 只读 / 无 onChange）。 */
  disabled: boolean;
  relayouting: boolean;
  onChange?: (next: ResumeLayout) => void;
  onUndo?: () => void;
  /** 服务端页数复核（真实 PDF 引擎）；没有正文 / 只读宿主不传 = 仅用浏览器实测。 */
  verifyPages?: VerifyFillPages;
  /** 单次点击服务端候选复核的时间预算（毫秒），默认见 `DEFAULT_VERIFY_BUDGET_MS`。 */
  verifyBudgetMs?: number;
  /** 写回后等预览重排的上限（毫秒）；测试里调小，默认 2500。 */
  settleTimeoutMs?: number;
}

export interface SmartLayoutState {
  running: boolean;
  aiPicking: boolean;
  result: SmartLayoutResult | null;
  pendingExtreme: PendingExtreme | null;
  aiAvailable: boolean;
  aiPick: boolean;
  setAiPick: (next: boolean) => void;
  aiFallback: boolean;
  blockedReason: SmartLayoutBlockedReason;
  canRun: boolean;
  run: () => void;
  confirmExtreme: () => void;
  cancelExtreme: () => void;
  undo: () => void;
}

export const DEFAULT_SETTLE_TIMEOUT_MS = 2500;

export function smartError(
  message: string,
  applied = false,
  extreme = false,
  effect: ResumeFillEffect | null = null,
): SmartLayoutResult {
  return { kind: "error", message, applied, extreme, extremeEffect: effect };
}

export function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function planBody(layout: ResumeLayout, extreme: boolean): ResumeFillPlanRequest {
  return {
    template: layout.template,
    format_name: layout.format_name,
    font_scale: layout.font_scale,
    format_config: layout.format_config,
    page_limit: Math.max(1, Number(layout.page_limit) || 1),
    extreme,
  };
}

export function measureKeyOf(measure: LayoutMeasure | null): string {
  return measure
    ? `${measure.usedHeight.toFixed(1)}:${measure.pageContentHeight.toFixed(1)}:${measure.pageLimit}`
    : "";
}
